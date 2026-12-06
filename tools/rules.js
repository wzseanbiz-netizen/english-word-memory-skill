/**
 * 双法词条规则引擎 —— 单一事实来源的代码实现
 * 规则依据：miniprogram/规则手册.md（改规则先改手册，再改这里）
 *
 * 导出：
 *   MTAGS        方法一合法标签
 *   CODES        编码表
 *   PRIORITY     选段优先级
 *   LIMITS       各长度上限
 *   checkAs(e)   方法一校验 → {L1:[], L2:[]}
 *   checkAf(e)   方法二校验 → {L1:[], L2:[]}
 *   checkTop(e)  顶层字段校验 → {L1:[], L2:[]}
 *   checkWord(e) 全量校验，合并三层
 */

/* ---------------- 常量 ---------------- */
// 意象归属表：画面 → 唯一归属字母（权威表 + 用户点名扩展 + 全库独占画面），由 tmp/gen-pic-owner.js 生成
const PIC_OWNER = require('./pic-owner.json');

const MTAGS = ['熟词', '拼音', '拼音首字母', '编码', '象形', '拟声', '发音动作', '构词', '谐音'];

// 方法一绝不许出现的标签（属于方法二）
const FORBIDDEN_TAGS = ['前缀', '词根', '后缀'];

// 总原则（用户 2026-11-25「谐音少用，编码不能乱编」）：
//   ①谐音是最后兜底——整词纯谐音(A5)、谐音过半(A6)、单段谐音(A2)已硬拦，PRIORITY 排最末；
//   ②编码不乱编——意象须真实(渲染层人工判/A10 禁英文括号)、要与片段形或音有合理联系
//     （bu≈布/re≈热/co=可乐；不能毫无依据乱配）、音近码如实标编码别冒充拼音(见译码铁律)。
//     注：全库编码段 49 种「同段多意象」多为合法变体(e=鹅/一只鹅、ro=入/肉/绕圈)，
//     故「对上形音」立为选码原则，不做逐字硬门禁，以免误伤存量。
//   ③意象须真实存在、生造组合换拆法（渲染层判据，门禁 A10/A22 兜底）。

// 编码表：字母/组合 → 固定中文意象（规则手册 2.5）
const CODES = {
  e: '鹅', i: '蜡烛', x: '剪刀', o: '圆圈', p: '皮鞋', u: '一只杯子',
  im: '姨妈', com: '电脑', tion: '神', sion: '神', ation: '爱神', lation: '雷神',
  // ion/ction 不入编码表（用户 2026-12-05 定：ction=神 是硬编码，去掉；ion 单独读不是「神」无出处按 A34 拦）
  // er/ent/ci/cu/con/de/di/ex/en/em 硬编码已清（用户 2026-12-05 定：属拼音，按画面写标拼音）
  // 拼音整音节固定意象（用户 2026-11-04 定，见 A26）
  // ci/cu/con/de/di/ex/en/em 硬编码已清（用户 2026-12-05 定：属拼音，按画面写标拼音）
  // 罗马数字编码（用户 2026-11-11 定，见 A31）
  //   iv=四(4), v=五(5), vi=六(6)：罗马数字作为固定编码
  //   v 还有象形「夹子」的合法用法（DECK_LETTER），A31 只对「编码」标签生效
  iv: '四', v: '五', vi: '六',
  // g = 鸽子（用户 2026-11-26 定，见 A33）
  //   g 读 /dʒiː/ → 鸽，是**读音**联想，不是书写形状，故归「编码」。
  //   此前库里 161 处把 g=鸽子 标成「象形」，属形状与读音混淆，已批量改为「编码」。
  g: '鸽子',
  // fi = 鱼（用户 2026-11-26 定）：取 fish 开头两字母，读 /fɪ/ 即"鱼"的音头，
  //   与课件组合表同性质，可直接标「编码」。
  fi: '鱼'
};

// 音近编码库（谐音唯一合法出口）——用户 2026-12-06 定：
//   「把所有谐音都禁掉，以后能用的谐音都放入编码库，编码库有的才能用。放入编码库的要经过审核才能放。」
// 口径：
//   ①「谐音」标签整体废弃，写了报 A48（L1），不再有例外；
//   ②确需音近联想，段值先登记到这里（须经用户审核），使用时标「编码」，走 A34 出处校验 + A41 值对齐；
//   ③A5/A6 的质量兜底改为对「音近编码段」计数（整词全音近 / 3 段以上过半 → L2）。
const XIEYIN_CODES = {
  // 经用户审核入库的音近段写在这里，格式 `段: '意象'`。
  // 未审核前保持为空——空表即「一个音近码都不许用」。
};
Object.assign(CODES, XIEYIN_CODES);

// 音译专用字表（A49）——用户 2026-12-06 定：
//   「accordion：阿克(ac)和科尔(cor)（有非法谐音）；occasion：奥克(oc)擦（有非法谐音）；
//     retrogression：瑞绰(retro)；proportion：普罗(pro)…后面还有…」
//   这些字在现代汉语里基本只出现在音译/外来名里（阿克、科尔、普罗、瑞绰、奥姆尼…），
//   用它们拼出来的多字「拼音」段其实不是中文词，就是谐音换了个标签配色。
//   判据只认「整段每个字都在本表」——儿子/册子/肚子/鼻子/擦布 这些真词里的字大多不在表内，自然放过。
const YINYI_CHARS = new Set(('阿克阿尔奥瑞绰珀桑坦蒂娜兹逊勒姆妮娅琳莎玛芭娃弗茨迪萨厄埃艾伊斯' +
  '科普若罗特布苏恩提瓦诺蒙巴尼塔洛维卡塞森基奇汉多波戈帕佩麦丹卢库穆谢佐').split(''));

// 生活常识缩写码（用户 2026-11-26 定：「日常生活用到的好理解的，包括 IC=IC卡、
//   CT=医院的CT检查、ID=身份证 都可以通过」）
//   这类码不是课件象形、也不是拼音，是学生本来就会的常识缩写：看到 CT 就想到医院那台机器，
//   零认知负担，所以直接进编码库，与课件码同权（A34 认账）。
//   库里存「中文核心词」，实际写全称也算对齐（A41 用包含判定）：
//     ct 写「CT检查」「医院的CT检查」都过；写「餐厅」「抽屉」则报，那个码不再代表检查。
//   白名单外的英文缩写不进库，仍然按 A34 报。
const LIFE_ABBR = {
  ic: '卡片',        // IC 卡
  ct: '检查',        // 医院的 CT 检查
  id: '身份证',
  tv: '电视',
  cd: '光盘',
  dvd: '影碟',
  dna: '基因',
  usb: 'U盘',
  app: '应用',
  atm: '取款机',
  gps: '导航',
  vip: '贵宾'
};

// A10 允许出现在意象里的常识缩写（只放行这几种，其它英文照拦）
const ABBR_EN = /^(IC|CT|ID|TV|CD|DVD|DNA|USB|APP|ATM|GPS|VIP|OK)$/;

// 课件 I:\英文编码.pptx 的标准表（第 4–55 页 = 26 个字母；第 59/84/109/110 页 = 38 个组合）。
// 「后面的按课件」——新词一律以这张表为准。老词只改了 DECK_SWITCHED_* 列出的部分。
const DECK_LETTER = {
  // g 不在形状象形表：g 与 j 同带钩，但「钩子」只给 j（A43），
  //   g 走鸽子（CODES 读音编码）或哥（拼音首字母），没有形状象形这一路。
  a: '苹果', b: '笔', c: '月牙', d: '笛子', e: '鹅', f: '斧头',
  h: '椅子', i: '蜡烛', j: '钩子', k: '机关枪', l: '靴子', m: '汉堡包',
  n: '门', o: '甜甜圈', p: '皮鞋', q: '气球', r: '小草', s: '海马',
  t: '伞', u: '水桶', v: '夹子', w: '王冠', x: '剪刀', y: '晒衣杆', z: '闪电'
};

// g 的归类说明（用户 2026-11-26 定，A43）：
//   g 与 j 的手写体都带钩，但「钩子」意象只给 j（j 只有这一个选择、没退路）。
//   g 一律不用钩子：鸽子走**读音编码**（g 读 /dʒiː/ → ge → 鸽，CODES.g），
//   哥走**拼音首字母**（gē→g）。全库 g=钩子（象形）已清零，写了报 A43。

const DECK_COMBO = {
  ab: '阿伯', ad: '阿弟', al: '阿里', ap: '阿婆', ar: '矮人', au: '遨游',
  bl: '玻璃', br: '病人', ch: '菜花', ck: '刺客', cl: '齿轮', co: '可乐',
  com: '电脑', cr: '超人', cu: '醋', ic: 'IC卡', im: '姨妈', ive: '夏威夷',
  oo: '眼镜', or: '或者', ou: '藕', ph: '电话', pl: '漂亮', pr: '仆人',
  sh: '上海', dr: '大人', sl: '森林', fl: '俘虏', squ: '山区', fr: '妇人',
  st: '石头', gl: '公路', sw: '书屋', gr: '工人', th: '图画', tion: '神',
  tr: '土人', wh: '舞会',
  // ing = 鹰（用户 2026-11-09 定）：-ing 后缀整段取「鹰」(yīng≈ing)，比拆 in+g 更干净
  ing: '鹰'
};

// 已按用户 2026-11-04 指令切换完的历史词（新词同样照此写，A25 会拦回退）
const DECK_SWITCHED_LETTER = {
  b: ['笔'], r: ['小草'], c: ['月牙'], d: ['笛子', '弟弟'], t: ['伞', '梯子']
};
const DECK_SWITCHED_COMBO = { al: '阿里' };

// 选段优先级（规则手册 2.4），越靠前越优先
const PRIORITY = ['熟词', '拼音', '拼音首字母', '编码', '象形', '构词', '发音动作'];

// 各种上限（规则手册 2.8 / 2.9 / 2.10）
// 阈值按现有 738 词的实际分布定在 p95，不是凭感觉：
//   rz p95=46 / im单条 p95=15 / sn p95=47 / af.m p95=12
const LIMITS = {
  segMin: 1, segMax: 6,        // 段数（1 段仅限 ≤5 字母短词，见 A2）；少能拆出就用少的，拆不出时可多拆到 6 段，要求串联句简洁
  oneSegMaxLen: 5,             // 单段只允许这么长的短词
  tMaxCn: 8,                   // 意象汉字数上限
  imMin: 1, imMax: 3,          // 分镜条数（实测 2 条为主，3 条次之）
  imItemMax: 15,               // 单条分镜字数
  snMax: 60,                   // 串联句字数（实测 max=59）
  snWarn: 41,                  // 【旧口径，2026-12-06 起 A39 不再使用】按含标注全字符计数，会误伤 5–6 段长词
  snNetWarn: 30,               // 串联句净中文字数上限（用户 2026-12-06 定：只数中文，括号标注与标点不计；目标仍 8–25）
  rzMax: 45,                   // 选择理由字数
  afM: 16                      // 词素释义字数
};

