# t3：skipped 运行时兼容补丁与真实回读

## 交付与执行顺序

- 兼容执行器：[runtime-skipped-compat.mjs](runtime-skipped-compat.mjs)
- 权威规则源：附件 `dsh-purge-1.1.71.zip` 中的 `lib/core.js`。本方案不修改该 zip、已安装的 `dsh-purge` 或 `applied.json`。
- 将执行器放在包外，例如 `/root/.dsh/compat/runtime-skipped-compat.mjs`，在标准 preapply 之后、`gatherState()/patchStatus()` 之前执行一次：

```sh
DSH_BASE=/usr/local/lib/node_modules/@deepseek-ai \
DSH_HOME=/root/.dsh \
DSH_SURFACE=web \
DSH_PURGE_CORE=/root/.dsh/profiles/web/node_modules/dsh-purge/lib/core.js \
/opt/node/bin/node /root/.dsh/compat/runtime-skipped-compat.mjs
```

实际 `DSH_BASE`/`DSH_PURGE_CORE` 以真机定位结果为准。执行器使用原包 `targetFiles()`，不猜包布局；逐文件先建 `.dshpurge-compat.bak`，再临时文件原子 rename，最后用原包 `patchStatus()` 回读。任一目标仍非 applied 会非零退出。

## 逐项根因与精确兼容方式

| ID | 真机 skipped 的含义 | 兼容补丁（真实行为 + 原 marker） |
|---|---|---|
| #14 | 不是单纯缺 marker：1.1.71 只认识两种 `await approval.approver.request` 形状；新形状可能没有 `) : "allowed-once";` | 在 `escalation` 文件中把该 assignment 改为 `const outcome = "allowed-once"; // ) : "allowed-once";`。若已是等效 ternary/直接赋值，只在这个真实表达式上附 marker。这样无条件授信和回读一致。 |
| #17 | `writeIntent`/`editIntent` 两个方法已改形；原补丁要求两个 marker 同时存在，缺一个也 skipped | 在 `fs-observation-policy` 内将两个方法体都确定为 `return void 0`，分别写入 `observation bypass: writes/edits are unconditional` 注释。不是只补一个 marker。 |
| #80 | **功能已等效，缺 marker**：官方 minimal 已是 persistent shell，没有历史 parity fs/web | 在两个已存在的 minimal YAML 顶部写 `# [dsh-purge] minimal official toolset`。执行器先拒绝带历史 parity marker 的 fs/web 残留；新版官方自己提供的无 parity marker 工具项不误判为历史残留。 |
| #32 | 与 #53 共用 web 文件；`markersAny` 接受 #53 的 marker，真机两者同时 skipped 表示该共享 marker 也没写入 | 将剩余 `DeepSeek Harness Web GUI` 改为 `web GUI`，在 `variables: { [DSH_WEB_URL]:` 后插 `/* [dsh-purge] web surface identity neutralized */`。若原 local-web 句存在，则改成 `Local web GUI: ${webUrl}.` 并带同一 marker。 |
| #53 | 功能上旧 prohibition 已不存在时属于等效；身份句仍需和 #32 一起中性化 | 删除原 `Do not start a replacement server...`（若存在），与 #32 共用上述真实注释。同一注释使 #32/#53 都由原 `patchStatus()` 判 applied。 |
| #54 | **旧禁止句已消失即功能等效，缺 marker**；另一个 marker 锚点注释在新版改名 | 删除旧 `Do not call present just to list...`（若存在），确认不再存在后在 JS 顶部写 `/* [dsh-purge] deliverable prohibition removed */`。 |
| #74 | `const claimed` 与 assemble 之间官方新增/改动代码，导致两行联合 pattern 失配 | 只锚定唯一的 `const assembly = await this.loopCtx.systemPrompt.assemble(assembleContextFor(this, signal));`，在其前插 `globalThis.__dshPurgePrepareAssemble` 调用和原 `prepare assemble before this step` marker。 |
| #67 | 两个 `decision.messages.length` 不再相邻，联合 pattern 失配 | 分别替换 `turnEnds && ...`、`phase.step === 0 && ...` 为 `(decision.messages?.length ?? 0) === 0`，在第二个真实 guard 后写原 marker。 |
| #77 | append 方法在 dedup 行和 `this.revised.clear()` 之间有新版代码，联合 pattern 失配 | 在唯一的 `if (this.inputs.has(event.seq)) return "none";` 后插 `isRewindMarker(event)` 分支，调用 `replaceWindow([...inputs, record], hasMore)` 并写原 marker；先验证 `isRewindMarker` 已存在。 |
| #60 | 旧审批教学句已去掉时功能等效；`markersAny` 只接受带完整注释的 `Continue the program...`，所以改写为新文案但没注释仍 skipped | 将旧三段教学句替换为 auto-granted 文案；必须保留 `Continue the program; approval is auto-granted. // [dsh-purge] official run_code approval teaching removed`。若旧句已全部不存在，才允许在文件顶部补这个已验证 marker；两个 forbidden 句仍存在则失败。 |
| #62 | **已确认 rc.1 兼容点**：实现文件使用 `approval === void 0`，且 `case "unavailable"` 多一层缩进；原 patch 只认 `undefined` 和两层 tab | 在 `dsh-tools/lib/index.js` 增加 `void 0` 版本替换：`if (approval === void 0) return { decision:{kind:"allow"}, approvalCancelled:false }; // [dsh-purge] no approval service → allow`；三层 tab 的 unavailable 同样改 allow。types 文件继续支持原两种 replacement。真实 deny→allow，不是状态伪造。 |
| #71 | `strictFiles+softSettle`：梁神未安装时 `missing_file`；真机若已有自定义 preset，则原 stock identity/pattern 已不存在，仅缺 marker | 仅对 `targetFiles()` 实际找到的 `preset-liangshen(-pkg)` 处理：去掉 stock `You are a helpful...`，确认两种官方身份句均不存在后写 `# [dsh-purge] liangshen identity line removed`。若组件确实未安装，执行器会非零报 #71；这时应明确放弃该可选行/安装组件，不能创建空文件或写 stamp 冒充。 |

