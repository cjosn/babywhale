# 本机 Chromium 浏览器 / Local browserd

`cloud_browser` 默认连接大肥鱼内置的 `dsh-browserd`：`http://127.0.0.1:3099`。这是本机 ARM64 Chromium + Puppeteer 的 Browserless 兼容服务，无需 Browserless 账号或 token。DSH 启动系统插件时会幂等拉起 sidecar。

## 工具协议

- `open {url, maxChars}`：真实 Chromium 渲染，返回标题、最终 URL、正文。
- `act {url, actions, maxChars}`：点击、输入、选择、按键、滚动，最多 20 步，然后返回正文。
- `screenshot {url, fullPage}`：保存 PNG 到 `browser-artifacts/`。
- `pdf {url}`：保存 PDF。
- `status {probe}`：检查 endpoint、服务和 viewer；不访问目标 URL。

动作：

```json
[
  {"type":"click","selector":"#submit"},
  {"type":"type","selector":"#q","text":"hello"},
  {"type":"waitFor","selector":".result"},
  {"type":"press","key":"Enter"},
  {"type":"select","selector":"select","value":"cn"},
  {"type":"scroll","y":600},
  {"type":"wait","ms":500}
]
```

## 侧栏与虚拟鼠标

`status.viewer` 固定为：

```text
http://127.0.0.1:3099/ui
```

在 DSH 侧栏浏览器打开这个地址即可看到最近页面、虚拟鼠标位置、按下状态和当前 URL。`act` 的 click/type/select 使用真实 `page.mouse.move/down/up`，不是只修改 DOM；`/ui` 每 350ms 读取 `/frame.json` 更新画面。

## Chromium 缺失时

APK 预置 browserd 服务和 Puppeteer 驱动（约 6MB zip），但不塞入约 589MB 的 Chromium 解压文件。已有 `/root/.cache/dsh-browserd/chromium` 的设备直接可用；缺失时在 App 终端执行一次：

```sh
bash /opt/dsh/node_modules/dsh-browserd/install.sh
```

安装器准备运行库并下载 ARM64 Chromium，然后启动 3099。没有 Chromium 时 `/status` 返回 `engine:none`、`chrome:""`，不会要求 token。

## 检查与边界

- 仅 http/https；URL 不允许内嵌账号密码。
- 默认拒绝 localhost、`.local`、私网、链路本地和云元数据地址；内网测试才设置 `allowPrivateHosts:true`。
- URL 2048、动作 20、选择器 500、输入 2000、等待 10 秒。
- 不执行模型传入的任意 JavaScript；`act` 只接受固定动作。
- 工具串行执行，避免虚拟鼠标互相抢页面。
- sidecar 只监听 127.0.0.1；若改成外部地址才需要 `BROWSERD_TOKEN`。
- 响应有超时和字节上限，错误会脱敏 token。
- 这是无头 Chromium；`/ui` 是最近帧和鼠标可视化，不是完整远程桌面。下载、系统证书、复杂 DRM 与桌面 Chrome 仍有差异。