const AF_KEYS = ['pre', 'rt', 'suf', 'comp', 'fam', 'gl', 'an'];

// 汉字 → 拼音首字母集合（多音字存多个），A22 逐字核对用。
// 由 tools/build-py-initial.py 生成（pypinyin，GB2312 全集 + 词库实际用字）。
let PY_INIT = null;
try { PY_INIT = require('./py-initial.json'); } catch (err) { PY_INIT = null; }

// 汉字 → 拼音（无声调，多音字存多个），A37 核对「拼音段的字母串是否真读得出这个字」用。
// 由 tmp/gen-hanzi-pinyin.js 用 pinyin-pro 从全库实际用字现生成（2051 字）。
let HANZI_PY = null;
try { HANZI_PY = require('./hanzi-pinyin.json'); } catch (err) { HANZI_PY = null; }

// t 的候选读音：每个字的任一读音都算（意象常写「一袋米」「一层皮」），
// 外加整串连写（饿了 → e+le = ele）。字数 ≤6 才做连写枚举，避免组合爆炸。
function tPinyins(t) {
  const chars = String(t || '').replace(/[^\u4e00-\u9fa5]/g, '');
  if (!chars || !HANZI_PY) return null;
  const sets = [];
  for (const ch of chars) {
    const v = HANZI_PY[ch];
    if (!v) return null; // 表里没有这个字，不判，避免误伤
    sets.push(v.split('/'));
  }
  const one = new Set();
  for (const s of sets) for (const x of s) one.add(x);
  if (chars.length <= 6) {
    let acc = [''];
    for (const s of sets) {
      const next = [];
      for (const a of acc) for (const x of s) if ((a + x).length <= 12) next.push(a + x);
      acc = next;
      if (acc.length > 400) break;
    }
    for (const a of acc) one.add(a);
  }
  return one;
}

// 数字形似的字母 → 数字（用户 2026-11-26 定：110=llo、10=lo、200=zoo、50=so、600=boo）。
// 字母形状像数字：1 像 l、2 像 z、5 像 s、6 像 b、0 像 o。
// 整段全部由这些字母组成时，就能当数字象形码用（A34 豁免、A40 核对数字）。
const DIGIT_SHAPE = { l: '1', z: '2', s: '5', b: '6', o: '0' };
function digitShapeNum(p) {
  const s = String(p || '').toLowerCase();
  if (!s) return null;
  let out = '';
  for (const ch of s) {
    const d = DIGIT_SHAPE[ch];
    if (!d) return null;
    out += d;
  }
  return out;
}

// A30 历史待修词基线：2026-11-05 全库扫描出的「串联句片段出场顺序与切分不符」词条。
// 登记在这里的词暂不报 L1，改好一条就从 JSON 里销一条；新写的词一律按 A30 硬拦。
// 清单与进度用 `node tools/check-order.js` 查，`--prune` 自动销账。
let ORDER_BASELINE = null;
try { ORDER_BASELINE = new Set(require('./order-baseline.json')); } catch (err) { ORDER_BASELINE = new Set(); }

// A34 历史待清白名单：「标编码但编码库无此条」的 (词|段)，2026-11-26 全库扫描出的存量。
// 规则已按用户要求硬拦（编码必须在编码库里有才能用），这里只是给历史词一个销账缓冲；
// 改好一条就从 JSON 里删一条，新写的词不在名单里，一律 L1。
let CODE_BASELINE = null;
try { CODE_BASELINE = new Set(require('./code-baseline.json')); } catch (err) { CODE_BASELINE = new Set(); }

// A35 停用「拟声」标签（用户 2026-11-26 定：拟声不好记，白加记忆负担），规则体直接硬拦，
// 不需要外部白名单；tools/onomatopoeia.json 及 tmp/gen-onomato.js 仅作历史留档，不再引用。

// A50 历史待清基线（用户 2026-12-06 定：「先立成判据 A50，以后按批次清理」）：
//   2026-12-06 全库普查出的「段值没在句子里落地」词条（精讲 2006 词）。
//   登记在这里的词暂不报 L1，改好一条就从 JSON 里销一条；新写的词一律按 A50 硬拦。
//   进度用 `node tmp/check-landing.js` 查（口径与本规则同源，调 rules.segmentLanding）。
let LANDING_BASELINE = null;
try { LANDING_BASELINE = new Set(require('./landing-baseline.json')); } catch (err) { LANDING_BASELINE = new Set(); }

// A50 豁免：本身没有画面的功能义段（前缀/后缀义「的」「不」「在」等），落地无意义。
const LANDING_VIRTUAL = new Set(('的地得在不和与或也都就才而之其是了着一个把被让给向到从有要能会上下里外这那').split(''));

/* ---------------- 工具 ---------------- */
const cnLen = (s) => (String(s || '').match(/[\u4e00-\u9fa5]/g) || []).length;

function push(box, level, code, msg) {
  box[level].push(code ? `[${code}] ${msg}` : msg);
}

/**
 * A30：串联句里各片段意象的「首次出现位置」必须与 sg 切分顺序一致。
 *
 * 学生是按场景先后回忆片段、再把片段拼回单词的。若句子先出场第 2 段再出场第 1 段，
 * engine(e n + g i n e) 会被回忆成 gineen，gesture(g + esture) 会被回忆成 estureg。
 * 用户 2026-11-05 指出：「如果是吉恩一摁，那就变成 gineen 了」。
 *
 * 定位口径（单一事实来源，tools/check-order.js 直接复用）：
 *   ① 优先找串联句里的 (p) / （p）括号标注 —— 生成器写 sn 时会把片段放进括号，最可靠；
 *   ② 没标全的退回找意象词 t（含去量词、末两字兜底），要求每段都命中且位置互不重合；
 *   ③ 片段字母重复（re+qui+re）或定位不全时判为「不可判定」，不误报。
 *
 * 返回 { ok, hits, reason }；ok=false 才是真违规。
 */
