---
name: mnemo-check
description: 校验一个纯文件系统的 memory 仓库是否符合最小模板规范：目录结构、frontmatter 必填字段、索引可重建、死链、重名与过期。只读，不修文件、不搬条目。
whenToUse: 用户要求验收/体检一个 memory 目录（初次上手、批量改动前后、或怀疑条目不合规时）。
---

# memory 仓库校验（只读）

铁律：

1. **只读**：不写、不改、不删、不搬运任何文件；发现问题只报告。
2. 规则以该仓库的 `memory/decisions/` 里三条 decision 为准，**本技能不复制规则正文**，只检查可机械判定的部分。
3. 拿不准的项标「未验证」，不猜。

## 前置

仓库根下应存在：

```
memory/  decisions/ refs/ records/ advisories/ notes/ catalogs/
mem.mjs  或同目录下任一可执行校验脚本
```

`mem.mjs` 优先；缺失时退化为基础检查（见下）。目录清单与规则以 `memory/catalogs/types.md` 注册表为准。

## 检查项

| # | 检查 | 判定 |
|---|---|---|
| 1 | 注册表里每个类型的目录存在 | 缺任一即错误；`logs/` 缺失同样报 |
| 2 | 每个条目 `.md` 有 frontmatter，且含 `title` `type` `created` | 缺即错误 |
| 3 | `type` 在 `catalogs/types.md` 注册表中，且与所在目录一致 | 不一致即错误 |
| 4 | `domain` 按注册表（必填/可选/豁免）；必填的在 `catalogs/域列表.md` 里有对应行 | 缺或未登记即错误；`note` 未分域只提示 |
| 5 | `ref` 条目带 `source` | 缺即错误 |
| 6 | 标题库内唯一、且不嵌入类型名（类型应只在 `type` 字段） | 重复或嵌入即错误 |
| 7 | 正文 `[[标题]]` 全部能解析（忽略代码块与行内代码） | 未解析即死链 |
| 8 | `review-after` 已过期的条目标「未验证」（只报告，不删） | 过期即提示 |
| 9 | `record` / `ref` 缺 `summary`（首句是元信息行，进域目录丢结果） | 缺即提示 |
| 10 | `pinned` 只认 `true` / `false` / 非负整数 | 非法即提示（当前按不置顶处理） |
| 11 | `catalogs/审核级别.md` 的级别列只取 强制确认 / 建议确认 / 免审 | 非法即提示 |
| 12 | `catalogs/域列表.md` 常用词列：同一词不得出现在两个域（同形词应带限定词） | 重复即提示 |
| 13 | `memory/` 下没有未注册的目录（会被工具静默忽略） | 有即错误 |
| 14 | `index.md`（唯一生成物）与当前条目一致（可重建）；反链用 `mem back` 按需查 | 重建后内容不同即「索引滞后」；**比对时忽略首行生成时间戳** |
| 15 | `catalogs/检查级别.md` 严重度只取 硬/软/关 | 非法即提示（该行按默认处理） |
| 16 | `catalogs/系统参数.md` 数值为非负整数（`-` 表示无） | 非法即提示 |

**测试要点（验证严重度路由改动时）**：必须覆盖「关」（对应提示完全消失）与「软→硬升级」（exit 1）两类用例；只测「硬→软降级」不够——Map 方括号取值 bug 会让降级用例假通过（undefined 恰好落软通道），2026-12-04 实录。

域目录与反链都不落盘：单域切片 `mem view <域>`，反链 `mem back <标题>`（`--all` 全量）。

## 编码

- 条目一律 **UTF-8**；带 BOM 时脚本能容忍（会剥掉），但其他工具（PS 5.1 的 `Get-Content`、部分编辑器）会把 BOM 当正文首字符，导致 frontmatter 不是文件第一行。**建议写文件时显式无 BOM**：
  `[IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false)))`

## 变更操作的边界（本技能只读）

改名/删除是**写操作**，本技能不执行，只指出正确入口：

- 改名 → `node mem.mjs rename <dir> <旧> <新>`（原子：标题 + 文件名 + 入链 + 重建 + audit）
- 删除 → `node mem.mjs delete <dir> <标题> [--force]`（软删除到 `.trash/`，`restore` 可回）
- 手工改标题/手工删文件是违规操作：audit 会以死链/重名暴露，但那是事后发现。

`.trash/` 与 `logs/` 不在注册表目录内，audit 不扫描其内容。

## 命令

```powershell
# 有脚本时：以脚本为准
node <repo>\mem.mjs audit  <repo>\memory
node <repo>\mem.mjs index  <repo>\memory    # 对比重建前后 index.md 是否变化

# 无脚本时：基础检查（目录 + 必填字段 + 类型/目录一致）
$mem = "<repo>\memory"
foreach ($t in 'decisions','refs','records','advisory','cat') {
  if (-not (Test-Path (Join-Path $mem $t))) { "MISSING DIR: $t" }
}
Get-ChildItem $mem -Recurse -Filter *.md | ForEach-Object {
  $raw = [IO.File]::ReadAllText($_.FullName, [Text.Encoding]::UTF8)
  $fm = if ($raw -match '^---\r?\n([\s\S]*?)\r?\n---') { $Matches[1] } else { '' }
  foreach ($k in 'title','type','created') {
    if ($fm -notmatch "(?m)^$k\s*:\s*\S") { "MISSING $k : $($_.Name)" }
  }
}
```

注意：PS 5.1 读文件必须显式 `[Text.Encoding]::UTF8`，否则中文 frontmatter 会乱码导致误判。

## 报告格式

| 项 | 结果 | 说明 |
|---|---|---|
| 目录结构 | 5/5 | 缺哪个就点名 |
| 条目数 | N（decision/ref/record/advisories/cat 各几条） | — |
| 必填字段 | 0 缺 | 列出缺的字段与文件 |
| 类型与目录一致 | 0 不符 | — |
| 域登记 | 0 未登记 | 未在域列表出现的域 |
| 死链 | 0 | 排除代码块与技能链接 |
| 重名/前缀 | 0 | — |
| 过期 | 0 | 只报告 |
| 索引一致 | 是/滞后 | 滞后不算错，重建即可 |

只报异常与统计，不贴全文。**不自动修复**；修复走写入流程（改条目 → 重建索引）。

## 常见处理建议（指向规则，不复述）

- 缺字段 / 类型放错目录 → 按 `memory 规范` 补齐或归位。
- 死链 → 改链接或补条目；标题带类型前缀的，改成裸标题。
- 域未登记 → 在 `catalogs/域列表.md` 加一行（需用户确认）。
- 索引滞后 → 跑一次 `index`，不要手改生成物。

## 相关记录

本技能是校验流程的可执行摘要（会再做 → skill 化）；背景与踩坑是历史事实，不在此复制，见工作库中的记录：

- 「mnemo-0.1.0 设计过程（2026-12-03）」——模板与审计项为何如此设计
- 「GitHub 推送诊断修正（2026-12-04）」——audit 与 git 的已知坑

（分发版不含 records，故此处用文本标题而非 [[链接]]，避免死链。）
