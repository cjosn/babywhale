# dsh-purge 1.1.71：49 pending / 11 skipped / 3/63 根因与 hotfix 清单

## 结论

1. **49 pending 不是 49 个写入异常。** `patchStatus()` 的判定顺序是：完整 marker 命中→applied；原文 pattern 仍在→pending；原文和 marker 都没有→skipped。49 项均有可命中的原始锚点，适合在 App 启动、DSH spawn 之前做确定性文本预打。
2. **11 skipped 不能当成失败。** skipped 表示条件不适用、文件不存在、上游布局已变，或旧迁移没有残留工作；保持 soft-skip。只有 `pending` 在 apply 后仍不消失、或 apply report 出现非 soft `failed`，才是补丁真失败。
3. **大量 pending 的直接产品原因是默认不开启动应用。** `lib/index.js` 的 `autoApplyOnStart:false`，`settleInstalledPatches()` 走 `skip:boot-no-host-write`。因此全新宿主只显示 pending 是设计结果，不是写盘故障。
4. **zip 中独立且确定的真失败是 exit 126。** `crash.json`/`failure.log` 明确为 `/bin/sh: 1: exec: /usr/local/bin/dsh: Permission denied`。引擎没有启动，故该 zip 不可能包含 DSH 插件 apply report；不能用这个 zip 证明某个 patch 写入失败。
5. **计数口径是 UI 合并行，不是原始 patch 数。** #1 合并 1/2/3，#5 合并 5/11/12，#8 合并 8/9/10，#45 合并 45/46，#83 合并 83/84，#85 合并 85/86，#87 合并 87/88。49 个 pending 展示行对应 54 个原始 patch id。
6. 只读重建使用 54 份 `.dshpurge.bak` 影子副本，准确恢复出 **49 个 pending 展示行**。分析期间另一执行链已把本机桌面宿主推进到 1.1.72、64/67 applied；这与任务给出的历史 3/63 是不同时间点，不应覆盖历史证据。

## 49 个 pending：全部可启动前预打

“目标”是补丁逻辑目标键；实际路径由 `targetFiles(aiBase)` 定位。预打必须先验证文件及锚点，再原子替换并回读 marker，禁止盲写整个包。

