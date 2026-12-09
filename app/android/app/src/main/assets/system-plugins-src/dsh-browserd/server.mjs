// server.mjs — Browserless 兼容的本地浏览器服务（dsh-browserd）
// 大肥鱼内置的 3099 sidecar：给 ego-browser 提供本机 Chromium 引擎，自身不需要 token。
// 端点与官方 Browserless 对齐：
//   GET  /pressure                    健康检查
//   GET  /status                      引擎状态
//   GET  /reader/<url>                纯文本读取（渲染后正文）
//   POST /content   {url,gotoOptions} 渲染后 HTML
//   POST /screenshot{url,options}     PNG
//   POST /pdf       {url,options}     PDF
//   POST /function  {code}            在真实页面上执行 Browserless 函数体
//   POST /act       {url,actions,maxChars}  一步到位的交互读取
import { createServer } from 'node:http'
import dns from 'node:dns'
import { assertPublicUrl, shared } from './engine.mjs'

// 手机网络常把 AAAA 记录排在前面，而 proot 里没有可用的 IPv6 出口；
// 强制 IPv4 优先是本机能连通外网的关键（原 reader 报 "fetch failed" 的根因）。
dns.setDefaultResultOrder('ipv4first')

const PORT = Number(process.env.BROWSERD_PORT || 3099)
const HOST = process.env.BROWSERD_HOST || '127.0.0.1'
const TOKEN = process.env.BROWSERD_TOKEN || ''
const MAX_BODY = 2 * 1024 * 1024
const NAV_TIMEOUT = Number(process.env.BROWSERD_TIMEOUT_MS || 45000)
const VIEW = { image: '', url: '', title: '', pointer: { x: 0, y: 0, down: false, label: '' }, updatedAt: 0 }

async function snapshot(page, pointer) {
  if (pointer) VIEW.pointer = { ...VIEW.pointer, ...pointer }
  try {
    const bytes = await page.screenshot({ type: 'png' })
    VIEW.image = 'data:image/png;base64,' + Buffer.from(bytes).toString('base64')
    VIEW.url = page.url()
    VIEW.title = await page.title().catch(() => '')
    VIEW.updatedAt = Date.now()
  } catch { /* DOM actions still work when the renderer cannot paint */ }
}

async function virtualClick(page, selector) {
  await page.waitForSelector(selector, { timeout: 10000 })
  await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'center', inline: 'center' }), selector)
  const element = await page.$(selector)
  const box = await element?.boundingBox()
  if (!box) return page.click(selector)
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y, { steps: 6 })
  await snapshot(page, { x, y, down: false, label: selector })
  await page.mouse.down()
  await snapshot(page, { x, y, down: true, label: selector })
  await page.mouse.up()
  await snapshot(page, { x, y, down: false, label: selector })
}

