# memory 最小可用模板 · mnemo 0.5.0

这是一个给 agent 用的记忆系统（纯文件 + 零依赖脚本）。

一句话安装（网络连通时），把下面这句话发给AI：

> 从 https://gitee.com/edgeforger/agent-mnemo/releases/latest 下载 mnemo 分发包并解压，然后读包内 README 的「接入 agent」四步并逐条执行。

（海外线路把上面链接换成下方的 GitHub 地址。）

或者你也可以下载分发包后自行安装：

下载分发包（Gitee 与 GitHub 内容一致，按线路选一个）：
- 中国大陆（直连）：https://gitee.com/edgeforger/agent-mnemo/releases/latest
- 海外 / 可访问 GitHub（镜像，必要时走代理）：https://github.com/EdgeForger/agent-mnemo/releases/latest

下载并解压后，把下面这句话发给AI：

> 读 mnemo 包内 README 的「接入 agent」四步并逐条执行。

---

一个不依赖任何运行时、不依赖外部服务的记忆系统骨架：条目就是 markdown 文件，索引与反链由脚本生成，规则由 `memory/decisions/` 的 decision 与 `memory/catalogs/` 的注册表定义。

## 里面有什么

```
memory/
  decisions/   本模板自带 5 条，定义系统自身
  refs/        现状事实（空）
  records/     操作记录（空）
  advisories/  方法与经验（空）
  notes/       未定型的笔记（空）
  catalogs/    六个注册表：域列表 + types + 审核级别 + 检查级别 + 系统参数 + 写入分类表
  logs/        只追加
mem.mjs        零依赖脚本：index / audit / search / view / back / add / rename / relink / delete / restore / trash / okf / skills / env
skills/        技能：mnemo-check（只读验收）/ mnemo-process-review（流程回检）/ mnemo-env（环境基线）/ envo-setup + envo-selfcheck（环境配置）
```

`index.md`、`backlinks.md` 不随包分发，首次跑 `index` 时生成。空的类型目录也不靠占位文件维持——目录缺失时 `index` 会补建，`audit` 会提示。

## 五条 decision 的分工

| 条目 | 回答 | 什么时候读 |
|---|---|---|
| `memory 规范` | 一条记录长什么样、必填哪些字段、类型怎么定 | 写之前 |
| `仲裁规则` | 冲突时信谁、发现矛盾后怎么办 | 回答之前（最热路径） |
| `用语与命名` | 术语怎么叫、命名法与简称边界 | 命名或引用之前 |
| `写入分类` | 写入行为归哪类（后果/自由）、什么算延伸动作 | 写入前 |
| `引用规范` | ref 管什么、什么时候写、格式与参数表 | 写/更新 ref 之前 |

## 怎么加一条

1. 选类型：该怎么做 → `decision`；现在是什么样 → `ref`；发生过什么 → `record`；怎么做更好 → `advisory`；尚未定型 → `note`；导航 → `cat`。类型集合以 `catalogs/types.md` 注册表为准。
2. 放到对应目录，文件名 `<yyyy-mm-dd>-<标题>.md`，标题**不带类型前缀**。
3. 写 frontmatter：`title` / `type` / `created` / `domain`（`ref` 另需 `source`，环境/配置类另需 `review-after`；`note` 可暂缺 `domain`；`record`/`ref` 建议写 `summary`——它们的首句是元信息行，进域目录会丢结果；可选 `pinned: true` 置顶或正整数排序）。
4. 正文首段写一句能独立成立的结论。
5. 跑 `node mem.mjs index memory`：重建 `index.md`（唯一生成物）；`node mem.mjs audit memory` 查死链与缺字段。

**域目录与反链都不落盘**：单域切片用 `node mem.mjs view memory <域>`，反链用 `node mem.mjs back memory <标题>`（`--all` 全量）。需要文件时重定向导出：`view memory doc > doc.md`。