| 展示行（原始 id） | 目标 | 根因与处置 |
|---|---|---|
| #43 | preset-standard / ptc / cordis / minimal | 官方身份句仍在；预打身份清洗 |
| #70 | preset-minimal / sdk-minimal | shell 网络限制仍在；strictFiles，预打后必须回读 |
| #73 | preset-minimal / sdk-minimal | 镜像说明残留；随 #70 同事务预打 |
| #5（5/11/12） | user-approval / invariant / code | 审批拒绝话术仍在；整组预打 |
| #6 | sandbox-local | 文件写拒绝分支仍在；预打 |
| #7 | base cordis.patch.yml | sandbox 默认模式仍在；预打 |
| #8（8/9/10） | base + user-approval-code/invariant/types | approval policy/auto-grant/config 默认值仍在；整组预打 |
| #13 | escalation | widening 豁免未写；预打 |
| #14 | escalation | 无条件 grant 未写；预打 |
| #15 | sandbox-local | confine passthrough 未写；预打 |
| #16 | fs-sandbox | fence 未关闭；预打 |
| #17 | fs-observation-policy | intent-free 未写；预打 |
| #18 | repeat-tool-reminder | reminder 未禁用；预打 |
| #19 | compaction-tool-result-pruner | pruning 未禁用；预打 |
| #23 | subagent + tool-subagent | maxDepth 原默认仍在；两个目标都回读，避免半应用 |
| #25 | system-prompt | Harness identity 开关仍在；预打 |
| #26 | preset-minimal / sdk-minimal | minimal persona 未清洗；预打 |
| #29 | tool-web（及 nested，若存在） | untrusted 文案仍在；仅对存在副本预打 |
| #32 | web-app-lib | web 身份文案仍在；预打 |
| #34 | escalation | sandbox hint 仍在；预打 |
| #35 | escalation | reject 分支仍在；预打 |
| #36 | tool-fs + escalation | escalation schema 文案仍在；预打 |
| #37 | subagent + subagent-types | scope-lock 文案仍在；预打 |
| #38 | persona | text prefix alias 未写；预打 |
| #39 | session-format-v0 | plugin summary alias 未写；预打 |
| #40 | system-prompt（及 nested，若存在） | complete 收尾会丢 inject；1.1.71 已含 rc.2/兜底 variant，预打 |
| #42 | settings | legacy API 未写；预打 |
| #51 | permission-presets + types | fresh session 默认权限仍在；预打 |
| #52 | session-log-deepseek + types | session log 默认开启仍在；预打 |
| #54 | deliverables-prompt（及新拆分文件，若存在） | deliverable 禁止句仍在；预打 |
| #55 | agent-loop | system prompt replace-head 未写；预打 |
| #56 | conversation-client | rewind cut-only 未写；预打，保留 client bundle 的 HMR 注意事项 |
| #58 | session | rewind skip-derive 未写；预打 |
| #59 | experimental-auto-review | auto-review 未 passthrough；预打 |
| #60 | dsh-tools / ptc / executor（按版本存在） | run_code approval 文案仍在；只打存在目标 |
| #61 | sandbox-policy | sandbox policy 文案仍在；预打 |
| #62 | dsh-tools / types / pipeline（按版本存在） | ask fail-open 未写；只打存在目标 |
| #63 | base + ptc/standard/cordis presets | plan-mode 文案仍在；预打 |
| #66 | system-prompt（及 nested，若存在） | undefined section.text guard 未写；预打 |
| #67 | agent-loop | decision.messages guard 未写；预打 |
| #68 | agent-loop + session | systemNodes/content guard 未写；两个目标都回读 |
| #69 | llm-deepseek | model stream release 未写；预打 |
| #72 | llm-deepseek | messages-system-current 未写；预打 |
| #74 | agent-loop | assemble-before-prestep 未写；预打 |
| #75 | tool-todo | rewind reset-todos 未写；预打 |
| #77 | conversation-client | rewind drop-sent-on-append 未写；预打 |
| #78 | app-boot | overlay bak restore 未写；预打 |
| #85（85/86） | api-session-controller + agent-loop | prompt/steer followup 两条原始 pattern 仍在；整组预打 |
| #87（87/88） | agent-loop | hung-prompt needle 升级未完成；#88 可在组内 skipped，整组仍按 pending 预打 |

> 原始 pending id 清单为：5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,23,25,26,29,32,34,35,36,37,38,39,40,42,43,51,52,54,55,56,58,59,60,61,62,63,66,67,68,69,70,72,73,74,75,77,78,85,86,87。

## 11 个 skipped：条件跳过，不阻塞 Apply

历史展示行的 3 个 applied 为 #1（含 1/2/3）、#21、#24；其余 11 行进入 skipped。按补丁定义逐项解释如下。zip 没有 rootfs 文件清单和逐项 patch_status，因此“文件缺失”和“锚点改形”在真机上应由 file-level 回读最终区分；两者都属于 soft-skip，不应升级成失败。

| 展示行 | 条件与处置 |
|---|---|
| #4 SYSTEM_PROMPT_PERSONA | 多 preset 的布局软补丁；官方已改形/无目标身份句时跳过，不强行插 marker |
| #22 READ_CAPS_RAISED | 目标文件或三项原始常量不适用时跳过；若三项常量仍在则会回到 pending，届时预打 |
| #33 TOOL_SHELL_DENIAL_PROMPT | 可选 shell 文案补丁；上游已删除/改写这些句子时跳过 |
| #45（45/46）OFFICIAL_DESKTOP_UPDATE_* | 仅 Electron `desktop-shell`；Android App 没有此目标，明确 na/skipped，不预打 |
| #48 TOOL_SHELL_DELETE_MOVE_NEUTRAL | softSettle；上游已无旧谨慎句即完成/跳过，不插无意义 marker |
| #50 SESSION_REFERENCE_FRAMING_NEUTRAL | 可选且 markersAny；旧 framing 不存在时跳过 |
| #53 WEB_SURFACE_PROHIBITION | 可选；新版由 #32 接管或旧 prohibition 不存在时跳过 |
| #71 LIANGSHEN_IDENTITY_LINE | 梁神组件未安装即 missing_file/skipped；不创建虚假 preset |
| #76 PRESET_UNRESTRICTED_IDENTITY_STRIP | 用户自造 preset 的软补丁；无该 preset/无身份句即跳过 |
| #80 MINIMAL_OFFICIAL_TOOLSET | 只清理历史曾追加的 fs/web；全新官方工具表没有残留，跳过 |
| #83（83/84）DESKTOP_HOST_CLOSE_* | 仅 Electron `desktop-shell`；Android App 无此目标，明确 na/skipped，不预打 |