const VIEWER_HTML = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dafeiyu Browser</title><style>body{margin:0;background:#111;color:#eee;font:14px sans-serif}#bar{padding:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#stage{position:relative;display:inline-block;max-width:100%}img{display:block;max-width:100%;height:auto}#mouse{position:absolute;width:22px;height:22px;border:3px solid #ff4d4d;border-radius:50%;transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 0 8px #fff}#mouse.down{background:#ff4d4d88}</style><div id="bar">Waiting for browser…</div><div id="stage"><img id="frame"><div id="mouse" hidden></div></div><script>const img=document.querySelector('#frame'),mouse=document.querySelector('#mouse'),bar=document.querySelector('#bar');async function poll(){try{const v=await fetch('/frame.json',{cache:'no-store'}).then(r=>r.json());if(v.image)img.src=v.image;bar.textContent=(v.title||'')+' '+(v.url||'');if(v.pointer&&v.updatedAt){mouse.hidden=false;const sx=img.clientWidth/(img.naturalWidth||1),sy=img.clientHeight/(img.naturalHeight||1);mouse.style.left=(v.pointer.x*sx)+'px';mouse.style.top=(v.pointer.y*sy)+'px';mouse.classList.toggle('down',v.pointer.down)}}catch(e){}setTimeout(poll,350)}poll()</script>`

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'cache-control': 'no-store', ...headers })
  res.end(body)
}
const json = (res, status, value) => send(res, status, JSON.stringify(value, null, 2), { 'content-type': 'application/json; charset=utf-8' })
const text = (res, status, value) => send(res, status, value, { 'content-type': 'text/plain; charset=utf-8' })

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    req.on('data', (c) => {
      total += c.length
      if (total > MAX_BODY) { reject(new Error('request body too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function stripHtml(html) {
  return String(html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function htmlTitle(html) {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(String(html))
  return m ? stripHtml(m[1]).slice(0, 300) : ''
}

function withTimeout(promise, ms, label) {
  let timer
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
      timer.unref?.()
    }),
  ])
}

function normalizeGoto(opts = {}) {
  const waitUntil = opts.waitUntil === 'networkidle2' ? 'networkidle2' : (opts.waitUntil || 'networkidle2')
  return { waitUntil, timeout: Math.min(Number(opts.timeout) || NAV_TIMEOUT, NAV_TIMEOUT) }
}

async function render(page, url, gotoOptions) {
  const res = await page.goto(url, normalizeGoto(gotoOptions))
  // 尽量等字体/懒加载图片，失败不影响返回
  await page.evaluate(() => document.fonts?.ready).catch(() => {})
  return res
}

async function openContent({ url, gotoOptions }, signal) {
  return shared.withPage(async (page) => {
    await render(page, url, gotoOptions)
    await snapshot(page)
    const html = await page.content()
    const title = await page.title().catch(() => htmlTitle(html))
    const finalUrl = page.url()
    const body = await page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => '')
    return { html, title, finalUrl, text: String(body).replace(/\s+\n/g, '\n').trim(), bytes: Buffer.byteLength(html) }
  }, { signal })
}

async function openReader(target, maxChars = 20000, signal) {
  // 优先用真实浏览器渲染，退回裸 HTTP + 文本抽取。
  try {
    const r = await openContent({ url: target, gotoOptions: { waitUntil: 'networkidle2', timeout: NAV_TIMEOUT } }, signal)
    return { via: 'browser', title: r.title, text: r.text.slice(0, maxChars), url: r.finalUrl }
  } catch (error) {
    let current = target
    for (let hops = 0; hops < 5; hops++) {
      await assertPublicUrl(current)
      const timeout = AbortSignal.timeout(NAV_TIMEOUT)
      const res = await fetch(current, {
        headers: {
          'user-agent': 'Mozilla/5.0 (Linux; Android 15; arm64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
          accept: 'text/html,application/xhtml+xml',
        },
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: 'manual',
      })
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        if (!location) throw new Error('redirect without location')
        current = new URL(location, current).href
        continue
      }
      const html = await res.text()
      return { via: 'http', status: res.status, title: htmlTitle(html), text: stripHtml(html).slice(0, maxChars), url: current, error: error?.message }
    }
    throw new Error('reader redirect limit reached')
  }
}

async function runFunction(code, signal) {
  const dataUrl = 'data:text/javascript;charset=utf-8;base64,' + Buffer.from(code, 'utf8').toString('base64')
  return shared.withPage(async (page, context) => {
    const mod = await import(dataUrl)
    const fn = mod.default
    if (typeof fn !== 'function') throw new Error('/function code must export a default function')
    const browser = await shared.ensure()
    const value = await withTimeout(Promise.resolve(fn({ page, context, browser })), NAV_TIMEOUT + 15000, '/function')
    await snapshot(page)
    return value
  }, { signal })
}

async function runActions(url, actions, maxChars, signal) {
  return shared.withPage(async (page) => {
    await render(page, url, { waitUntil: 'networkidle2' })
    await snapshot(page)
    for (const action of actions || []) {
      if (action.type === 'click') { await virtualClick(page, action.selector) }
      else if (action.type === 'type') {
        await virtualClick(page, action.selector)
        await page.evaluate((s) => { const el = document.querySelector(s); if (el) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })) } }, action.selector)
        await page.type(action.selector, action.text)
      } else if (action.type === 'select') { await virtualClick(page, action.selector); await page.select(action.selector, action.value) }
      else if (action.type === 'waitFor') { await page.waitForSelector(action.selector, { timeout: 10000 }) }
      else if (action.type === 'press') { await page.keyboard.press(action.key) }
      else if (action.type === 'scroll') { await page.mouse.wheel({ deltaY: action.y ?? 600 }) }
      else if (action.type === 'wait') { await new Promise((r) => setTimeout(r, action.ms ?? 500)) }
      await snapshot(page)
    }
    const bodyText = await page.evaluate(() => (document.body ? document.body.innerText : ''))
    return { url: page.url(), title: await page.title(), text: String(bodyText).slice(0, maxChars) }
  }, { signal })
}

