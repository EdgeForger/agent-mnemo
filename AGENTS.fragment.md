# AGENTS.fragment.md — mnemo 契约片段

> 用法：把下方「契约片段」整段并入**工作区根 `AGENTS.md`**。DSH 每会话自动注入 AGENTS.md，这是契约进入 agent 上下文的唯一通道；本文件本身不被自动读取。
>
> 前提：mnemo 放在工作区根（`memory/` 与 `mem.mjs` 同级于 `AGENTS.md`）。放在别处时，把片段里的相对路径改成实际路径。

## 契约片段（复制以下内容）

```markdown
## memory（mnemo）

- **触发**：凡涉及既往结论、环境现状、历史操作的问题，先检索 `memory/`；判不准按涉及处理。
- **检索顺序**：`cat/域列表.md`（含常用词列）选域 → `node mem.mjs view memory <域>` 看目录 → 域判不准或目录未命中直接全局 `node mem.mjs search memory "<词>"`；0 命中降级重试（轮数见 `memory/cat/系统参数.md`，默认 2），仍不足才回答并说明搜过哪些词。
- **依据须标类型**：规范结论只由 decision 支撑；现状结论须由未过期 ref 支撑；record 只作实操参考；note 只作线索。冲突按 [[仲裁规则]] 处理。
- **环境降级**：命中 record 时比对正文「环境：」快照与当前环境；不符或无法确认 → 仅作模式参考，不得当作本机可复现依据。
- **写入与变更**：新建、覆盖、删除、重命名前，先把草稿（标题/正文/frontmatter）给用户过目并取得确认；用 `node mem.mjs add/rename/delete`，写后必跑 `node mem.mjs audit memory`；手工改标题、手工删文件是违规操作。审核级别见 `memory/cat/审核级别.md`（默认全部强制确认）。
- **规则正文**：见 `memory/decisions/` 的三条 decision（memory 规范 / 仲裁规则 / 用语与命名）与 `memory/cat/` 的两个注册表；本契约只存触发与指针，不复制正文。
```

## 设计说明（不并入 AGENTS.md）

三层分工，与"不存可以算出来的东西"同源：

| 层 | 载体 | 何时进入上下文 |
|---|---|---|
| 契约（触发与指针） | 工作区根 AGENTS.md（本片段） | **每会话注入**，越短越省 token |
| 流程（怎么写、怎么验收） | skill：`mnemo-check`（只读验收）；写入流程可另建 skill | 任务匹配时按需加载 |
| 数据与规则正文 | `memory/` 条目 | 检索命中才读 |

契约不复制规则正文的理由：正文在条目里，复制会形成第二份会漂移的真相。AGENTS.md 只负责回答"**什么时候**该用 memory、用哪条路找"，不回答"规则是什么"。