function segmentOrder(sn, sg) {
  sn = String(sn || '');
  if (!sn || !Array.isArray(sg) || sg.length < 2) return { ok: true, reason: '不适用' };
  const ps = sg.map((s) => String(s.p || '').toLowerCase());
  const hasDup = new Set(ps).size !== ps.length;

  // 取某段在句中的全部出现位置（括号标注优先，退到意象词）
  const positions = (needle) => {
    const out = [];
    if (!needle) return out;
    let i = sn.indexOf(needle);
    while (i > -1) { out.push(i); i = sn.indexOf(needle, i + 1); }
    return out;
  };
  // 括号标注索引：把 "(l l)"（两段同字母合写）、"(ti)"、"（re）" 拆成逐 token 的位置表
  const marksOf = {};
  const annRanges = [];
  const annRe = /[(（]([A-Za-z][A-Za-z ]*)[)）]/g;
  let am;
  while ((am = annRe.exec(sn)) !== null) {
    annRanges.push([am.index, am.index + am[0].length]);
    const body = am[1].trim();
    let cur = am.index + 1;
    body.split(/\s+/).filter(Boolean).forEach((tok) => {
      const at = sn.indexOf(tok, cur);
      const key = tok.toLowerCase();
      (marksOf[key] = marksOf[key] || []).push(at > -1 ? at : am.index);
      if (at > -1) cur = at + tok.length;
    });
  }
  // 值定位时要排除落在别的片段标注里的位置：gynecology 的「吉」落在 (logy) 里，
  // 不排除会把 gy 判到 logy 的位置上，凭空报出段序错误。
  const insideAnn = (i) => annRanges.some((r) => i >= r[0] && i < r[1]);
  const letterCount = {};
  ps.forEach((p) => { letterCount[p] = (letterCount[p] || 0) + 1; });
  const poolOf = (s) => {
    const p = String(s.p || '').toLowerCase();
    if (marksOf[p] && marksOf[p].length) return { list: marksOf[p].slice(), by: '(' + p + ')' };
    const t = String(s.t || '').replace(/[（(].*$/, '').trim();
    const cands = [t];
    const bare = t.replace(/^(一把|一只|一个|一条|一根|一座|一道|一对|一|两|那|这)/, '');
    if (bare && bare.length >= 2 && bare !== t) cands.push(bare);
    const hz = (t.match(/[\u4e00-\u9fa5]/g) || []).join('');
    if (hz.length >= 3) cands.push(hz.slice(-2));
    // 单字意象（热/门/笔…）：整句只出现一次时位置唯一，可判序；出现多次时多半是常用字
    // （是/在/了…），拿第一次出现当片段位置会误判，一律跳过。
    // 例外（2026-12-07）：该字母在切分里本身就重复（re+re），且句中次数够每一段用一处，
    // 就像 (l l) 那样按出现次序分配，可以判序。
    let solo = '';
    if (hz.length === 1) {
      const occ = positions(hz).filter((i) => !insideAnn(i));
      if (occ.length === 1 || (letterCount[p] > 1 && occ.length >= letterCount[p])) solo = hz;
    }
    for (const c of cands.concat(solo ? [solo] : [])) {
      if (!c || (c.length < 2 && c !== solo)) continue;
      const list = positions(c).filter((i) => !insideAnn(i));
      if (list.length) return { list: list, by: c };
    }
    return null;
  };

  /* 2026-12-07 改（用户定「判不了就报 L2」）：
     旧版遇到片段字母重复（s+s、re+re）直接「不可判定」放过 → 句首抢跑的段序错误全漏。
     新口径：重复字母按「第 k 个同字母段取第 k 处出现」定位；句中出现次数不够 k 段 →
     定位不足，返回 weak（调用方报 L2 而不是静默放过）。 */
  const seen = {};
  const hits = [];
  for (let i = 0; i < sg.length; i++) {
    const pool = poolOf(sg[i]);
    if (!pool) return { ok: true, weak: hasDup, hits: hits, reason: '片段定位不全' };
    const key = ps[i];
    const k = (seen[key] = (seen[key] || 0) + 1) - 1;
    if (pool.list.length <= k) {
      return { ok: true, weak: true, hits: hits, reason: `片段「${key}」在句中只出现 ${pool.list.length} 处，不够它重复的 ${k + 1} 段` };
    }
    hits.push({ pos: pool.list[k], by: pool.by });
  }

  const bad = hits.some((h, i) => i > 0 && h.pos < hits[i - 1].pos);
  return { ok: !bad, hits: hits, reason: bad ? '片段出场顺序与切分顺序不一致' : '' };
}

/**
 * A50 段值落地（用户 2026-12-06 定）：每个片段的意象都必须在串联句里真的画出来。
 *
 * 起因：A30 只判「片段出场顺序」，不管值有没有出现。diversity 切到 i(我)+ty(太阳)，
 * 句子写「他把货摆出多样性，太阳底下铺了半条街」，顺序对、门禁过，但「我」根本没出现；
 * declivity 的 c(月牙) 同样凭空消失。学生照句子回忆，拼不回这个字母。
 *
 * 口径：
 *   ① 值去尾「的/地」（后缀义），整串出现在 sn 即算落地；
 *   ② 整串不在、但值的每个汉字都在 sn（同义改写，如「受欢迎的」→「受大众欢迎」）也算——
 *      这条只是防误报，值本身仍应尽量原样写出来；
 *   ③ 纯功能义段（LANDING_VIRTUAL 里的「的/不/在/一」等）豁免，它们本来就没有画面。
 *
 * 返回漏落地的段名数组 ['c=月牙', ...]。
 */
function segmentLanding(sn, sg) {
  const text = String(sn || '');
  const miss = [];
  if (!text || !Array.isArray(sg)) return miss;
  for (const s of sg) {
    let t = String((s && s.t) || '').trim().replace(/[（(].*$/, '');
    if (!t) continue;
    // 省略号是排版占位符不是意象（in=在…里 这种库值），先剥掉再判落地（2026-12-06 补）
    t = t.replace(/[…]+|\.{3,}/g, '').replace(/[的地]$/, '');
    if (!t || LANDING_VIRTUAL.has(t)) continue;
    if (text.includes(t)) continue;
    if ([...t].every((c) => text.includes(c))) continue;
    miss.push(s.p + '=' + t);
  }
  return miss;
}

/* ---------------- 方法一 ---------------- */
/**
 * 把串联句切成小句，返回 [{text,start}]（start 为在 sn 中的起始下标）。
 * 用户 2026-11-19：串联句必须是一条因果链，先能分句才谈得上查逻辑。
 */
function snClauses(sn) {
  const out = [];
  const re = /[^，,。；;：:、！!？?]+[，,。；;：:、！!？?]?/g;
  // 破折号也是句界（2026-12-05 补）：「动作——释义」的释义是贴标签不是动作，
  //   不切开的话 A19 抓不到「——减弱、减轻」这类破折号甩尾。
  const parts = String(sn || '').split(/——|—/);
  parts.forEach((part, idx) => {
    if (idx > 0) out.push({ text: '——', start: 0 });
    let m;
    const re2 = new RegExp(re.source, 'g');
    while ((m = re2.exec(part))) {
      const text = m[0].trim();
      if (text) out.push({ text, start: m.index });
    }
  });
  return out;
}

/**
 * A19 逻辑链审查（用户 2026-11-19 提出，最高优先级）。
 * 判据：一条 sn 只能是一条因果链，不能是几个画面并列。三问自检的机械版：
 *   ① 解说/判断式收尾：末小句没挂片段、却是「这就是/是个/成了/被…得」这类事后贴标签
 *      ①-b（2026-11-25 补）短判断句「这是X/那是X/就是X」也是贴标签——和破折号甩尾
 *      （——那是X）同源，上一轮机械去破折号时换成了它，本质没变。只抓短句(≤9字)，
 *      排除疑问/时间量词/固定搭配，避免误伤「一坐就是半天」「整间屋子都是谈话声」。
 *   ② 空连接：逗号夹住「跟/和/与」，两个名词硬拼，中间没有动作
 *   ③ 并列堆叠：三句以上、多句挂着片段、全句找不到一个因果/目的连接词
 * 返回 [{code,msg}]，checkWord（L2 提示）与全库审查脚本共用同一份判据。
 */
// A46 判定：句子有没有谓语（常用动词表 + 结构助词）
//   动词表取高频实义动词；结构助词（了/着/过/在/把/被/让/给…）几乎出现在每个
//   完整中文句里，二者取并集即可大幅压低误伤率。
const PRED_VERBS = ('是 有 说 看 吃 走 拿 给 放 打 开 关 写 读 来 去 上 下 出 进 起 到 在 用 做 想 变 成 住 站 坐 躺 爬 跳 跑 飞 游 停 见 找 问 答 喊 叫 哭 笑 唱 吹 弹 拉 推 挤 压 拧 甩 扔 丢 捡 提 扛 背 抱 搂 牵 抓 捏 掐 切 砍 劈 削 磨 擦 扫 拖 洗 刷 梳 剪 缝 烧 烤 煮 炒 蒸 炖 熬 泡 浸 凉 冻 化 拆 装 拼 接 连 系 绑 扎 捆 卷 叠 摆 搁 垫 塞 填 堵 钻 挖 埋 种 养 喂 赶 追 逃 躲 藏 寻 探 观 望 盯 瞄 眨 揉 搓 拍 摸 抚 触 吻 亲 咬 啃 舔 吞 咽 嚼 呕 吸 呼 叹 咳 敲 叩 击 撞 碰 绊 摔 跌 滚 溜 滑 冲 闯 退 返 让 请 求 劝 偷 抢 夺 赚 赔 付 收 交 还 借 存 取 算 量 称 评 议 论 谈 讲 聊 告 报 递 送 寄 传 播 发 印 抄 录 记 解 译 翻 编 画 描 涂 抹 理 整 办 搞 干 产 修 补 结 锁 闭 合 张 展 铺 摊 置 降 升 落 沉 浮 漂 流 漏 渗 撑 支 架 堆 积 聚 集 汇 分 散 撒 换 调 配 和 拌 搅 研 碎 拿 握 持 扶 按 顶 抬 举 扛 顶 托 端 捧 掐 拧 转 摇 晃 摆 动 静 停 留 待 等 守 候 晾 迎 送 接 遇 碰 撞 闻 听 嗅 尝 咬 嚼 吞 咽 吐 喘 叹 泣 啼 喊 呼 吸 吹 弹 奏 敲 打 拍 推 拉 提 抬 举 扛 背 抱 牵 领 带 赶 追 逃 躲 藏 找 寻 探 察 观 看 望 见 遇 碰 谈 说 讲 聊 问 答 告 诉 递 送 寄 交 还 借 买 卖 付 收 算 数 量 称 称 评 议 论 读 写 画 唱 弹 拉 打 拿 放 给 送 传 交 还 借 买 卖 付 收 算 量 称 评 议 论 谈 讲 告 报 通 递 送 寄 传 播 发 印 刷 抄 录 记 载 注 解 释 译 翻 著 编 撰 写 题 画 描 涂 抹 擦 揩 扫 清 理 整 办 搞 弄 做 干 修 补 缝 织 编 结 系 绑 捆 扎 拴 锁 关 闭 合 张 开 展 铺 摊 摆 放 置 安 装 拆 卸 起 降 升 落 下 沉 浮 漂 流 淌 漏 渗 浸 泡 沉 底 顶 撑 支 垫 架 叠 摞 堆 积 聚 收 集 汇 分 散 撒 播 传 递 交 换 调 配 和 拌 搅 匀 磨 研 碎').split(/\s+/);
const PRED_MARK = /了|着|过|把|被|让|给|向|到|从|要|能|会|就|才|都|也|还|又|再|已|曾|将|为|跟|和|与|或|但|而|则|地|得|叫|请|使|令|求|劝|替|同|朝|对|按|依|据|凭|靠|沿|随|离|由于|因为|所以|但是|可是|然而|于是|然后|接着|首先|其次|最后|终于|忽然|突然|渐渐|慢慢|一直|总是|从不|曾经|已经|正在|将要|可以|能够|应该|必须|需要|想要|打算|准备|开始|继续|保持|成为|变成|当作|看作|叫做|称为|属于|存在|发生|出现|消失|产生|形成|是|有/;
// A39 净中文字数：去掉「热(re)」这类括号标注、以及标点符号，只数汉字。
//   用户 2026-12-06 定：长词的标注本身就占 30+ 字符，不该计入句长。
function netCnLen(sn) {
  return String(sn || '')
    .replace(/[（(][^）)]*[）)]/g, '')   // 去括号标注（全角/半角）
    .replace(/[^\u4e00-\u9fa5]/g, '')    // 只留汉字
    .length;
}

function hasPredicate(sn) {
  const s = String(sn || '');
  if (!s) return true; // 空句由别的规则管
  for (const v of PRED_VERBS) if (s.indexOf(v) > -1) return true;
  return PRED_MARK.test(s);
}

function auditSnLogic(sn, sg) {
  const issues = [];
  const s = String(sn || '');
  if (!s) return issues;
  const clauses = snClauses(s);
  const last = clauses[clauses.length - 1];
  const TAG = /\([a-z]+\)/i;
  const TRIM = /[，,。；;：:、\s]+$/;
  const clean = (x) => x.replace(TRIM, '');

  // ① 解说 / 判断式收尾
  //    「完成了」是动作结果、「当成了/讲成了」是动作，都不算贴标签，用后行断言排除
  const TAIL = /^(这?就是|意思是|即所谓|也就是|指的是|就是说|堪称|算得上|真是|确实是|实在是|果然是|算是|分明是|原来是)|((?<![完当做看变讲改])成了|是个|被[^，。]{0,6}得)/;
  if (clauses.length >= 2 && last && !TAG.test(last.text) && TAIL.test(clean(last.text))) {
    issues.push({ code: 'A19', msg: `末段「${clean(last.text)}」是解说/判断，应让动作自己收尾` });
  } else if (/这就是|意思是|即所谓|也就是说/.test(s)) {
    issues.push({ code: 'A19', msg: '串联句以解释收尾，应是具体场景' });
  }

  // ①-c 破折号甩尾（2026-12-05 补）：「动作——减弱、减轻」的释义是贴标签，
  //   和「这就是X」同源。判据：sn 里有破折号，且破折号后的内容——
  //   既不含片段标注(p)（说明不是段落在继续），又无谓语（说明不是动作在继续），
  //   纯甩了个释义标签。三者都满足才拦，避免误伤「跑——一圈又一圈」这类动作延续。
  const dashIdx = s.indexOf('——');
  if (dashIdx > -1) {
    const afterDash = s.slice(dashIdx + 2);
    if (!TAG.test(afterDash) && !hasPredicate(afterDash)) {
      issues.push({ code: 'A19', msg: `破折号甩尾「${afterDash.replace(/[。，,；;]$/, '')}」是贴标签，释义应融进动作` });
    }
  }

  // ①-b 短判断句收尾 = 贴标签（和破折号甩尾同源）。条件全部满足才拦：
  //   - 末小句不挂片段、是短判断句(≤9字)
  //   - 以「这是/那是/就是/便是/正是/才是/全是/都是 + 表语」结构收尾
  //   - 排除疑问句、时间量词尾、固定搭配(就是说/如此/这样)
  if (clauses.length >= 2 && last && !TAG.test(last.text) && !issues.length) {
    const t = clean(last.text);
    const HEAD = /^(这|那|它|其|此|这一|那一|这[阵件张颗道场片只条口家位根把副声座笔支])?(就|才|便|也|正|真|全|都)?是/;
    const MID = /(就|才|便|也|正|真|全|都)是[^，。]{0,6}$/;
    const SKIP = /谁|什么|哪|怎么|为何|多少|吗|呢|吧|就是说|换句话说|如此|这样|那样|这么|那么|半天|整天|一夜|上午|下午|晚上|多年|一辈子|许久|一会儿|一阵|一路|一身|一天|两年|三年/;
    if (Array.from(t).length <= 9 && !SKIP.test(t) && (HEAD.test(t) || MID.test(t))) {
      issues.push({ code: 'A19', msg: `末段「${t}」是判断式贴标签，词义应融进动作` });
    }
  }

  // ② 空连接：只认「甲跟乙，」这种把两个人物硬拼、后面另起一件事的写法。
  //    「我和他一起敲」「端着 A 和 B」都是正常并列，不算问题——抽检 10 条中 8 条是这类，
  //    故把范围收到只查「跟」、且「跟」到逗号之间不含「着/了/过」。
  if (/(?:\([a-z]+\))+\s*跟\s*[^\s，。着过了]{1,8}[，,]/.test(s)) {
    issues.push({ code: 'A19', msg: '「跟」把两个名词硬拼、后面另起一件事，中间缺动作，逻辑接不上' });
  }

  // ③ 并列堆叠：全靠逗号连接，缺因果或目的。要求三句以上且至少三句挂着片段，
  //    避免把「跺脚去够，东西在上面，够不着」这类有结果关系的句子误判。
  if (clauses.length >= 3) {
    const LINK = /(因为|所以|为了|于是|结果|只好|才|便|就|把|让|被|趁|接着|随后|跟着|终于|然后)/;
    const tagged = clauses.filter((c) => TAG.test(c.text)).length;
    if (!LINK.test(s) && tagged >= 3) {
      issues.push({ code: 'A19', msg: `${clauses.length} 句全靠逗号并列，缺因果或目的连接（试加「为了/因为/于是」）` });
    }
  }

  return issues;
}

function checkAs(e) {
  const out = { L1: [], L2: [] };
  const as = e.as;
  if (!as) { push(out, 'L1', '', 'as 缺失'); return out; }

  const sg = Array.isArray(as.sg) ? as.sg : [];
  if (!sg.length) { push(out, 'L1', '', 'as.sg 为空'); return out; }

  // A1 拼接必须等于原词
  const joined = sg.map((s) => String(s.p || '')).join('');
  if (joined !== e.w) {
    push(out, 'L1', 'A1', `切分拼接「${joined}」≠ 原词「${e.w}」（漏字母或乱序）`);
  }

  // A2 段数 1–6：少能拆出就少拆（省力），拆少拆不出时可多拆到 6 段（用户 2026-11-26 定），
  //    但多拆必须配一条简洁明了的串联句；单段仅限 ≤5 字母短词，且不许是谐音（否则退化成整词纯谐音）
  //    2026-12-06 补例外：**≥9 字母的长词放宽到 7 段**——reservoir(9)/reprehensible(13) 在 6 段内
  //    只能造出 reserv/oir/ible 这类假段，宁可多一段（每段仍是真词/拼音/编码/象形）也不造词。
  const segMax = String(e.w).length >= 9 ? Math.max(LIMITS.segMax, 7) : LIMITS.segMax;
  if (sg.length < LIMITS.segMin || sg.length > segMax) {
    push(out, 'L1', 'A2', `段数 ${sg.length} 越界（应 ${LIMITS.segMin}–${segMax} 段）`);
  }
  if (sg.length === 1) {
    const only = sg[0];
    if (String(e.w).length > LIMITS.oneSegMaxLen) {
      push(out, 'L1', 'A2', `${e.w} 有 ${String(e.w).length} 字母，太长不能整词单段（须 ≥2 段）`);
    }
    if (String(only.m) === '谐音') {
      push(out, 'L1', 'A5', `${e.w} 整词单段谐音（退化成纯谐音）`);
    }
  }

  let xieCount = 0;
  let picCount = 0;       // 单字母象形段数
  const picMulti = [];    // 多字母象形段（L1 违规）

  sg.forEach((s, i) => {
    const p = String(s.p || '');
    const t = String(s.t || '');
    const m = String(s.m || '');

    // A4 字段齐全
    if (!p || !t || !m) {
      push(out, 'L1', 'A4', `sg[${i}] 字段不全（p/t/m）`);
      return;
    }

    // 标签合法性
    if (FORBIDDEN_TAGS.indexOf(m) > -1) {
      push(out, 'L1', '', `sg[${i}] 的 m「${m}」越界：词根词缀只能放方法二`);
    } else if (MTAGS.indexOf(m) === -1) {
      push(out, 'L1', '', `sg[${i}] 的 m「${m}」不是合法标签（${MTAGS.join('/')}）`);
    }

    // A9 意象字数
    if (cnLen(t) > LIMITS.tMaxCn) {
      push(out, 'L1', 'A9', `sg[${i}] 意象「${t}」${cnLen(t)} 字，超 ${LIMITS.tMaxCn} 字上限`);
    }
    // A10 不许括号 / 英文
    //   例外①：「构词」标签的说明本质是「X 的变形 / 几十」，必须点出源词，允许含英文；
    //   例外②：生活常识缩写（CT检查 / IC卡 / ID身份证）是学生本来就会的写法，
    //          用户 2026-11-26 明确定「都可以通过」——只放行 ABBR_EN 白名单，其它英文照拦。
    if (/[（(）)]/.test(t)) push(out, 'L1', 'A10', `sg[${i}] 意象「${t}」含括号`);
    if (m !== '构词') {
      const stripped = String(t).replace(/[A-Za-z]{2,}/g, (seg) => (ABBR_EN.test(seg.toUpperCase()) ? '' : seg));
      if (/[A-Za-z]{2,}/.test(stripped)) {
        push(out, 'L1', 'A10', `sg[${i}] 意象「${t}」含英文（只允许 IC/CT/ID 这类生活常识缩写）`);
      }
    }

    if (m === '编码' && Object.prototype.hasOwnProperty.call(XIEYIN_CODES, p)) xieCount++;
    // A21 象形只许单字母：字母形状是"一个字母像什么"，
    //     两个以上字母拼出来的形状要靠想象补全，比谐音还不准（用户 2026-11-03 定）
    if (m === '象形') {
      if (p.length === 1) picCount++;
      else picMulti.push(p);
    }
    // A22 拼音首字母：每个字母 = 一个部件的拼音首字母，字母数必须与部件数相等
    //     例 bl=玻璃(bo li) / br=病人(bing ren) / ter=天鹅肉(tian e rou)
    //     部件可以是汉字，也可以是**大写英文字母**（充当"字母本身"这个字）：
    //        ve = 维E（维生素 E，v→维 wéi，E 就是字母 E）
    //     v 特例（用户 2026-11-03 定）：汉语拼音没有 v 声母，所以 v 允许三种解释——
    //       ① 当 w 用（ve = 我饿 wǒ è）
    //       ② 当罗马数字 5 用，即汉字「五」（ve = 五鹅）
    //       ③ 当汉字「维」用（ve = 维E，维E = 维生素E 的日常说法）
    if (m === '拼音首字母') {
      // A23 长度上限 3 字母（用户 2026-11-03 定）
      //   一个字母换一个汉字，4 个字母就要同时想起 4 个汉字，超过工作记忆的负担；
      //   超长的宁可改切分，也不要点着手指头数。
      if (p.length > 3) {
        push(out, 'L1', 'A23', `sg[${i}]「${p}」有 ${p.length} 个字母，拼音首字母最多 3 个（再多记不住），请改切分或换用别的标签`);
      }
      // 意象切成部件：一个汉字 或 一个大写字母
      const tok = t.match(/[\u4e00-\u9fa5]|[A-Z]/g) || [];
      if (!/^[a-z]+$/.test(p)) {
        push(out, 'L1', 'A22', `sg[${i}] 拼音首字母段「${p}」只能是纯小写字母`);
      } else if (tok.join('') !== t) {
        push(out, 'L1', 'A22', `sg[${i}] 意象「${t}」只能是汉字或大写字母（如 维E），不许夹数字、标点、小写英文`);
      } else if (tok.length !== p.length) {
        push(out, 'L1', 'A22', `sg[${i}]「${p}」有 ${p.length} 个字母，意象「${t}」是 ${tok.length} 个部件，必须一一对应`);
      } else {
        // 逐字母核对首字母（表里没有的字跳过，不误报）
        for (let j = 0; j < p.length; j++) {
          const lt = p[j];
          const ch = tok[j];
          if (/[A-Z]/.test(ch)) {
            // 大写字母部件：只认它自己本身（E → e）
            if (ch.toLowerCase() !== lt) {
              push(out, 'L1', 'A22', `sg[${i}] 第 ${j + 1} 位「${lt}」对不上字母「${ch}」`);
            }
            continue;
          }
          const set = PY_INIT && PY_INIT[ch];
          if (!set) continue;
          let ok = set.indexOf(lt) > -1;
          if (!ok && lt === 'v') ok = set.indexOf('w') > -1 || ch === '五' || ch === '维';
          if (!ok) {
            const tip = lt === 'v' ? '；v 只当 w /「五」/「维」用' : '';
            push(out, 'L1', 'A22', `sg[${i}] 第 ${j + 1} 位「${lt}」对不上「${ch}」（首字母 ${set.join('/')}）${tip}`);
          }
        }
      }
      // 统一判据（用户 2026-11-25 定）：「拼音首字母」是否合法只看一件事——
      //   意象字的真实首字母是否逐字等于段字母（上面 315-333 行已核对，对不上直接 L1）。
      //   与段长无关：单字母多字母一视同仁，对得上就合法，不再逐字开白名单。
      // 因此「一个字母多条路」由判据自动分流，不是特例清单：
      //   读音对得上 → 拼音首字母：g=哥 / s=蛇 / w=乌 / r=热 / e=鹅 …
      //   读音对不上但形状像 → 象形：l=吸管（吸 x≠l，只能当象形）
      //   都不行 → 编码：l=靴子（靴 xuē≠l，l 形也不像靴，属硬记码；用户 2026-11-25 定性为编码）。
      //     存量 298 段旧标「象形」，本次只做规则定性、不动存量（改动面大，待用户决定是否批量改标）。
      // 旧写法曾对单字母一律给 L2「优先象形」，逐字开白名单 g/s/w，漏了 r/e —— 已废弃。
    }
    // A24 组合字母固定意象 —— 2026-11-25 已放开（用户定：字母的象形可以有多个，不用限制）
    //    历史固定值 ch=窗户 / th=桃花 / h=椅子 现仅为「默认推荐」，换用别的意象不再报 L2。
    //    用户原话：「单字母象形可以有多个，s 可以像蛇也可以像海马，c 可以像月牙也可以像张开的嘴，
    //    所有意象都是为了连成好记的句子」。故同一字母/组合允许多意象，按画面择优，不锁死。
    //    仍受硬门禁约束：象形只许单字母(A21)、意象须真实(A22/A10)、sn 完整因果链(A19)。
    //    注：ch 是「窗+户」两字组合不是 c+h 两段；catch 的「咔哧」ch 是拟声不走拼音。
    //    （FIXED_IMG 常量已停用，保留此注释说明历史取值。）

    // A26 拼音整音节的固定意象（用户 2026-11-04 定）
    //    ci 读 cì 就是「刺」，cu 读 cù 就是「醋」——整音节，不走首字母那套。
    //    库里原有 17 条 ci/cu 曾分散成 6 种写法（吃/瓷/瓷器/一根尖刺/粗糙的手/一瓶醋），
    //    已由 archive/fix-ciCu.js 统一，之后新词照此写。
    // A26 已停用（2026-11-28 用户定：「拼音都不锁死」）：ci/cu 标拼音不再强制 刺/醋，
    //   拼音真假由 A37 把关；标「编码」时仍按 A41 对齐 CODES（ci=刺/cu=醋）。

    // A27 con = 骗局（用户 2026-11-04 定）
    //    con 在词频表里本就收有「a. 欺诈的」，读 /kɒn/，是个真词，可标熟词。
    //    此前库里 9 条把它当拼音用（扛 káng / 看 kàn / 从 cóng / 一根大葱 cōng），
    //    读音都对不上，已由 archive/fix-con.js 统一为「骗局」，之后新词照此写。
    //    不区分标签：不论标熟词、编码还是拼音，只要片段是 con，意象就必须是骗局。
    if (p === 'con' && m !== '拼音' && t !== '骗局') {
      push(out, 'L2', 'A27', `sg[${i}]「con」固定读作「骗局」（词义 a. 欺诈的），不要写成「${t}」`);
    }

    // A28 已停用（2026-12-05 用户定：「拼音放开后，de/di 都是拼音首字母可以删掉」）
    //    旧版锁 de=德国 / di=弟。拼音政策放开后，de=德国(d) 写(d)弟(di) 等按拼音/首字母自由写，
    //    不再锁固定意象。历史存量（de 17 处、di 7 处已统一为德国/弟）不受影响。

    // A29 已停用（2026-12-05 用户定：同 A28，拼音放开后 ex/en/em 按拼音/首字母自由写）
    //    旧版锁 ex=儿媳 / en=摁或恩人 / em=恶魔。拼音政策放开后不再锁固定意象。

    // A31 罗马数字固定编码（用户 2026-11-11 定）
    //   iv=四(4), v=五(5), vi=六(6)：罗马数字作为固定编码意象
    //   只对「编码」标签生效：v 还有象形「夹子」（DECK_LETTER）的合法用法，不在此拦
    const FIXED_ROMAN = { iv: ['四'], v: ['五'], vi: ['六'] };
    if (m === '编码' && FIXED_ROMAN[p] && !FIXED_ROMAN[p].some((x) => t === x || t.indexOf(x) > -1)) {
      push(out, 'L2', 'A31', `sg[${i}]「${p}」固定读作罗马数字「${FIXED_ROMAN[p][0]}」，不要写成「${t}」`);
    }

    // A33 g 段：形状归象形、读音归编码（用户 2026-11-26 定）
    //   g 与 j 的手写体都带钩 → 「钩子」是形状，标「象形」；
    //   「鸽子」来自 /dʒiː/ → ge → 鸽，是读音联想，标「编码」。
    //   此前 161 处 g=鸽子 全标「象形」，把读音当成了形状，属归类错误，已批量修正。
    //   判定双向：写鸽子却标象形 → 提示改编码；写钩子却标编码 → 提示改象形。
    if (p === 'g') {
      if (t === '鸽子' && m !== '编码') {
        push(out, 'L2', 'A33', `sg[${i}]「g」写「鸽子」是读音编码（ge→鸽），应标「编码」；g 的形状象形是「钩子」`);
      }
      if (/钩子|弯钩/.test(t) && m === '编码') {
        push(out, 'L2', 'A33', `sg[${i}]「${t}」是 g 的书写形状，应标「象形」而非「编码」`);
      }
    }

    // A34 编码必须有出处（用户 2026-11-26 定：「不能随便加编码，编码必须在编码库里有才能用」）
    //   标「编码」的段，p 必须能在五张表里查到——课件字母表 DECK_LETTER、
    //   课件组合表 DECK_COMBO、编码表 CODES、生活常识缩写表 LIFE_ABBR、拼音表 PY_IMG / PY_INIT_IMG。
    //   查不到就是自造硬编码：wi=喂（拼音只有 wei，i 不作首字母）、pe=陪（pei 不是 pe）、
    //   lo=漏 / pro=破 / as=啊是（拿拼读音节冒充编码），一律不许。
    //   历史存量不再豁免（用户 2026-11-26 定：「凡是编码库没有的编码都不可用」）：
    //   tools/code-baseline.json 只当待改清单用，不再让 A34 放行；清单里每改一条销一条。
    if (m === '编码') {
      const src = DECK_LETTER[p] || DECK_COMBO[p] || CODES[p] || LIFE_ABBR[p]
        || (PY_TABLES && (PY_TABLES.PY_IMG[p] || PY_TABLES.PY_INIT_IMG[p]));
      // 数字象形码不走编码库查表（用户 2026-11-26 定：110=llo、10=lo、200=zoo、50=so、600=boo 可用）
      //   豁免只给「意象就是那个数字」的段（2026-12-06 用户指出 lo=漏 既非拼音也非熟词）：
      //   lo 能读成 10，但写「漏」既不查表也不是数字，两头都放行 = 漏洞。
      //   所以数字象形身份只在 t 是阿拉伯数字时生效，其余仍要求库里有出处。
      if (!src && !(digitShapeNum(p) && /^\d+$/.test(String(t)))) {
        push(out, 'L1', 'A34', `sg[${i}]「${p}」标「编码」，但编码库里查不到这一条（课件字母/组合、编码表、拼音表都没有）——不许自造编码，请改用有出处的段或换切分`);
      }
    }

    // A41 编码值要与库一致（用户 2026-11-26 定：「fi 飞镖、肥 不可用」）
    //   A34 只查「这个码在不在库」，不查「写的意象对不对」——fi 进了库（=鱼）之后，
    //   写成「肥」「飞镖」照样放行，这就是漏洞。
    //   判据：库里该码定的是 X，意象就必须是 X（允许加量词/修饰：一只鹅、第二位鹅）。
    //   只查「编码」标签（拼音/首字母/象形各有自己的校验）。
    if (m === '编码') {
      // 取值顺序：课件组合里的 ic='IC卡' 优先于 LIFE_ABBR 的核心词，
      //   所以 ic 仍按旧白名单走（写「卡片」放行），ct/id 等走 LIFE_ABBR。
      const libVal = CODES[p] ?? DECK_COMBO[p] ?? DECK_LETTER[p] ?? LIFE_ABBR[p]
        ?? (PY_TABLES && (PY_TABLES.PY_IMG[p] ?? PY_TABLES.PY_INIT_IMG[p]));
      // 定案变体：ic 库里是「IC卡」，但意象里不许出现英文（A10），故允许写「卡片」；
      //          en 库里是「摁」，A29 明确定案允许「摁 / 恩人」两读。
      const COD_VAR = { ic: ['卡片'], en: ['摁', '恩人'] };
      const isVariant = (COD_VAR[p] || []).some((x) => String(t) === x || String(t).indexOf(x) > -1);
      // A40 数字象形豁免（2026-11-27 补）：数字码（l=1 z=2 s=5 b=6 o=0）按形状读阿拉伯数字，
      //   与库里这个码的固有意象无关（ll 库里是「姥姥」，但作数字码就是 11；loo=100 同理）。
      //   这类段交给下面的 A40 核对数字是否读对，不按 A41 对齐「姥姥」。
      const isDigitCode = !!digitShapeNum(p) && /^\d+$/.test(String(t));
      if (libVal && !isVariant && !isDigitCode && String(t) !== String(libVal) && String(t).indexOf(String(libVal)) === -1) {
        push(out, 'L2', 'A41', `sg[${i}]「${p}」标「编码」，库里定的是「${libVal}」，这里写成「${t}」——同一个码不能用两个意象，对齐成「${libVal}」或改标签`);
      }
    }

    // A40 数字象形码（用户 2026-11-26 定：「加一条数字象形可用：110=llo, 10=lo, 200=zoo, 50=so, 600=boo」）
    //   字母形状像数字，就能把一串数字写进段里：1 像 l、2 像 z、5 像 s、6 像 b、0 像 o。
    //   所以 lo=10、so=50、llo=110、zoo=200、boo=600，可自由组合（loo=100、soo=500…）。
    //   这一条解决了「纯数字意象没法用字母表达」的缺口，也让 so=50 这类段从"自造音近码"变成"合法码"。
    //   校验：意象写的是阿拉伯数字时，必须与该段映射出的数字一致（llo 只能当 110，不能当 200）。
    if (m === '编码') {
      const num = digitShapeNum(p);
      if (num && /^\d+$/.test(String(t)) && String(t) !== num) {
        push(out, 'L2', 'A40', `sg[${i}]「${p}」按数字象形读作 ${num}（l=1 z=2 s=5 b=6 o=0），不能写成「${t}」`);
      }
    }

    // A35「拟声」标签已停用（用户 2026-11-26 定：拟声词不好记，只会增加记忆负担）
    //   第一版是「拟声必须有词典出处」，用户进一步定调：问题不在出处，在这条路本身不划算——
    //   拟声段等于让人额外背一层「这个声音该这么拼」，而拼音/拼音首字母/编码都能把读音交代清楚、
    //   零新增负担。所以不再区分是否真有出处（moo 也不用了），一律不许标「拟声」。
    //   替代路径：ha=哈（拼音 hā）、sh=是/上（拼音首字母）、oo=两个甜甜圈（象形）……
    if (m === '拟声') {
      push(out, 'L1', 'A35', `sg[${i}]「${p}」标「拟声」——拟声标签已停用（多背一层声音拼写，白加记忆负担），请改用拼音/拼音首字母/编码/象形，或换切分`);
    }

    // A36 疑问词/副词不许当名词受量词修饰（用户 2026-11-26 指 everywhere 的「每一个哪里」定）
    //   where 是疑问副词「哪里」，不能量词化成「一个哪里」。凡片段意象是
    //   哪里/哪儿/什么/怎么/怎样/如何/为什么/谁/何时 这类疑问词，前面紧贴量词就是生造搭配。
    const QWORD = /^(哪里|哪儿|什么|怎么|怎样|如何|为什么|谁|何时|多少)$/;
    if (QWORD.test(String(t))) {
      const qRe = new RegExp('[个条只张件位名种类样群批套串把座间所辆匹头棵朵块支片]' + String(t));
      if (qRe.test(String(as.sn || ''))) {
        push(out, 'L2', 'A36', `sg[${i}]「${t}」是疑问词/副词，不能当名词用量词修饰（「一个${t}」这种搭配想不出画面）——把片段放回疑问用法里`);
      }
    }

    // A37 拼音段读音必须对得上（用户 2026-11-26 指 ha=哈 合法 / mu=牛 非法 定）
    //   用户原话：「跟 mu 不一样，因为单词是 mu，而用牛的拼音是 niu，字母变了。」
    //   判据的内核不是「像不像这个音」，而是「这个字母串真的拼得出这个汉字吗」：
    //     ha=哈  → hā 就是 ha，字母一致 → 合法
    //     mu=牛  → 牛是 niu，字母变了 → 非法（mu 读出来是「木」的音）
    //     tor=托盘 → 托是 tuo，字母串 tor 拼不出任何字 → 非法
    //   所以：p 必须等于 t 里某个字的某个读音，或者等于整串连写的某个组合（饿了 → e+le = ele）。
    //   这条与 A34（编码要有出处）互补：A34 管「编码」，A37 管「拼音」——
    //   两个标签都不能当免检通道，一个查表里有没有，一个查读音对不对。
    // A37 已停用（2026-12-04 用户定：「拼音不设限」）：拼音段不再核对字母串拼不拼得出这个字，
    //   fed=分店 / ccu=吃醋 这类按画面择优写；标「编码」时仍按 A41 对齐库值（ci=刺/cu=醋）。
    // if (m === '拼音') {
    //   const pys = tPinyins(t);
    //   if (pys && !pys.has(p)) { ... push A37 ... }
    // }

    // A47 拼音段的单汉字必须写全拼（用户 2026-12-06 定）
    //   用户原话：「热为单汉字，单汉字需要拼音全拼，组合词才用拼音首字母」。
    //   判据只拦「单字母冒充拼音」：段只有一个字母、值又是单汉字时，
    //   这个字母必须真是该字的读音（只有啊/哦/鹅这类单字母音节合法），
    //   否则就是拿首字母当全拼——改标「拼音首字母」，或把段写全（r=热 → re=热）。
    //   多字母段不在本规则范围（re=瑞 这类音近标法另议，改动面 400+ 词）。
    if (m === '拼音' && p.length === 1) {
      const tStr = String(t);
      if (tStr.length === 1) {
        const pys = HANZI_PY && HANZI_PY[tStr] ? HANZI_PY[tStr].split('/') : null;
        if (pys && pys.indexOf(p) === -1) {
          push(out, 'L1', 'A47', `sg[${i}]「${p}=${tStr}」：单汉字拼音要写全拼（如 re=热），${p} 只是首字母——改标「拼音首字母」或改用全拼`);
        }
      }
    }

    // A25 课件字母编码 —— 2026-11-25 已放开（同 A24：字母象形可多个，不锁死单值）
    //    历史课件固定值 b=笔 / r=小麦 / c=月牙 / d=笛子 / t=伞 / al=阿里，现仅为默认推荐。
    //    同一字母允许多个意象（c=月牙或张开的嘴、s=蛇或海马皆合法），换意象不再报 L2。
    //    仍受硬门禁：拼音首字母须真实首字母逐字对应(A22)、象形只单字母(A21)、意象真实、sn 因果链。
    //    （DECK_SWITCHED_LETTER / DECK_SWITCHED_COMBO 常量已停用，仅为历史留档。）
    if (m === '构词' && !isNumeral(e.w)) {
      push(out, 'L1', 'A2', `sg[${i}] 用了「构词」标签，但 ${e.w} 不是数词（构词只许用于数词）`);
    }
    // A3「熟词」标签真伪 —— 这是"方法一偷偷混入词根词缀"的唯一自动防线
    //
    // 判据（实测准确率最高的一组）：
    //   ① 片段在词缀表/词根表里，但**不是英文词**  → L1 违规（它就是词根词缀伪装的）
    //   ② 片段不在词缀表也不在词根表，也不是英文词 → L2 提示（可能是生僻真词，也可能生造）
    //   ③ 片段就是英文词（不管是不是词根，如 in/on/form/pen）→ 放行
    //
    // 第 ③ 条是关键：in/on/it/or/an/a/form/pen/view 这些**既是词又是词根**，
    // 一刀切成"词根"会误伤 60+ 处。而 pre/pro/trans/vis/dict/cur 不是任何英文单词，
    // 标成「熟词」必然是拿词根义充数。
    if (m === '熟词') {
      const inDict = isRealWord(p);
      if (!inDict) {
        const rb = rootKind(p);
        if (rb) {
          push(out, 'L1', 'A3', `sg[${i}]「${p}」是${rb}，不是英文单词——标「熟词」属于把方法二的内容混进方法一`);
        } else {
          push(out, 'L2', 'A3', `sg[${i}]「${p}」不在常用词表里，确认它真是英文单词（否则改拼音/编码/象形）`);
        }
      }
    }
  });

  // A5 禁整词纯音近（2026-12-06 改口径：谐音标签已废，改数「音近编码」段）
  if (xieCount === sg.length && sg.length > 0) {
    push(out, 'L2', 'A5', `整词纯音近（${sg.map((s) => s.p).join('+')}）：音近码是最后兜底，必须换熟词/拼音/编码/象形`);
  }
  // A6 ≥3 段时音近不过半
  if (sg.length >= 3 && xieCount > Math.ceil(sg.length / 2)) {
    push(out, 'L2', 'A6', `音近编码段 ${xieCount}/${sg.length} 过半`);
  }
  // A21 象形只许单字母（L1 硬约束）
  if (picMulti.length) {
    push(out, 'L1', 'A21', `象形段「${picMulti.join('+')}」是多字母：象形只能用单个字母（i 像蜡烛、y 像弹弓），多字母组合太抽象`);
  }
  // 象形段数上限已取消（2026-12-04 用户定：「单字母象形可以多个，不限制」）：
  //   stuff 的 u+f+f 这类多段单字母象形合法，按画面择优。
  // if (picCount > 2) { ... push L2 ... }
  // A42 同词内不同单字母段不得用相同意象（2026-11-26 用户定：「我在这里用了 j=钩子，
  //   g 就不能用钩子了，g 只能用别的，否则会混淆。j 不像 g 那样有那么多选择」）。
  //   权威字母表 DECK_LETTER 里 j 和 g 都是「钩子」——两个形状完全不同的字母共用一个画面，
  //   学生分不清哪个字母对应哪个意象。稀缺意象（j 只有钩子）留给没得选的字母，
  //   有得选的（g 有鸽子/哥等）必须换。只查单字母段之间：worried 的 wo=我 + i=我 不误伤。
  const singleByT = {};
  sg.forEach((s) => {
    if (s.t && String(s.p).length === 1) (singleByT[s.t] = singleByT[s.t] || []).push(String(s.p));
  });
  for (const [t, letters] of Object.entries(singleByT)) {
    const uniq = [...new Set(letters)];
    if (uniq.length > 1) {
      push(out, 'L1', 'A42', `同词内不同字母段都用意象「${t}」（${uniq.join('+')}）：意象撞车分不清字母，稀缺意象（如 j=钩子）留给没得选的字母，其余换别的`);
    }
  }
  // A43 钩子是 j 专用意象（2026-11-26 用户定：「不只是同一个词不能 g 钩子 j 钩子，
  //   而是所有的词 g 都不用钩子表示，只有 j 是钩子」）。
  //   权威字母表 DECK_LETTER 里 g 和 j 都写「钩子」（g 手写体带钩），但 j 只有这一个意象，
  //   g 有鸽子（编码）/哥（拼音首字母）一堆选择——所以全库取消 g=钩子，只有 j 能写钩子。
  sg.forEach((s) => {
    if (s.p !== 'j' && /钩/.test(String(s.t || ''))) {
      push(out, 'L1', 'A43', `段「${s.p}=${s.t}」用了钩子：钩子是 j 专用意象（j 只有这一个选择），g 等改用鸽子(编码)/哥(拼音首字母)`);
    }
  });
  // A44 意象归属全局唯一（2026-11-26 用户定：「n 既然是门，m 就不能是门了。两个字母不能有两个相同的意象」；
  //   又定：「单字母象形还是可以多选的，但不能和其它字母用相同的」）。
  //   每个画面只归一个字母，但一个字母可以挂多个画面（f=斧头+拐杖、s=海马+蛇、y=晒衣杆+弹弓）。
  //   归属表 PIC_OWNER：权威表 + 用户点名（拐杖=f、小旗=p）+ 全库单字母独占画面。
  //   只查单字母「象形」段；读音段（a=啊 / e=厄 / y=伊）不是画面，撞了不算。
  sg.forEach((s) => {
    if (s.m !== '象形' || String(s.p).length !== 1) return;
    const t = String(s.t || '').replace(/^第[一二三]|^一/, '').replace(/^(只|把|根|道|面|支|棵|扇|片|个|轮|盏|张|滴|条|座|块|束|株|卷|边|口)/, '').trim();
    const owner = PIC_OWNER[t];
    if (owner && owner !== s.p) {
      push(out, 'L1', 'A44', `段「${s.p}=${s.t}」借用了画面「${t}」，它归 ${owner} 专用：一个字母可挂多个画面，但同一画面不能两个字母共用`);
    }
  });
  // A45 已停用（2026-12-06 用户定：「音近写法单开一批处理」）。
  //   旧版只拦三字母谐音（pro=泼汗 / ous=欧斯），但 4/5/6 字母谐音本来就能标（eulogy 的 lo=洛、
  //   mercantile 的 til=提尔），只拦 3 字母是历史遗留的不对称，反而逼着把音近段硬标成「拼音」。
  //   现行口径：谐音**不限段长**，只要是「读音相近」就如实标谐音，不再冒充拼音。
  //   质量控制仍由 A5（整词纯谐音 L2）、A6（≥3 段谐音过半 L2）把关——谐音依旧是兜底手段，
  //   能用熟词/拼音/拼音首字母/编码/象形的地方不许偷懒标谐音。
  //   拼音段与拼音首字母段的合法性另由 A47 / A22 逐字核对，与本条无关。

  // A48 谐音标签已废弃（用户 2026-12-06 定：「把所有谐音都禁掉，以后能用的谐音都放入编码库，
  //   编码库有的才能用。放入编码库的要经过审核才能放」）。
  //   音近联想不再作为独立标签存在：确需音近码，必须先登记进 XIEYIN_CODES（经用户审核），
  //   使用时标「编码」——这样走的仍是 A34 出处校验 + A41 值对齐，与普通编码同权同检。
  sg.forEach((s) => {
    if (s.m === '谐音') {
      push(out, 'L1', 'A48', `段「${s.p}=${s.t}」标了「谐音」：谐音已全部禁用。音近段须先审核登记进编码库（XIEYIN_CODES）再标「编码」，否则换切分`);
    }
  });
  // A49 音译冒充拼音（用户 2026-12-06 定，用户原话：「accordion：阿克(ac)和科尔(cor)（有非法谐音）」）
  //   阿克/科尔/奥克/瑞绰/普罗/普瑞/迪斯 这类两三个字的组合，不是中文词，是外国人名的音译音节。
  //   它读起来与段字母只是「大概像」，本质和 A48 禁掉的谐音一模一样，只是标签换成了「拼音」。
  //   判据：m=拼音 且 段值汉字 ≥2 且 每个汉字都在 YINYI_CHARS（音译专用字表）里 → L1。
  //   出路：换成真中文词/字（乳/册/擦）、改标拼音首字母、或整条换切分。
  sg.forEach((s) => {
    if (s.m !== '拼音') return;
    const hz = String(s.t || '').replace(/[^\u4e00-\u9fa5]/g, '');
    if (hz.length < 2) return;
    if (![...hz].every((c) => YINYI_CHARS.has(c))) return;
    push(out, 'L1', 'A49', `段「${s.p}=${s.t}」是音译音节（${hz} 每个字都是音译专用字），不是真中文词——等于谐音换了标签，已禁；改用真中文词/拼音首字母/换切分`);
  });

  // A8 外国人名
  sg.forEach((s) => {
    if (/缩写|变体|联想成|勉强|凑成|豪斯|布鲁|克莱姆/.test(String(s.t || '') + String(s.m || ''))) {
      push(out, 'L2', 'A8', `硬凑/人名信号：「${s.p}=${s.t}」`);
    }
  });

  // A12 / A13 分镜（分镜是展示性文字，超限只提示，不阻塞合批）
  const im = as.im;
  if (!Array.isArray(im) || !im.length) {
    push(out, 'L1', 'A12', 'as.im 缺失');
  } else {
    if (im.length < LIMITS.imMin || im.length > LIMITS.imMax) {
      push(out, 'L2', 'A12', `分镜 ${im.length} 条，建议 ${LIMITS.imMin}–${LIMITS.imMax} 条`);
    }
    im.forEach((x, i) => {
      if (String(x || '').length > LIMITS.imItemMax) {
        push(out, 'L2', 'A13', `分镜[${i}] ${String(x).length} 字，建议 ≤${LIMITS.imItemMax}`);
      }
    });
  }

  // A15 串联句必须含释义原词
  const sn = String(as.sn || '');
  if (!sn) {
    push(out, 'L1', '', 'as.sn 为空');
  } else {
    const cnx = String(e.cn || '').replace(/\b(interj|adv|adj|prep|conj|pron|num|art|int|aux|abbr|pl|n|v|vt|vi|a|ad)\.\s*/gi, '');
    const senses = cnx.split(/[；;、/]/).map((s) => s.trim()).filter(Boolean);
    const hit = senses.some((s) => {
      // ① 原样命中
      if (sn.indexOf(s) > -1) return true;
      // ② 去掉尾部「的」再比（迟到 ⊂ 迟的、晚的）
      const stem = s.replace(/的$/, '');
      if (stem && sn.indexOf(stem) > -1) return true;
      // ③ 释义里常带占位符（沉溺于…的、无法摆脱(某种嗜好)的），这些符号不可能出现在
      //    串联句里，去掉省略号和括号内容后再比；这一步才要求至少两个字，防止单字乱中
      const bare = s.replace(/[…]+|\.{3,}|[（(][^）)]*[）)]/g, '').replace(/的$/, '').trim();
      if (bare.length >= 2 && sn.indexOf(bare) > -1) return true;
      // ④ 省略号当通配：「在…之后」应能匹配「在吃完之后」（仅含省略号的释义才走这一步）
      if (/[…]+|\.{3,}/.test(s)) {
        const parts = s.replace(/的$/, '').split(/[…]+|\.{3,}/)
          .map((x) => x.replace(/[（(][^）)]*[）)]/g, '')).filter(Boolean);
        if (parts.join('').length >= 2) {
          const re = new RegExp(parts.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\S]{0,12}'));
          if (re.test(sn)) return true;
        }
      }
      return false;
    });
    if (!hit) push(out, 'L1', 'A15', `串联句未出现释义「${e.cn}」中的任一义项`);
    if (sn.length > LIMITS.snMax) push(out, 'L1', 'A17', `串联句 ${sn.length} 字，超 ${LIMITS.snMax} 字`);
    // A38 禁比喻句（用户 2026-11-26 定：「把像什么类似的内容去掉，像、如同、和…一样很容易想偏」）
    //   串联句的作用是把片段焊成一个能看见的动作，比喻只是加一层"像什么"的转述，
    //   读者容易照着喻体想，反而抓不住字面画面。所以一律直说：
    //     ✗ 脚蹬子像笔一样画圈   → ✓ 他拿脚一蹬，轮子转着把车带走
    //     ✗ 鹅如同撑伞朝东走     → ✓ 鹅撑伞朝东走
    //   名词「雕像/画像/神像」不是比喻，先摘掉再判；片段括号标注先去掉，
    //   否则「神(ion)像」这种写法会让名词和比喻词判不出来。
    const snNoTag = sn.replace(/[（(][^）)]*[）)]/g, '');
    const snNoNoun = snNoTag.replace(/雕像|石像|铜像|画像|肖像|神像|塑像|佛像|人像|像片|图像|偶像|映像|影像|想像|想象|相似/g, '□');
    const SIMILE = [
      ['像', /像/],
      ['如同', /如同/],
      ['似的', /似的/],
      ['一样', /一样/],
      ['仿佛', /仿佛/],
      ['宛如', /宛如/],
      ['犹如', /犹如/],
    ];
    const sim = SIMILE.filter(([, re]) => re.test(snNoNoun)).map(([k]) => k);
    if (sim.length) {
      push(out, 'L2', 'A38', `串联句用了比喻「${sim.join('、')}」——去掉"像什么"，直接写主语做了什么动作（主谓宾一句到底）`);
    }
    // A39 串联句过长（用户 2026-11-26 定：尽量简洁，主谓宾完成，没必要就不用修辞）
    //   参考用户改写句：多在 8–18 字，一个主语、一个动作、一个宾语。
    //   **2026-12-06 用户改口径：只数「净中文」——去掉 (re) 这类括号标注和标点后，
    //   汉字数 >30 才报。** 旧口径按含标注全字符 ≤41 计数，5–6 段长词光标注就占 30+
    //   字符，中文只剩 6–14 字，写不出完整主谓宾（reimburse 等），属误伤。
    //   写作标准另写进文档：目标 8–25 字，超过 30 字就要想"哪半句能删"。
    const snNetCn = netCnLen(sn);
    if (snNetCn > LIMITS.snNetWarn) {
      push(out, 'L2', 'A39', `串联句净中文 ${snNetCn} 字，偏长——压到"主语+动作+宾语"一句话，删掉陪衬半句`);
    }
    // A46 串联句必须符合中文句子结构（2026-12-05 用户定：「中文句子结构以
    //   "主语—谓语—宾语"为核心骨架，由定语、状语、补语等附加成分扩展」）。
    //   机器判定近似：句子里必须有谓语——要么命中常用动词表，要么带结构助词
    //   （了/着/过/在/把/被/让/给/向/到/从/是/有/要/能/会…）。
    //   纯名词堆叠（「苹果、鹅、剪刀摆一桌」）没有谓语，不算完整句式，报 L2。
    //   判的是"有没有谓语"，不管主宾语齐全与否——那部分由 A19（因果链）和
    //   人工复审把关，避免误伤「鹅(e)给(give)」这类省略主语的合法短句。
    if (!hasPredicate(sn)) {
      push(out, 'L2', 'A46', `串联句没有谓语动词（「${sn}」）：中文句子以"主语—谓语—宾语"为核心骨架，片段意象要焊成"谁做了什么"，不能只堆名词`);
    }
    // A19 逻辑链：一条 sn 只能是一条因果链（用户 2026-11-19 强化）
    for (const it of auditSnLogic(sn, sg)) push(out, 'L2', it.code, it.msg);
    // A16 必须用上至少一个片段意象
    const used = sg.filter((s) => {
      const core = String(s.t || '').replace(/[（(].*$/, '').trim();
      if (!core) return false;
      return Array.from(core).some((ch) => /[\u4e00-\u9fa5]/.test(ch) && sn.indexOf(ch) > -1);
    }).length;
    if (used === 0) push(out, 'L2', 'A16', '串联句看不出用了任何片段的意象');

    // A30 片段出场顺序必须与切分一致（用户 2026-11-05 定，L1 硬约束）
    //   同字母重复段（s+s）：按出现次序定位后仍判不出时给 L2（用户 2026-12-07 定「判不了就报 L2」）
    const ord = segmentOrder(sn, sg);
    if (!ord.ok && !ORDER_BASELINE.has(e.w)) {
      const seq = sg.map((s, i) => s.p + '@' + ord.hits[i].pos).join(' → ');
      push(out, 'L1', 'A30', `串联句片段出场顺序与切分不符（${seq}）：按场景回忆会拼错字母顺序，让第 1 段先出场`);
    } else if (ord.weak && !ORDER_BASELINE.has(e.w)) {
      push(out, 'L2', 'A30', `片段的出场顺序判不了（${ord.reason}）：同一字母重复出现时，每段的意象都要在句里各写一次，别只写一遍`);
    }

    // A50 段值落地（用户 2026-12-06 定）：顺序对了还不够，每个片段的意象都得在句子里画出来
    const landMiss = segmentLanding(sn, sg);
    if (landMiss.length && !LANDING_BASELINE.has(e.w)) {
      push(out, 'L1', 'A50', `片段意象没在句子里出现（${landMiss.join('、')}）：段值要逐段落地，学生照着句子才能想起每个片段`);
    }
  }

  // k（与 A2 同口径：≥9 字母长词允许到 7 段）
  const kMax = String(e.w).length >= 9 ? Math.max(LIMITS.segMax, 7) : LIMITS.segMax;
  if (!(as.k >= LIMITS.segMin && as.k <= kMax)) push(out, 'L1', '', `as.k 越界：${as.k}（应 ${LIMITS.segMin}–${kMax}）`);

  // A32 已停用（用户 2026-11-26 定：「五段是在四段中择优，不完全禁掉五段」）
  //   旧版：5 段且存在 4 段方案 → L2 提示「5 段仅作兜底」。
  //   问题：「优」是画面顺不顺、好不好记，机器枚举不出这个判据；
  //   一律提示等于变相禁 5 段，反逼着把两段硬并成一段更拗口的切分。
  //   现行做法：段数上限 6（A2 管硬界，少能拆就少拆，拆不出时可多拆），
  //   段数一律由写的人择优——能顺出清楚画面就是对的段数，机器不判「优」。
  //   hasFourSegSolution / segUsable 保留为规划工具（tmp 里列候选切分用），不再进门禁。
  return out;
}

