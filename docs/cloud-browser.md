# 云端浏览器 / Cloud browser

`cloud_browser` 是大肥鱼的内置工具，用来处理 `web_fetch` 抓不动的页面：JavaScript 渲染、反爬页、需要点击/输入的表单。工具在系统插件 `dsh-cloud-browser` 里注册，模型在工具清单中直接看到它。

## 工具协议

```json
{
  "name": "cloud_browser",
  "parameters": {
    "action": "open | act | screenshot | pdf | status",
    "url": "http(s) URL",
    "actions": [
      {"type": "click", "selector": "#submit"},
      {"type": "type", "selector": "#q", "text": "hello"},
      {"type": "waitFor", "selector": ".result"},
      {"type": "press", "key": "Enter"},
      {"type": "select", "selector": "select", "value": "cn"},
      {"type": "scroll", "y": 600},
      {"type": "wait", "ms": 500}
    ],
    "fullPage": true,
    "probe": false,
    "maxChars": 20000
  }
}
```

- `open`：用云端浏览器打开页面并返回渲染后的文本、标题。
- `act`：先打开页面，再按 `actions` 顺序点击/输入/选择/按键/滚动，最后返回页面文本；最多 20 步。
- `screenshot` / `pdf`：保存到工作区的 `browser-artifacts/`，返回相对路径和字节数。
- `status`：检查配置；`probe: true` 时额外请求一次服务健康状态。不会访问目标 URL。
- `maxChars`：返回文本上限，1000–50000，默认 20000。

## 配置

默认走 Browserless 兼容端点：

```yaml
- id: dsh-app-cloud-browser
  name: dsh-cloud-browser
  config:
    endpoint: https://chrome.browserless.io
    tokenEnv: BROWSERLESS_TOKEN
    # token: ...                  # 也可以直接写在这里
    readerEndpoint: https://r.jina.ai
    readerFallback: true
    allowPrivateHosts: false
    timeoutMs: 45000
    maxBytes: 2097152
```

环境变量：

- `BROWSERLESS_TOKEN`：Browserless token。
- `BROWSERLESS_URL`：自建 Browserless 地址。
- `JINA_API_KEY`：可选，文本阅读回退的 token。

没有 Browserless token 时：

- `open` 可退回 `readerEndpoint` 的文本阅读服务（默认 `https://r.jina.ai`），能读渲染后的正文。
- `act`、`screenshot`、`pdf` 会明确报错，不会假装执行。

## 检查与缺陷边界

`status` 是给模型和用户看的检查工具：

- 是否配置了 Browserless token
- 当前 endpoint（去掉 query，不回显 token）
- 是否配置 reader fallback
- `probe: true` 时的 HTTP 可达状态

已设的防线：

- 只允许 `http/https`，拒绝 URL 内嵌账号密码。
- 默认拒绝 localhost、`.local`、私网、链路本地和云元数据地址；自建内网测试可显式 `allowPrivateHosts: true`。
- URL 最长 2048；动作最多 20；选择器 500 字符；输入 2000 字符；等待最多 10 秒。
- 不执行模型提供的任意 JavaScript，只接受固定动作类型。
- 流式读取响应并硬上限 `maxBytes`（默认 2 MiB），避免把超大响应读进内存。
- 错误正文会替换 token；`status` 不返回 token。
- 超时由 `timeoutMs` 和工具调用 signal 共同约束。

仍存在的边界：

- 私网检查针对字面地址；云端浏览器自己的 DNS 解析不受本机控制，DNS rebinding 仍是残余风险。
- Browserless token 走 query（Browserless 的兼容协议），可能被上游代理记录；自建服务建议放在可信网络。
- 文本阅读回退会把目标 URL 发给阅读服务；不需要时设 `readerFallback: false`。
- `act` 依赖 Puppeteer 的选择器语义；复杂 SPA 的等待仍可能需要显式 `waitFor`。