**写入前过目**：新建、覆盖、删除、重命名一律先把草稿（标题/正文/frontmatter）给用户确认，未确认不落库；级别见 `memory/catalogs/审核级别.md`（默认全部强制确认）。

第 2–3 步可用 `add` 一条命令代劳（写前校验类型/域/重名）。**改名与删除必须走 `rename` / `delete` 工具**：标题是主键，手工改标题会断掉所有入链；`rename` 一次完成改标题 + 重写入链 + 重建 + audit，`delete` 软删除进 `.trash/` 并可 `restore`。

**编码要求**：UTF-8。建议无 BOM——PowerShell 5.1 的 `Set-Content -Encoding UTF8` 会写 BOM，脚本虽然能剥，但别的工具会把 BOM 当正文首字符。写文件用：

```powershell
[IO.File]::WriteAllText($path, $text, (New-Object Text.UTF8Encoding($false)))
```

`audit` 会检查：必填字段、类型与目录一致、**域是否在域列表登记**、**未注册目录**、死链（忽略代码块）、重名；`note` 未分域、`record`/`ref` 缺 `summary`、`pinned` 非法与 `review-after` 过期只作提示，不影响退出码。

**增删域 = 改 `catalogs/域列表.md` 一行**：加域加一行、删域删一行（域目录即 index.md 的分组，无需建删文件）；删除后仍在用该域的条目由「域未登记」兜底。

## 命令

```powershell
node mem.mjs --help                 # 完整参考：子命令、检查项、映射规则、退出码
node mem.mjs index  memory          # 重建 index.md（唯一生成物）
node mem.mjs audit  memory          # 只读检查；有硬错误时退出码 1
node mem.mjs search memory "关键词"  # 全局检索（AND，标题权重高）
node mem.mjs view   memory doc      # 按需输出单域切片（不落盘）
node mem.mjs back   memory "标题"    # 按需查询反链（--all 全量，不落盘）
node mem.mjs add    memory decision "新决策" doc        # 写前校验 + 生成模板
node mem.mjs rename memory "旧标题" "新标题"             # 原子改名（含入链重写）
node mem.mjs relink memory "旧标题" --to "新标题"        # 断链：改指替代条目；--text 转纯文本；--dry-run 预演
node mem.mjs delete memory "旧记录" --force             # 软删除到 .trash/（有引用需 --force）
node mem.mjs restore memory "旧记录"                    # 从回收站恢复
node mem.mjs trash  memory                              # 列出回收站
node mem.mjs okf   memory ../okf-bundle                 # 导出 OKF v0.2 bundle（非空需 --force）
node mem.mjs skills sync  .                             # 安装仓库技能到本机技能根（check 只读比对）
```

详细说明以 `--help` 为准（它跟代码同文件，不会不同步）。README 只列最常用的几条。

## OKF 导出（与 Basic Memory 互操作）

```powershell
node mem.mjs okf memory ./okf-bundle     # 导出全部概念 + 根 index.md（okf_version: "0.2"）
```

映射假设：`type`/`created`/`domain` 原样保留；`review-after` 等作为自定义键保留（≠ OKF 的 `stale_after`，不硬造映射）；`[[标题]]` 转相对 markdown 链接。**导出是「知识视角」的投影**——仲裁阶梯、审核/检查级别、系统参数不随导出迁移；接受方需要制度语义时应整包迁移。

验证方式：装 Basic Memory 后 `bm okf check ./okf-bundle` 作第三方符合性测试（本包零依赖，不自带该测试）。

## 接入 agent（分发安装四步）

四步对所有 harness 通用；harness 差异只有两处——契约注入通道（步骤 2）与技能根（步骤 3），每步先写 DSH（默认）做法；不在名单里的 harness 按同样两处差异自行适配。