/* ---------------- 方法二 ---------------- */
function checkAf(e) {
  const out = { L1: [], L2: [] };
  const af = e.af;
  if (!af) { push(out, 'L1', '', 'af 缺失（双法不全）'); return out; }

  // 3.2 白名单
  Object.keys(af).forEach((k) => {
    if (AF_KEYS.indexOf(k) === -1) {
      push(out, 'L1', 'B2', `af 含脏键「${k}」（只许 ${AF_KEYS.join('/')}）`);
    }
  });

  // B1 必须有 rt
  if (!af.rt && !af.comp) push(out, 'L1', 'B1', 'af 缺 rt（详情页词根栏会空白）');

  // B2 段字段 / 空壳
  ['pre', 'rt', 'suf'].forEach((k) => {
    const v = af[k];
    if (!v) return;
    if (!v.a) push(out, 'L1', 'B2', `af.${k} 缺 a`);
    else if (!v.m) push(out, 'L1', 'B2', `af.${k}「${v.a}」缺释义 m`);
    if (v.m && String(v.m).length > LIMITS.afM) {
      push(out, 'L1', 'B6', `af.${k}.m ${String(v.m).length} 字，超 ${LIMITS.afM} 字`);
    }
  });

  const lw = String(e.w || '').toLowerCase();

  // B3 非 fam 条目 rt 不许等于整词
  if (!af.fam && af.rt && af.rt.a && String(af.rt.a).toLowerCase() === lw) {
    push(out, 'L1', 'B3', `rt 等于整词「${af.rt.a}」，等于没拆`);
  }

  // B4 A 形态拼接
  if (!af.fam && !af.comp && af.rt) {
    const parts = [af.pre, af.rt, af.suf].filter(Boolean).map((x) => String(x.a || '').replace(/[-\s]/g, ''));
    const joined = parts.join('');
    if (joined) {
      let i = 0;
      for (const ch of lw) if (i < joined.length && joined[i] === ch) i++;
      if (i !== joined.length) {
        push(out, 'L1', 'B4', `词素拼接「${joined}」与原词字母顺序对不上（硬拆）`);
      } else if (lw.length - joined.length > 1) {
        push(out, 'L1', 'B4', `词素拼接「${joined}」漏 ${lw.length - joined.length} 个字母`);
      }
    }
  }

  // B5 gl / an
  if (!af.gl) push(out, 'L1', 'B5', 'af.gl 为空');
  if (!af.an) push(out, 'L1', 'B5', 'af.an 为空');

  // 词族专项
  if (af.fam) {
    if (!af.rt || !af.rt.a) push(out, 'L1', 'B1', '词族锚定缺 rt');
    const fams = String(af.gl || '')
      .split('/')
      .map((s) => (s.trim().match(/^([a-z][a-z'-]{2,})/i) || [])[1])
      .filter(Boolean);
    // 1–2 字母的功能词（a / i / am / an / is）没有可用的词族形态：
    // 同族词本身全是 2 字母（am / is / are / my / me），会被上面的正则整批滤掉，
    // 硬套 B8/B9 等于逼人往词族表里塞不相干的词。这两个门槛对它们不适用。
    // tiny：3 字母以下、或带撇号的缩写（don't），词形关系没法按子串判断，B8/B9 不适用
    const tiny = lw.replace(/[^a-z]/g, '').length <= 3 || lw.indexOf("'") > -1;
    if (!tiny && fams.length < 2) {
      push(out, 'L1', 'B8', `词族只列了 ${fams.length} 个真词，至少 2 个`);
    }
    if (fams.length && !tiny && !fams.some((f) => f.toLowerCase().indexOf(lw.slice(0, Math.max(4, lw.length - 2))) > -1)) {
      push(out, 'L1', 'B9', `词族表「${fams.join('/')}」与原词「${lw}」无词形关系`);
    }
  }

  return out;
}

/* ---------------- 顶层字段 ---------------- */
function checkTop(e) {
  const out = { L1: [], L2: [] };
  ['w', 'pos', 'cn', 'tg', 'ex', 'exCn', 'pf', 'rz'].forEach((k) => {
    if (!e[k]) push(out, 'L1', 'C1', `缺字段 ${k}`);
  });
  if (e.pf && e.pf !== 'as' && e.pf !== 'af') push(out, 'L1', 'C2', `pf 非法：${e.pf}`);
  if (e.ex && e.w && String(e.ex).toLowerCase().indexOf(String(e.w).toLowerCase()) === -1) {
    push(out, 'L1', 'C3', '例句未出现该词');
  }
  if (e.rz && String(e.rz).length > LIMITS.rzMax) {
    push(out, 'L2', 'C4', `rz ${String(e.rz).length} 字，超 ${LIMITS.rzMax}（说明性文字，不阻塞）`);
  }
  // C4 rz 与 pf 不能矛盾
  if (e.pf && e.rz) {
    const rz = String(e.rz);
    if (e.pf === 'as' && /方法二更|词根更可靠|走 af/.test(rz)) {
      push(out, 'L2', 'C4', 'pf=as 但 rz 在夸方法二，自相矛盾');
    }
    if (e.pf === 'af' && /方法一更|读音更直观|走 as/.test(rz)) {
      push(out, 'L2', 'C4', 'pf=af 但 rz 在夸方法一，自相矛盾');
    }
  }
  return out;
}

/* ---------------- 合并 ---------------- */
function checkWord(e) {
  const parts = [checkTop(e), checkAs(e), checkAf(e)];
  return {
    L1: parts.reduce((a, p) => a.concat(p.L1), []),
    L2: parts.reduce((a, p) => a.concat(p.L2), []),
    ok: parts.every((p) => p.L1.length === 0)
  };
}

/* ---------------- 辅助 ---------------- */
// 英文词表：dict-base（3312 教学词）∪ engra words.csv（15244 词）
// 用于判定「熟词」标签是不是真的英文单词——堵住「把词根词缀标成熟词」伪装进方法一的漏洞
let _wordset = null;
function loadWordSet() {
  if (_wordset) return _wordset;
  const s = new Set();
  // 词表来源三级回退：包内自带 dict-base.js（独立安装时唯一可用）→ 原项目 miniprogram 词表 → engra/words.csv
  try {
    require('./dict-base.js').forEach((r) => s.add(String(r[0]).toLowerCase()));
  } catch (e) {
    try {
      require('../miniprogram/data/dict-base.js').forEach((r) => s.add(String(r[0]).toLowerCase()));
    } catch (e2) { /* 两处都没有就只靠 engra 词表与兜底表 */ }
  }
  try {
    const fs = require('fs');
    const p = require('path').join(__dirname, 'words.csv');
    if (fs.existsSync(p)) {
      fs.readFileSync(p, 'utf8').split('\n').forEach((l) => {
        const n = (l.split(',')[0] || '').trim().toLowerCase();
        if (/^[a-z][a-z'-]*$/.test(n)) s.add(n);
      });
    }
  } catch (e) { /* ignore */ }
  // 真词但两个词表都漏的（缩写/口语/不规则变形）
  ['doc', 'loo', 'eel', 'ate', 'ex', 'ad', 'an', 'a', 'i', 'ok', 'tv', 'pc',
    'is', 'asia', 'um', 'am',
    // 2026-12-06 补：不规则 be 动词在词表里缺项（bare 的 are=是 被 A3 误报）
    'are', 'was', 'were', 'been', 'be',
    // 2026-12-06 补：英式拼写 metre（kilometre 的 metre=米，A3 误报）
    'metre', 'metres', 'litre', 'bate', 'cede', 'cog', 'solute',
    // 2026-12-06 补：ox=牛 两个词表都漏（approximate 的 ox 被 A3 误报）
    'ox',
    // 2026-12-06 补：pug=哈巴狗、dating=约会 是常用真词，两个词表都漏（A3 误报）
    'pug', 'dating'].forEach((w) => s.add(w));
  _wordset = s;
  return s;
}

function isRealWord(p) {
  const w = String(p || '').toLowerCase().replace(/[-\s]/g, '');
  if (!/^[a-z]{1,}$/.test(w)) return false;
  return loadWordSet().has(w);
}

/* ---------- 4 段方案枚举（2026-11-26 新增；A32 停用后仅供规划脚本参考） ----------
 * 用途：写词前想知道「这个词有没有 4 段拆法」时用 tmp 脚本调它列候选，
 * 不是门禁——4 段与 5 段择优看画面顺不顺，机器判不了「优」。
 * 表来源：tools/py-tables.json（由 scan-splits.js 的 PY_IMG / PY_INIT_IMG 抽出）。 */
let PY_TABLES = null;
try { PY_TABLES = require('./py-tables.json'); } catch (err) { PY_TABLES = null; }
const _fourSegCache = new Map();

// 单段能否「站住」：命中任一权威表，或本身就是真实英文词
function segUsable(p) {
  if (!p) return false;
  if (CODES[p] || DECK_LETTER[p] || DECK_COMBO[p]) return true;
  if (PY_TABLES && (PY_TABLES.PY_IMG[p] || PY_TABLES.PY_INIT_IMG[p])) return true;
  return isRealWord(p);
}

// 枚举全部 3 个切点，任一组四段都站得住即返回 true
function hasFourSegSolution(word) {
  const w = String(word || '').toLowerCase();
  if (!/^[a-z]+$/.test(w) || w.length < 4) return false;
  if (_fourSegCache.has(w)) return _fourSegCache.get(w);
  let found = false;
  outer:
  for (let i = 1; i < w.length - 2; i++) {
    if (!segUsable(w.slice(0, i))) continue;
    for (let j = i + 1; j < w.length - 1; j++) {
      if (!segUsable(w.slice(i, j))) continue;
      for (let k = j + 1; k < w.length; k++) {
        if (segUsable(w.slice(j, k)) && segUsable(w.slice(k))) { found = true; break outer; }
      }
    }
  }
  _fourSegCache.set(w, found);
  return found;
}

// 词根库里的身份：返回 '前缀' / '后缀' / '词根' / ''（没有）
let _affixPre = null;
let _affixSuf = null;
let _rootSet = null;
function rootKind(p) {
  const w = String(p || '').toLowerCase().replace(/[-\s]/g, '');
  if (!w) return '';
  if (!_affixPre) {
    try {
      const db = require('./roots-db.json');
      _affixPre = new Set(Object.keys(db.affixes.pre || {}));
      _affixSuf = new Set(Object.keys(db.affixes.suf || {}));
      _rootSet = new Set(Object.keys(db.roots || {}));
    } catch (e) {
      _affixPre = new Set(); _affixSuf = new Set(); _rootSet = new Set();
    }
  }
  if (_affixPre.has(w)) return '前缀';
  if (_affixSuf.has(w)) return '后缀';
  if (_rootSet.has(w)) return '词根';
  return '';
}

const NUMERALS = new Set([
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
  'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
  'hundred', 'thousand', 'million', 'billion', 'zero', 'one', 'two', 'three', 'four', 'five', 'six',
  'seven', 'eight', 'nine', 'ten', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh',
  'eighth', 'ninth', 'tenth'
]);
function isNumeral(w) {
  return NUMERALS.has(String(w || '').toLowerCase());
}

module.exports = {
  MTAGS, FORBIDDEN_TAGS, CODES, XIEYIN_CODES, YINYI_CHARS, LIFE_ABBR, PRIORITY, LIMITS, AF_KEYS,
  DECK_LETTER, DECK_COMBO,
  checkAs, checkAf, checkTop, checkWord, isNumeral, isRealWord, cnLen,
  segmentOrder, ORDER_BASELINE, snClauses, auditSnLogic,
  segmentLanding, LANDING_VIRTUAL, LANDING_BASELINE,
  hasFourSegSolution, segUsable
};