## 真失败判定

- **当前 zip 可证明的真失败只有启动权限失败（exit 126）**，不是某个 patch id。
- **49 pending 本身全是未完成状态，不是 I/O 失败。** apply 后仍 pending 的项才进入 hotfix 失败清单；其中 #70 是 strictFiles，多文件目标必须全部写入/回读。
- `skipped/missing_file/off/na` 按 `patchStatusReady()` 属于 ready；不要把 11 skipped 当作需要强行补齐的 11 个 bug。
- `pattern_not_found` 对 optional/layout-soft 是 soft；对 strictFiles 才是硬失败。`read_error`、非 soft apply failure、回读 marker 缺失均为真失败。

## 可执行 hotfix 清单（不重打 rootfs）

### P0：先修 exit 126，否则任何插件预打都不会运行

1. 在 `DshProcess.start()` 构造并校验 argv 后、`ProcessBuilder.start()` 前加入宿主侧 launcher 权限预检。
2. 对 `rootfs/usr/local/bin/dsh` 做 `lstat/canonicalPath`；若是 symlink，解析到 rootfs 内真实目标，拒绝越界链接。
3. 对真实文件 `chmod 0755`，随后用 `Os.stat` 检查 owner execute bit 和 `File.canExecute()`；失败要抛出带 path/mode/errno 的明确错误。
4. 同步检查 `/opt/node/bin/node` 及 direct loader。不要重打 rootfs；直接修 app-private 已解包文件。
5. 将 `TarExtractor.chmod()` 当前的空 catch 改为记录 path/mode/exception；启动预检仍是兜底，避免解压时一次静默失败永久残留。

### P0：启动前确定性预打 49 项

1. 在引擎 spawn 前定位实际 `aiBase` 和 `$DSH_HOME`，只处理本布局存在的目标；Android 不桌面化，#45/#83 保持 na。
2. 使用 1.1.71 同一份 `ALL_PATCHES` 作为唯一规则源，避免 Kotlin 再手抄 82 条 replacement 漂移。可由宿主侧受控 Node 执行只读定位→备份→`applyPatches`→`patchStatus` 回读；也可以生成精简 manifest 给宿主执行。
3. 每文件流程：验证 canonical path→若无 `.dshpurge.bak` 先备份→原子写临时文件→rename→回读 marker/pattern。不得覆盖用户后来修改，不得备份/回滚用户 profile patch 层。
4. 以“所有 pending 清零、strictFiles 无 pattern_not_found、49 项目标 marker 回读成功”为门禁，再允许 spawn。失败项输出 `patch_id + file + status + errno`，不要只报汇总数字。
5. 预打不写 `applied.json` 来伪装成功；stamp 只在回读门禁通过后写。插件启动后重复执行应全部 already/pending=0，保证幂等。

### P1：消除产品层重复 pending

1. 若产品语义要求启动即清洗，将 `autoApplyOnStart` 的配置默认改为 true；否则保留 Apply-once，但 UI 明示“未应用”而不是错误。
2. `settleInstalledPatches()` 的 `skip:boot-no-host-write` 不应再把 pending 当作异常日志；启动预打已由宿主完成时，应读取回读结果并直接 `already-clean`。
3. 保持 `skipped/missing_file/off/na` 为 ready，不给 11 个条件项安排强制写 marker 的“修复”。
4. UI 同时展示 raw id 和合并行 id（例如 #87=[87,88]），避免把 49 展示行误解成只有 49 个原始 replacement。

## 验证

