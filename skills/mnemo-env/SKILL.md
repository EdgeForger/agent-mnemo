---
name: mnemo-env
description: 确保当前环境在记忆库中有一条可引用的环境基线 ref：采集环境标识（HOSTNAME/OS/MACHINE_ID/工具版本），与已有 ref 比对，缺失则建议新建、同名冲突则提示、存在则按需更新；并给配置型 ref 补 ENV_REF。当需要为 record 的「环境：」行找依据、或首次在某环境使用 mnemo 时使用。
---

# mnemo-env（环境基线确保）

让「当前环境」在记忆库里有且仅有一条基线 ref，供 record 的 `env:` 行、配置 ref 的 `ENV_REF` 与复查引用。

## 流程

1. **查现有**：`node mem.mjs env status <memory_dir>`（或 `--json`）——列出已有环境基线 ref 的标题 / HOSTNAME / OS / MACHINE_ID / review-after / 状态。
2. **采集当前标识**（按本机情况选命令；**只采事实，不采凭据**）：
   - 通用：主机名、OS 名称与版本；
   - Windows：`reg query "HKLM\SOFTWARE\Microsoft\Cryptography" /v MachineGuid`；
   - Linux：`/etc/machine-id`、`/etc/os-release`；
   - Android：`getprop ro.build.fingerprint`、`getprop ro.product.model`（无权限时注明「未验证」）；
   - 工具版本：git、node、包管理器等（按需，不全采）。
3. **比对**：
   - `MACHINE_ID` 相同 → **更新**该 ref（值有变化时原地更新，同轮更新 `review-after`）；
   - 标题相同但 `MACHINE_ID`/`OS` 不同 → **冲突**：提示「同名不同环境」，建议改名或由用户重命名，**不覆盖**；
   - 不存在 → **提议新建**（草稿过目）：
     - 标题 `环境基线：<可读名>`（默认主机名/设备名，可询问用户）；
     - frontmatter：`type: ref`、`domain: env`、`source: 本机命令输出（<日期> 采集）`、`review-after`（默认 90 天，agent 填入，不单独确认）；
     - 参数表：`HOSTNAME` / `OS` / `MACHINE_ID`（标「公开（本机标识）」或按用户要求敏感）/ 工具版本行。
4. **配置型 ref 关联**：若本次涉及某服务配置 ref，检查其参数表是否有 `ENV_REF` 行指向本基线；没有则补（`| ENV_REF | [[环境基线：<可读名>]] | 公开 |`）。
5. **写入**：按 `catalogs/审核级别.md` 走确认；写后跑 `audit`。
6. **输出**：本次环境标识、状态（新建/更新/冲突）、基线 ref 标题。

## 边界

- 只采集环境事实，**不采集凭据**（令牌/密码/私钥只记位置）；
- `mem` 工具只做匹配与骨架，**不探测 OS**；采集由本技能按平台执行；
- 同一环境只有一条基线 ref（原地更新），不因会话重复而新建；
- 环境基线是**身份锚**，服务参数在配置型 ref（带 `ENV_REF`）——不要往基线 ref 里塞服务插槽参数。

## 相关

`[[引用规范]]`、`memory/decisions/` 的引用规范、`memory/catalogs/审核级别.md`。
