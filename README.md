# 大肥鱼

大肥鱼是 Android 上的 DeepSeek Harness 客户端。它把本机引擎、对话、工作区、插件和远程主机放进一个 App，手机上可以直接跑，也可以连电脑上的 DSH。

## 下载

- 最新版：<https://github.com/cjosn/babywhale/releases/latest>
- 更新清单：<https://github.com/cjosn/babywhale/releases/latest/download/update.json>
- 常规手机用 `arm64` 包。

APK 的 SHA-256 在同一个 Release 的 `SHA256SUMS` 和 `update.json` 里。

## 功能

- 本机 PRoot 引擎，免 Root、免 Termux
- 对话、工作区、文件、终端、计划任务、子智能体
- 本机 / SSH / 远程主机切换
- 原生界面与网页界面
- 插件市场、原生插件、MCP、技能
- 手机语音输入、朗读、字幕、宠物
- App 内检查更新，直接安装新版本
- 系统级预装插件：`dsh-purge`、`turn-budget`、`GPT助手`、`ego-browser`、`dsh-browserd`

## GPT助手

`GPT助手` 默认开启，面向 GPT-6.1 Sol。它把 GPT 执行契约、CSGL 子模式和 dsh-purge 操作层组合在一起；只有模型路由的 `provider` 为 `gpt` 时才注入，国模继续使用标准模式或 dsh-purge 模式。preset 列表保留入口，但无需手动选择。

## dsh-purge 启动前预打

完整 `dsh-purge 1.1.71` 源码原样随 APK 分发。App 在 `exec dsh web` 前调用包外的 `dsh-host-tools`，复用同一份 `ALL_PATCHES/applyPatches` 预打，再运行运行时兼容补丁并用原 `core.patchStatus()` 逐项回读。

结果写入 `~/.dsh/dsh-purge/preapply.json` 和 `preapply.log`。`pending` 必须清零；非桌面的 skipped 也按兼容补丁补齐，条件不适用项才保留。详细状态与原因见 [docs/dsh-purge-pending-skipped.md](docs/dsh-purge-pending-skipped.md)。

## 本机 Chromium 浏览器

内置 `dsh-ego-browser` 系统插件（`ego_*` 结构化工具），驱动本机 Chromium：它自带 `runtime/ego-linux`，通过 CDP 管理浏览器，并在右侧栏提供实时画面与鼠标接管。

Chromium 由内置 `dsh-browserd`（`127.0.0.1:3099`）提供：`dsh-host-tools` 在每次启动引擎前幂等拉起该 sidecar，`ego-browser` 的 `chromePath` 指向它的 ARM64 Chromium。Chromium 缺失时由 `dsh-browserd/install.sh` 按需准备。边界与排障见 [docs/ego-browser.md](docs/ego-browser.md)。

## 构建

需要 Flutter、JDK 17、Android SDK 36 和 Node.js 24。

```bash
cd app
flutter pub get
flutter build apk --release --flavor arm64 --target-platform android-arm64
```

输出在 `app/build/app/outputs/flutter-apk/app-arm64-release.apk`。

## 来源

大肥鱼由 cjosn 维护，是 YG 的 DSH Go 的 fork。

## 许可

代码按 AGPL-3.0 发布，`sdk/` 和 `examples/` 为 MIT。第三方组件和素材的许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [ASSETS.md](ASSETS.md)。
