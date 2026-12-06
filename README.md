# 英语单词双法记忆 · Dual-Method English Word Memory

一个技能包（Agent Skill）：对每个英语单词**同时给出两版独立记忆方案**，并列展示、对比择优。

- **方法一 · 联想记忆法** — 把单词拆成熟悉碎片，用熟词 / 拼音 / 编码映射到中文画面，焊成一句越荒诞越通感越好记的串联句。
- **方法二 · 词根词缀记忆法** — 拆「前缀 + 词根 + 后缀」，由词素义推导词义。

两版各自闭环，**同一版内不混写**：联想版不掺词素推导，词素版不掺荒诞画面。某法不适用时标注「不适用」并说明原因。

> An agent skill that produces **two independent mnemonic plans** for each English word — an associative one (familiar words, pinyin, letter codes, homophones woven into a vivid sentence) and a morphological one (prefix + root + suffix) — shown side by side for comparison.

---

## 安装

克隆到 skills 目录即可（仓库根即 skill 包）：

```bash
git clone https://github.com/wzseanbiz-netizen/english-word-memory-skill.git \
  ~/.workbuddy/skills/english-word-memory
```

也可复制到任意支持 `SKILL.md` 的 Agent 技能目录（Claude Code、Cursor、Codex 等）。

无第三方依赖。`scripts/word_memory.py` 仅用 Python 3 标准库。

## 用法

触发即可，无需命令：

- 帮我记一下 `transportation` 这个单词
- 用两种方法给我记 `suppose`、`birthmark`、`bright`
- 给 `accommodation` 编个记忆法
- 批量：一行一个单词，或 `word | 释义 | 词性`

输出结构：

```text
【word】释义（词性）

▍方法一 · 联想记忆法
切分：…（2–3 段，按原字母顺序）
译码：…（每段标注 熟词 / 拼音 / 拼音首字母 / 编码 / 象形）
碎片意象：…（每段一个荒诞镜头）
串联成句：…（一句，词义融进画面）
复习：当天 / 隔天 / 每周

▍方法二 · 词根词缀记忆法
拆词素：前缀 + 词根 + 后缀
解义 / 组义 / 锚定
复习：当天 / 隔天 / 每周

▍择优建议：该词更适合哪版、为什么
```

### 机械辅助（可选）

脚本不编含义，只做机械匹配，创意仍由 Agent 完成：

```bash
python3 scripts/word_memory.py transportation            # 联想法：切分候选 + 译码建议
python3 scripts/word_memory.py transport --mode affix    # 词根词缀：自动匹配前后缀
```

实测输出（联想法）：

```text
步骤1 切分候选:
  · 片段 'tr'  →  训/练 [熟词]  (例: training)

步骤2 译码候选（三法混用、按记忆友好度排序；编码非默认）:
  （已隐藏 2 条谐音候选：谐音自 2026-12-06 全禁，A48）
  [熟词] tr(xun lian) → 训/练
```

## 目录

| 路径 | 内容 |
|---|---|
| `SKILL.md` | 技能定义：两种方法的完整步骤、成句结构规则七条、红线 |
| `references/framework.md` | 方法论原理与「事实 / 推测」边界 |
| `references/examples.md` | 已验证的成句示例（逐条过门禁） |
| `references/encoding.md` | 英文编码表（字母 / 组合 → 中文意象） |
| `references/affix.md` | 词根词缀精简词素表 |
| `references/serpentine.md` | 串联句写作手册：字数刀口、选择性标注、A15/A19/A30 实战解法 |
| `config.json` | 技能元信息（slug / name / version） |
| `scripts/word_memory.py` | 切分 / 译码 / 词素匹配的机械辅助 |
| `scripts/mapping.json` | 机械切分与译码库（含 `encoding`、`affix` 段） |
| `tools/rules.js` | 门禁引擎：`checkWord` / `checkAs` / `isRealWord`，A1–A50 判据 |
| `tools/sn-tidy.js` | 串联句体检：字数、比喻、甩尾、缺谓语、段序 |
| `tools/py-tables.json` | 拼音 / 首字母意象表 |
| `tools/dict-base.js` | 教学词表（独立安装时 A3 熟词校验的词源） |
| `tools/words.csv` | 扩展词表（词表三级回退的最后一层） |
| `tools/landing-baseline.json` | A50 段值落地存量基线 |
| `tools/good-snippets.json` | 好句范本与成句判据 |

## 几条硬约束（节选自 SKILL.md）

1. **熟词真义铁律** — 标「熟词」的片段，其中文必须是该英文片段本身的字典常用义；是前缀/词根（`pre`、`con`）就改标「编码」，不能把方法二的词素义冒充熟词。错了会误人子弟。
2. **字母全覆盖 + 顺序锁定** — 拆分后每段译码必须覆盖该段全部字母；每段按单词原字母顺序出场，同一字母重复出现（`d+i+s+cu+s+sion`）时，第 k 段取第 k 处。
3. **段数看画面，不硬凑** — 少能拆就少拆，拆不出可到 6 段（≥9 字母可 7 段），整词单段仅限 ≤5 字母。
4. **谐音一律不用** — 音近段只能走已登记的 `XIEYIN_CODES` 编码；「阿克 / 科尔 / 斯特尔」这类外国人名音节不算拼音。
5. **词义落地** — 释义要成为画面里活着的角色和结果，不能句尾甩标签「——这就是 X」；每个片段的意象都要在句中真出现（A50）。
6. **只编一句** — 越长越稀释情绪，净中文 8–25 字最好，超 30 必砍半句。荒诞 → 通感 → 刺激 → 威胁感，强度逐级叠加。

## 适用与不适用

- **小学**（词短具象）：以方法一为主，拼音首字母 + 象形，1–2 个片段，句子生活化。
- **初中**（词长抽象）：派生词用方法二独立推导；词形不透明的回方法一。
- **同族词**：方法二优先，按词根 / 前后缀成组效率最高。
- **不适用**：不负责发音教学、语法讲解、整句翻译；不为单词编造与发音 / 拼写无关的联想。

## 许可

MIT。词根词缀表属通用英语形态学常识，可随教学增删。
