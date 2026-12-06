#!/usr/bin/env node
/**
 * 串联句精简助手（sn-tidy）
 *
 * 不自动改写——机器判不出画面顺不顺（用户铁律「门禁过≠画面通」）。
 * 做三件事：
 *   ① 诊断：按 A39/A19/A38/A15/A16 报出冗长、贴标签、并列、比喻、义项缺失
 *   ② 改写方向：切小句，指出哪句是不带片段的「陪衬半句」（优先砍/融入动作）
 *   ③ 复核：把改写后的句子喂回 checkWord，确认 L1/L2 双清
 *
 * 判据全部复用 tools/rules.js，与门禁同源，不另立标准。
 *
 * 用法：
 *   node tools/sn-tidy.js welcome              # 诊断一个词（全库按 w 查找）
 *   node tools/sn-tidy.js welcome kill         # 诊断多个词
 *   node tools/sn-tidy.js --scan               # 全库扫 >25 字的词，按字数降序
 *   node tools/sn-tidy.js --scan --pkg pkgWords2 --limit 30
 *   node tools/sn-tidy.js --sn '句子' --sg 'we:我们:熟词,l:靴子:象形'
 *   node tools/sn-tidy.js --check welcome '新句子'   # 复核改写后的句子
 *   node tools/sn-tidy.js --scan --json         # 额外写 tmp/sn-tidy.json
 *   node tools/sn-tidy.js welcome --dir D:/proj  # 指定词库根目录（含 miniprogram/）
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const rules = require(path.join(ROOT, 'tools/rules.js'));

/* ---------- 用户手写好句范本 ---------- */
// 用户逐词手写的简洁句，作为「你的风格」基准；诊断时对照，写新句时照抄句式。
const GOOD = (() => { try { return require(path.join(__dirname, 'good-snippets.json')); } catch (e) { return { items: [] }; } })();
const GOOD_BY_W = new Map(GOOD.items.map((x) => [x.w, x]));
const netOf = (sn) => Array.from(String(sn).replace(/\([a-z]+\)/gi, '')).length;
const GOOD_NETS = GOOD.items.map((x) => netOf(x.sn)).sort((a, b) => a - b);
const GOOD_RANGE = GOOD_NETS.length ? `${GOOD_NETS[0]}–${GOOD_NETS[GOOD_NETS.length - 1]}` : '-';
const GOOD_MID = GOOD_NETS.length ? GOOD_NETS[Math.floor(GOOD_NETS.length / 2)] : 0;

const IDEAL = 25;   // 写作目标上限（用户：8–25 字最好）
const HARD = rules.LIMITS.snNetWarn;  // 30 字净中文 L2 线（A39，2026-12-06 口径）

const PKGS = [
  ['data', 'miniprogram/data'],
  ['pkgWords', 'miniprogram/pkgWords/data'],
  ['pkgWords2', 'miniprogram/pkgWords2/data'],
  ['pkgWords3', 'miniprogram/pkgWords3/data'],
];

const args = process.argv.slice(2);
const wantJson = args.includes('--json');
const limit = (() => { const i = args.indexOf('--limit'); return i > -1 ? Number(args[i + 1]) : 50; })();
const pkgIdx = args.indexOf('--pkg');
const onlyPkg = pkgIdx > -1 ? args[pkgIdx + 1] : null;
// 词库根目录：--dir 显式指定 > 当前工作目录 > 技能根目录。
// 这样既能在原项目根目录（含 miniprogram/）运行，也能在包内用 --sn 单独诊断。
const dirIdx = args.indexOf('--dir');
const SEARCH_ROOTS = [
  ...(dirIdx > -1 && args[dirIdx + 1] ? [args[dirIdx + 1]] : []),
  process.cwd(),
  ROOT,
];

/* ---------- 取词 ---------- */
function loadAll() {
  const all = [];
  for (const [pkg, dir] of PKGS) {
    if (onlyPkg && pkg !== onlyPkg) continue;
    // 依次在 --dir / 当前工作目录 / 技能根目录下找词库目录
    const abs = SEARCH_ROOTS.map((r) => path.join(r, dir)).find((p) => fs.existsSync(p));
    if (!abs) continue;
    for (const f of fs.readdirSync(abs)) {
      if (!/^words-batch-.*\.js$/.test(f)) continue;
      let arr = [];
      try { arr = require(path.join(abs, f)); } catch (e) { continue; }
      for (const o of arr) if (o && o.w && o.as) all.push({ pkg, file: f, o });
    }
  }
  return all;
}
function findWord(w) { return loadAll().filter((r) => r.o.w === w); }

