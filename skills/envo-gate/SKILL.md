---
name: envo-gate
description: 库侧裁决：对 PR 候选按八项基线 + 三项附加（候选竞态/许可来源强制/manifest revision 一致）审查，决定 PASS/REJECT 与回滚建议。合并前必须过本技能，不得以自审代替。
---

# envo-gate（库侧裁决）

## 适用

- **审查主机 / 维护者**：合并前逐个候选审查；
- **不可替代**：`envo-selfcheck` 的自审结果只能作为参考，不能代替本裁决。

## 检查（八项基线 + 三项附加）

八项基线（与 envo-selfcheck 同源，裁决口径更严，**指令安全命中即 REJECT**）：

1. 脱敏 2. 参数插槽 3. 验证记录 4. 方法中性 5. 许可与来源 6. 去重冲突 7. 时效 8. 指令安全

三项附加：

- **候选竞态**：同一 skill id 是否已有 open PR 或更高 revision → 有则**挂起**，不合并不覆盖；
- **许可与来源强制**：`license` 与 `sources` 必须完整（不是"缺则跳过"）；
- **一致性**：候选 `revision` = 主库 revision + 1，`manifest.json` 与 `SKILL.md` 内容一致。

## 判定

- 全过 → `PASS`（可合并；合并提交带 `reviewed-by: envo-gate`）；
- 任一 FAIL → `REJECT`（评论逐项表 + 修复建议，PR 保持打开）；
- 合并后发现问题 → `git revert` 到上一 revision。

## 输出

`PASS` / `REJECT` + 逐项结果表 + （如适用）回滚目标 revision。
