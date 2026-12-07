# dsh-browserd

大肥鱼内置的本机 ARM64 Chromium sidecar，给 `cloud_browser` 提供免 token 的 Browserless 兼容协议。

- 服务：`http://127.0.0.1:3099`
- 系统包：`/opt/dsh/node_modules/dsh-browserd`
- Chromium：`/root/.cache/dsh-browserd/chromium/chrome-linux/chrome`
- 自动启动：`dsh-cloud-browser` apply 时调用 `autostart.mjs`
- 侧栏画面：`http://127.0.0.1:3099/ui`
- 帧和虚拟鼠标：`/frame.json`

路由：`/pressure`、`/status`、`/reader/<url>`、`/content`、`/act`、`/function`、`/screenshot`、`/pdf`、`/ui`。

Chromium 未安装时执行：

```sh
bash /opt/dsh/node_modules/dsh-browserd/install.sh
```

APK 不携带 589MB 的 Chromium 解压文件；安装器按需下载 ARM64 构建。服务默认只监听 127.0.0.1，不需要 token。