/* ---------- 诊断 ---------- */
function diagnose(o) {
  const sn = String((o.as && o.as.sn) || '');
  const sg = (o.as && o.as.sg) || [];
  const r = rules.checkWord(o);
  const len = Array.from(sn).length;             // 与 rules 的字符计法一致（含标点/标注）
  // 净字数：去掉「(英文)」片段标注，只数中文正文——这才是"读起来多长"
  const plain = sn.replace(/\([a-z]+\)/gi, '');
  const net = Array.from(plain).length;
  const issues = [];

  // 门禁命中（只取跟"简洁"相关的，A15/A19/A30/A38/A39 及 A17）
  for (const x of [...r.L1, ...r.L2]) {
    const code = String(x.code || '');
    const msg = String(x.msg || x);
    if (/A15|A17|A19|A30|A38|A39|A16/.test(code + msg)) {
      issues.push({ code: (code || (msg.match(/A\d+/) || [''])[0]), msg });
    }
  }
  // 独立于门禁的长度分级（给"目标 ≤25"的提示，门禁按 A39 净中文 30 字报）
  //   门禁和写作目标统一按净中文 net 判——括号标注与标点不算"读起来长"
  if (net > HARD) issues.push({ code: 'A39', msg: `串联句净中文 ${net} 字（含标注 ${len}），超门禁线 ${HARD} 字` });
  else if (net > IDEAL) issues.push({ code: 'LEN', msg: `净中文 ${net} 字（含标注 ${len}），超写作目标 ${IDEAL} 字（还能再砍）` });
  // 去重
  const seen = new Set();
  const uniq = issues.filter((x) => { const k = x.code + x.msg; if (seen.has(k)) return false; seen.add(k); return true; });

  // 小句分析：找出不带片段标注的「陪衬半句」
  const clauses = rules.snClauses(sn);
  const TAG = /\([a-z]+\)/i;
  const cuts = clauses.map((c, i) => ({
    i,
    text: c.text,
    tagged: TAG.test(c.text),
    len: Array.from(c.text).length,
    // 建议砍：不带片段、不是最后一句（末句常是义项落点）
    droppable: !TAG.test(c.text) && i < clauses.length - 1,
  }));

  const verdict = uniq.length === 0 && net <= IDEAL ? 'OK' : (uniq.length === 0 ? '偏长' : '需改');
  return { w: o.w, len, net, verdict, issues: uniq, clauses: cuts };
}

/* ---------- 复核改写 ---------- */
function checkRewrite(o, sn) {
  const copy = JSON.parse(JSON.stringify(o));
  copy.as.sn = sn;
  // im 不强制同步：复核只看门禁
  const r = rules.checkWord(copy);
  return {
    len: Array.from(sn).length,
    L1: r.L1.map(String), L2: r.L2.map(String),
    ok: r.L1.length === 0 && r.L2.length === 0,
  };
}

/* ---------- 输出 ---------- */
function printOne(d) {
  const isSample = GOOD_BY_W.has(d.w);
  const tag = isSample ? '  ★你的手写范本' : '';
  console.log(`\n● ${d.w}  [净中文 ${d.net} 字 / 含标注 ${d.len}]  ${d.verdict}${tag}`);
  if (d.issues.length) {
    for (const it of d.issues) console.log(`   ✗ ${it.code}: ${it.msg}`);
  } else {
    console.log('   ✓ 门禁相关项全清');
  }
  const drop = d.clauses.filter((c) => c.droppable);
  if (drop.length) {
    console.log('   可砍的陪衬半句：');
    for (const c of drop) console.log(`     - ${c.text}`);
  }
  const tagged = d.clauses.filter((c) => c.tagged).length;
  console.log(`   小句 ${d.clauses.length} 段（带片段 ${tagged} / 不带 ${d.clauses.length - tagged}）`);
  // 风格对照：写完一句，跟用户自己写过的好句比长度
  if (!isSample && GOOD_NETS.length) {
    const cmp = d.net > GOOD_MID ? '偏长' : (d.net < GOOD_NETS[0] ? '偏短' : '在你的风格区间');
    console.log(`   你的好句基准：净 ${GOOD_RANGE} 字（中位 ${GOOD_MID}）→ 本句 ${cmp}`);
  }
}

/* ---------- 展示范本库 ---------- */
function printSamples() {
  console.log(`你手写的好句范本（${GOOD.items.length} 条，净 ${GOOD_RANGE} 字，中位 ${GOOD_MID} 字）`);
  const criteria = (GOOD.meta && GOOD.meta.criteria) || [];
  if (criteria.length) {
    console.log('好句三条标准：');
    criteria.forEach((c, i) => console.log(`  ${i + 1}. ${c}`));
  }
  console.log('\n写新句时照这些的简洁程度和句式来：\n');
  for (const x of GOOD.items) {
    console.log(`● ${x.w}  [净 ${netOf(x.sn)} 字]`);
    console.log(`   ${x.sn}`);
    console.log(`   技法：${x.skill}`);
  }
}