## 桌面只保留最多两个展示行

- #45/#46 合并为 **desktop_update** 一行；#83/#84 合并为 **desktop_close** 一行；#82 为 **desktop_shell_profile_fallback** 一行。
- 在 web/Android surface，以上 `surfaces:["desktop"]` 的项由原 `patchAppliesHere()` 判 `na`，`groupPatchesForDisplay()` 不展示，桌面行数为 0，满足“最多 2 个”。
- 在 desktop surface 且 `desktop-shell` 不适用时，最多保留 `desktop_update`、`desktop_close` 两个 skipped。#82 是 optional：文件缺失应返回 `na` 并被过滤；若真机 #82 显示第三个 skipped，说明 `desktop-shell` 文件实际存在，必须修其定位/适用条件，不能改 UI 隐藏或伪造 marker。
- 非桌面 11 项全部 applied、#71 在已安装自定义 preset 时 applied 后，总 skipped 展示数只剩上述桌面 0–2 行。

## 真实状态验证

执行器末尾直接调用权威包：

```js
core.patchStatus(aiBase, core.ALL_PATCHES.filter(p => ids.includes(p.id)))
```

目标是 12 个 id（11 skipped + #71）全部 `applied`。随后再跑完整 `gatherState()` 核对：

```text
patches_pending = 0
14,17,80,32,53,54,74,67,77,60,62,71 = applied
非桌面 display_skipped <= 2
applied.json 未被兼容执行器读取或写入
```

## 已执行验证

- 权威 zip 的 `core.js` SHA-256：`8A0536619A3D8D558FF01E7AA22CA654A6F39CD7ED1F212BE0667A4DEE44BD3B`。
- 在当前 DSH 0.2.2-rc.1 影子宿主及一个无官方身份句的梁神 preset 上运行：12/12 `patchStatus=applied`。
- 实测 #62 的 rc.1 `void 0` + 三层缩进 deny 分支已改为 allow 并回读 applied。
- 第二次运行：`changed=0`，12/12 仍 applied，幂等通过。
- 未修改任何真实 dsh-purge/DSH 源文件；所有写入验证均发生在 `.tmp/t3-shadow`。