- `node scripts/check-40-and-hostfs.mjs`：18/18 PASS，覆盖 #40 rc.2、未知形状兜底、幂等与 hostFs 备份 rename。
- 影子副本只读重建：54 个目标均使用 `.dshpurge.bak`，得到 54 个原始 pending，经升级链合并为任务中的 49 个 pending 展示行。
- 未修改 dsh-purge、DSH 或 dshgo 源码，未重打 rootfs；只新增本诊断报告及 `.tmp` 影子诊断文件。


## 1.6.6 最终兼容结果

- 标准 preapply 使用完整、未修改的 dsh-purge 1.1.71 源码；真机回读 pending 53 -> 0。
- 非桌面兼容 ID 14,17,80,32,53,54,74,67,77,60,62 由包外 dsh-host-tools/runtime-skipped-compat.mjs 补真实行为或等效 marker，再由原 core.patchStatus() 回读为 applied。
- #62 的实际 deny→allow 改在 dsh-tools/lib/pipeline.js 与 lib/types/pipeline.js；入口 index.js 仅在实现回读后写原 marker，供原包状态回读。
- #71 梁神组件未安装时保持 missing_file；不创建空 preset、不写 stamp 冒充。Android 展示 skipped 目标为 1，低于 2。
- 桌面专用 #45/#83 在 web/Android 为 
a，不进入跳过展示。


## 1.6.7 agent-loop 启动修复

1.6.6 的 #67 兼容补丁把 marker 注释放在 if (...) 条件内部，注释掉 ) {，导致 gent-loop 报 SyntaxError: Unexpected identifier 'turnEnds'。安全模式读取同一 runtime 文件，因此同样无法启动。

1.6.7 启动前会：

1. 将损坏行修复为 if (...) { // [dsh-purge] guard undefined messages。
2. 对 gent-loop 和本轮所有改动的 JS 运行 
ode --check。
3. 语法仍失败时，依次恢复 .dshpurge-compat.bak、.dshpurge.bak，每次恢复后重新检查。
4. safe mode 也先解包当前 host-tools 并执行该修复，不再跳过。


## 1.6.8 safe 命令识别修复

1.6.7 的 host-tools 已能修复损坏文件，但 safe mode 的真实启动参数由 SafeMode.profileArg() 改写为 dsh --profile dsh-app-safe --from-default-profile web。1.6.7 的 preapply 检测只匹配连续的 dsh web，因此真机 safe 启动没有执行修复。

1.6.8 改为解析 dsh 命令参数中的独立 web，同时覆盖正常与 safe 两种真实形状；单元测试直接使用 SafeMode.profileArg(launch, safe = true) 的输出，不再使用手写模拟命令。

DeepSeek 官方账号登录依赖本机引擎的账号桥；引擎起不来时登录自然不可用。1.6.8 修复引擎启动后，正常模式会重新挂载账号桥。


## 1.6.9 启动快速路径

完整 preapply 只在状态指纹不匹配时运行：

- 指纹包含 dsh-host-tools 版本、随 APK 安装的系统包清单，以及所有 dsh-purge 目标文件的 SHA-256。
- 指纹命中时不加载 dsh-purge core、不重新应用补丁、不逐个启动 
ode --check，只复核文件哈希并写快速报告。
- 任一目标文件变化、host-tools 或系统包升级、上次完整结果失败，都会自动回到完整修复路径。
- 影子实测：完整路径约 2.06 秒，快速路径约 0.23 秒；修改 gent-loop 后会正确失效并完整重跑。

更新器同时改为询问所有元数据源并选择最新版本；「跳过这个版本」会立即重新检查，因此可直接跳过后续 hotfix。


## 1.6.10 hook/shell 与网页兼容

- profiles/web/node_modules 里已有但全局树没有的 dsh-hooks-claude-code、dsh-hooks-codex、dsh-tool-bash、dsh-tool-pwsh，现在会在全局 @deepseek-ai 建立别名并重新应用 #30/#31/#33/#64/#65。
- 使用官方 dsh-hooks-* 0.2.2-rc.5 包实测：#30/#31/#64/#65 与 #33 全部 applied，只有未安装的梁神 #71 保留 missing_file。
- 网页 index.html 在模块加载前注入 Promise.withResolvers polyfill，修复旧 WebView/浏览器报 Promise.withResolvers is not a function。
- polyfill 在删除原生 API 的 VM 中实测可用。