/* ---------- 主流程 ---------- */
if (args.includes('--sn')) {
  // 临时句诊断：--sn '句子' --sg 'p:t:m,p:t:m'
  const i = args.indexOf('--sn');
  const sn = args[i + 1];
  const j = args.indexOf('--sg');
  const sg = j > -1 ? args[j + 1].split(',').filter(Boolean).map((x) => {
    const [p, t, m] = x.split(':');
    return { p, t, m };
  }) : [];
  if (!sn) { console.error('用法：node tools/sn-tidy.js --sn "句子" --sg "we:我们:熟词,l:靴子:象形"'); process.exit(1); }
  const o = { w: '(临时)', cn: '', as: { sn, sg, k: sg.length, im: ['临时'] } };
  printOne(diagnose(o));
} else if (args.includes('--check')) {
  // 复核改写：--check welcome '新句子'
  const i = args.indexOf('--check');
  const w = args[i + 1];
  const sn = args.slice(i + 2).join(' ');
  const found = findWord(w);
  if (!found.length || !sn) { console.error('用法：node tools/sn-tidy.js --check welcome "新句子"'); process.exit(1); }
  const res = checkRewrite(found[0].o, sn);
  console.log(`复核 ${w} → ${res.len} 字`);
  console.log(res.ok ? '✓ L1/L2 双清' : `✗ L1 ${res.L1.length} 项 / L2 ${res.L2.length} 项`);
  [...res.L1, ...res.L2].forEach((x) => console.log('   ', x));
} else if (args.includes('--examples')) {
  printSamples();
} else if (args.includes('--scan')) {
  const all = loadAll();
  const rows = all.map((x) => ({ ...x, d: diagnose(x.o) }))
    .filter((x) => x.d.verdict !== 'OK')
    .sort((a, b) => b.d.net - a.d.net)
    .slice(0, limit);
  console.log(`全库扫描：${all.length} 词，取前 ${rows.length} 条（净中文 >25 字或门禁命中）`);
  for (const x of rows) {
    const codes = [...new Set(x.d.issues.map((i) => i.code))].join(',');
    console.log(`${String(x.d.net).padStart(2)}字 ${x.o.w.padEnd(18)} ${x.pkg.padEnd(10)} ${codes}`);
    console.log(`     ${x.o.as.sn}`);
  }
  if (wantJson) {
    const out = rows.map((x) => ({ w: x.o.w, pkg: x.pkg, file: x.file, sn: x.o.as.sn, len: x.d.len, issues: x.d.issues, droppable: x.d.clauses.filter((c) => c.droppable).map((c) => c.text) }));
    const fp = path.join(ROOT, 'tmp/sn-tidy.json');
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, JSON.stringify(out, null, 2) + '\n');
    console.log(`\n已写 ${fp}`);
  }
} else {
  // 位置参数里排除「选项名 + 它的值」，避免 --dir/--pkg/--limit 的值被当成词
  const OPT_WITH_VALUE = ['--limit', '--pkg', '--dir', '--sn', '--sg', '--check'];
  const words = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (OPT_WITH_VALUE.indexOf(a) > -1) { i++; continue; }
    if (a.startsWith('--')) continue;
    words.push(a);
  }
  if (!words.length) {
    console.log('串联句精简助手');
    console.log('  node tools/sn-tidy.js welcome          # 诊断一个词');
    console.log('  node tools/sn-tidy.js --examples       # 看你手写的好句范本');
    console.log('  node tools/sn-tidy.js --scan           # 全库扫长句');
    console.log('  node tools/sn-tidy.js --check welcome "新句子"  # 复核改写');
    console.log('  node tools/sn-tidy.js --sn "句子" --sg "we:我们:熟词"  # 不依赖词库');
    console.log('  node tools/sn-tidy.js welcome --dir D:/proj     # 指定词库根目录');
    process.exit(0);
  }
  for (const w of words) {
    const found = findWord(w);
    if (!found.length) {
      console.log(`\n● ${w}  未找到（词库目录 ${PKGS.map((x) => x[1]).join(' / ')} 都不存在？）`);
      console.log('   在含 miniprogram/data 的项目根目录运行，或加 --dir <项目根>；包内未带词库时改用 --sn 直接诊断句子。');
      continue;
    }
    for (const f of found) printOne(diagnose(f.o));
  }
}