1. **解压**：推荐放到工作区根——`memory/`、`mem.mjs` 与 `AGENTS.md` 同级；放子目录时改片段里的路径。**解压方式**：Windows 用 `tar -xf 包.zip`（bsdtar，中文文件名可靠）或资源管理器；避免 PowerShell 5.1 的 `Expand-Archive`——它对含中文文件名的 zip 报「路径中具有非法字符」。
2. **并入契约**：把 `AGENTS.fragment.md` 的「契约片段」并入工作区根 `AGENTS.md`（契约进入 agent 上下文的通道）；重复安装先查重。
   - DSH（默认）：每会话自动注入工作区 `AGENTS.md`，唯一通道。
   - 其它 harness：按其读取项目 `AGENTS.md` 的机制（Claude Code / Cursor / Codex 均自动读取工作区 AGENTS.md）。
3. **装技能**：把 `skills/` 全部技能（`mnemo-check` 只读验收、`mnemo-process-review` 按需流程回检、`mnemo-setup` 安装后询问、`mnemo-env` 环境基线）安装进技能根。
   - DSH（默认）：`node mem.mjs skills sync .` 装到项目级 `<工作区>/.dsh/skills/` 或用户级 `~/.dsh/skills/`（热加载，无需重启）。
   - 其它 harness：手工复制 `skills/<名>` 到其技能根（如 Claude Code `~/.claude/skills/`）。
4. **验证**：`node mem.mjs audit memory` 0 硬问题，且 AGENTS.md 含 `## memory（mnemo）` 段。首次使用时 agent 会问两个**可选增强**（建立本机环境基线 / 连接辅助配置技能库），**选否不影响使用且此后不再询问**。全部完成后，向用户输出固定语句：`已完成mnemo加载，我现在有记忆功能了。`（仅四步全部通过后才输出，作为安装完成的显式确认。）

mnemo 自身不依赖任何插件：契约走 AGENTS.md、流程走 skill（`mnemo-check`）、数据与规则正文走 `memory/` 条目。

## 检索约定

1. 先 `catalogs/域列表.md` 选域 → `node mem.mjs view memory <域>` 看该域目录（或读 `index.md` 的对应分组）
2. 域目录为空或结论不能直接回答 ⇒ 视为未命中，必须跑全局检索
3. 全局检索 0 命中不算结束：降级重试最多 2 轮（去词 → 短词/单 tag），仍不足才回答并说明搜过哪些词
4. 回答须注明依据来源（目录 / 全局）与依据类型（decision / ref / record / advisory / note）
5. **环境降级**：命中 record 时比对正文「环境：」快照与当前环境；不符或无法确认 → 仅作模式参考，不作本机可复现依据
6. **元语言约定**：正文示例/提及链接写法用行内代码或全角括号，不裸写（裸写 `[[链接]]` 会被 audit 当死链）

## 单条目导入

从其它库/来源导入单条 markdown 条目时（来源版本未知）：

1. 导入后先 `node mem.mjs audit memory`：结构错误先修（类型未注册 / 字段未知 / 死链）。
2. 未知 frontmatter 字段：判断是新版本字段还是拼写错误；**不能确定就保留原文并注记，不静默删除**。
3. 来源版本未知：`source` 写「导入自 <来源>，版本未知（日期）」；record 不可变则写在正文首段。
4. 语义冲突（同名不同义、字段含义变化）→ 挂起询问用户，不自行裁决。
5. `node mem.mjs index memory` + `audit` 0 硬问题，才算导入完成。

版本一致性由「库级格式版本」（`catalogs/系统参数.md`）+ audit 结构检查承担；条目不携带版本字段，溯源用 git。详见 `--help` 格式版本段。

## 不在本模板范围

- 编辑器、向量检索、自动分类
- 具体操作类记录（record / ref）与技能实体
- 域常用词（初始为空，按「词表怎么长」的规则生长）

## 演进方向

- 条目过千或需要并发写入/结构化查询时，把 `mem.mjs` 换成插件；**存储格式不变**，所以替换是局部改动。
- 分发时随包附带只读校验技能 `skills/mnemo-check/`（检查目录、必填字段、索引可重建），不要用安装脚本固化格式。