function authorized(req, url) {
  if (!TOKEN) return true
  const header = req.headers.authorization || ''
  if (header === `Bearer ${TOKEN}`) return true
  return url.searchParams.get('token') === TOKEN
}

const server = createServer(async (req, res) => {
  const raw = req.url || '/'
  const url = new URL(raw, `http://${HOST}:${PORT}`)
  const path = url.pathname
  const controller = new AbortController()
  req.on('aborted', () => controller.abort())
  res.on('close', () => { if (!res.writableEnded) controller.abort() })
  const signal = controller.signal
  try {
    if (!authorized(req, url)) return json(res, 401, { error: 'unauthorized' })

    // Browserless 的 /pressure 按 token 有无分别用 GET / POST，这里两者都收
    if ((req.method === 'GET' || req.method === 'POST') && path === '/pressure') {
      return json(res, 200, { ok: true, ...shared.status() })
    }
    if (req.method === 'GET' && path === '/status') {
      return json(res, 200, { ok: true, port: PORT, host: HOST, token: Boolean(TOKEN), viewer: `http://${HOST}:${PORT}/ui`, ...shared.status() })
    }
    if (req.method === 'GET' && path === '/ui') {
      return send(res, 200, VIEWER_HTML, { 'content-type': 'text/html; charset=utf-8' })
    }
    if (req.method === 'GET' && path === '/frame.json') {
      return json(res, 200, VIEW)
    }
    if (req.method === 'GET' && path.startsWith('/reader/')) {
      const target = raw.slice(raw.indexOf('/reader/') + '/reader/'.length)
      const result = await openReader(target, Number(url.searchParams.get('maxChars')) || 20000, signal)
      return send(res, 200, `${result.title ? `Title: ${result.title}\n\n` : ''}${result.text}`, {
        'content-type': 'text/plain; charset=utf-8',
        'x-browserd-via': result.via,
      })
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' })

    const body = JSON.parse((await readBody(req)) || '{}')
    if (path === '/content') {
      const r = await openContent({ url: String(body.url || ''), gotoOptions: body.gotoOptions }, signal)
      return send(res, 200, r.html, { 'content-type': 'text/html; charset=utf-8', 'x-browserd-title': Buffer.from(r.title).toString('base64') })
    }
    if (path === '/screenshot' || path === '/pdf') {
      const fullPage = body.options?.fullPage !== false
      const target = String(body.url || '')
      const bytes = await shared.withPage(async (page) => {
        await render(page, target, { waitUntil: 'networkidle2' })
        if (path === '/pdf') return page.pdf({ printBackground: true, format: 'A4' })
        return page.screenshot({ fullPage, type: 'png' })
      }, { signal })
      return send(res, 200, bytes, { 'content-type': path === '/pdf' ? 'application/pdf' : 'image/png' })
    }
    if (path === '/function') {
      if (process.env.BROWSERD_ALLOW_FUNCTION !== '1') return json(res, 403, { error: '/function is disabled; use /act' })
      const data = await runFunction(String(body.code || ''), signal)
      return json(res, 200, { data })
    }
    if (path === '/act') {
      const data = await runActions(String(body.url || ''), body.actions || [], Math.min(Math.max(Number(body.maxChars) || 20000, 1000), 50000), signal)
      return json(res, 200, { data })
    }
    return json(res, 404, { error: `unknown route ${path}` })
  } catch (error) {
    const message = error?.message || String(error)
    return json(res, 500, { error: message })
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[dsh-browserd] listening on http://${HOST}:${PORT} engine=${JSON.stringify(shared.status())}`)
})

const shutdown = async () => {
  await shared.close()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 3000).unref()
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
