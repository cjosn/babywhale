# ego-browser

`dsh-ego-browser` 0.9.14 随 APK 作为系统插件分发：宿主侧提供 `ego_*` 结构化工具，客户端侧在右侧栏提供观察窗（实时画面、鼠标接管、下载捕获、人机验证提醒）。

## 接线

- 系统包：`/opt/dsh/node_modules/dsh-ego-browser`，同时解到 web profile 的 `node_modules`。
- 加载行：`system-plugins.patch.yml` 的 `- id: ego-browser / name: 'dsh-ego-browser'`。`name` 必须是包名——client-modules 扫描按最近的 manifest 名匹配 loader specifier，换成别名或 `file://` 会让宿主工具照常工作、但观察窗静默消失。
- 浏览器引擎：内置 `dsh-browserd`（`http://127.0.0.1:3099`）携带的 ARM64 Chromium，路径 `/root/.cache/dsh-browserd/chromium/chrome-linux/chrome`。
- 3099 sidecar：`dsh-host-tools/preapply.mjs` 在每次启动引擎前幂等拉起 `dsh-browserd/server.mjs`（已在线则跳过）。它不下载 Chromium。

## 配置

| 键 | 值 | 原因 |
| --- | --- | --- |
| `chromePath` | browserd 的 Chromium | 让 agent 浏览器用内置 3099 的引擎 |
| `chromeArgs` | `--no-sandbox` | PRoot 里引擎以 root 运行；设了 `chromePath` 就不走自带 wrapper，需要自己补 `--no-sandbox` |

无显示服务时 `resolveEgoEnv` 会自动置 `EGO_LINUX_HEADLESS=1`（`DISPLAY` 为空即判定 headless），PRoot 下不需要额外配置。

## 首次准备 Chromium

APK 不携带 589MB 的 Chromium。缺失时在引擎终端里跑一次：

```sh
bash /opt/dsh/node_modules/dsh-browserd/install.sh
```

## 排障

- `ego_doctor` 报告浏览器二进制：`(none found — set chromePath in settings …)` 即 Chromium 未安装或路径变了。
- 观察窗不出现但 `ego_*` 工具可用：检查加载行的 `name` 是否仍为包名。
- 侧栏无画面：观察窗走 `webServer` 的 `/api/ego/*` 路由，需要带 `dsh-auth-*` cookie 的同源请求。
