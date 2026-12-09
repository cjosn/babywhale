// engine.mjs — 本地无头 Chromium 引擎（puppeteer-core 驱动，兼容 proot/Android）
// 之所以用 puppeteer 而非 playwright：Browserless 的 /function 代码里用的是
// waitUntil: 'networkidle2'、page.mouse.wheel({deltaY}) 这类 puppeteer 语义，
// 直接执行才能与 Browserless 兼容协议的调用方 100% 兼容。
import { mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

const CHROMIUM_DIR = process.env.BROWSERD_CHROME_DIR || '/root/.cache/dsh-browserd/chromium'
const EXE_CANDIDATES = [
  join(CHROMIUM_DIR, 'chrome-linux', 'chrome'),
  join(CHROMIUM_DIR, 'chrome-linux-arm64', 'chrome'),
  join(CHROMIUM_DIR, 'chrome-headless-shell-linux64', 'headless_shell'),
  process.env.BROWSERD_CHROME_BIN || '',
].filter(Boolean)

export function resolveChrome() {
  for (const p of EXE_CANDIDATES) if (p && existsSync(p)) return p
  for (const p of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']) {
    if (existsSync(p)) return p
  }
  return ''
}

const LAUNCH_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
  '--disable-software-rasterizer',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-features=Translate,BackForwardCache,AcceptCHFrame',
  '--font-render-hinting=none',
  '--hide-scrollbars',
  '--mute-audio',
]

function privateIPv4(ip) {
  const p = ip.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b, c] = p
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) || a >= 224
}

function privateAddress(ip) {
  const family = isIP(ip)
  if (family === 4) return privateIPv4(ip)
  if (family !== 6) return true
  const value = ip.toLowerCase()
  if (value === '::' || value === '::1' || value.startsWith('fc') || value.startsWith('fd') ||
      value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb')) return true
  return value.startsWith('::ffff:') && privateIPv4(value.slice(7))
}

export async function assertPublicUrl(raw) {
  const url = new URL(raw)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('only http(s) targets are allowed')
  if (url.username || url.password) throw new Error('URL credentials are not allowed')
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new Error('private/local targets are disabled')
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true })
  if (!addresses.length || addresses.some(({ address }) => privateAddress(address))) throw new Error('private or link-local targets are disabled')
  return url
}

export class Browser {
  constructor({ idleMs = 120000, timeoutMs = 45000 } = {}) {
    this.idleMs = idleMs
    this.timeoutMs = timeoutMs
    this.browser = null
    this.launching = null
    this.idleTimer = null
    this.lastError = ''
    this.queue = Promise.resolve()
    this.active = 0
  }

  status() {
    return {
      engine: this.browser?.connected ? 'chromium' : 'none',
      chrome: resolveChrome(),
      alive: Boolean(this.browser?.connected),
      lastError: this.lastError,
    }
  }

  async ensure() {
    if (this.browser?.connected) return this.browser
    if (this.launching) return this.launching
    this.launching = this.#launch().finally(() => { this.launching = null })
    return this.launching
  }

  async #launch() {
    const executablePath = resolveChrome()
    if (!executablePath) {
      this.lastError = 'chromium binary not found (run install.sh)'
      throw new Error(this.lastError)
    }
    const puppeteer = await import('puppeteer-core')
    // 每次启动用独立 profile，避免上一次残留的 SingletonLock 把启动顶掉
    const profileDir = join('/root/.cache/dsh-browserd/run', `p-${process.pid}-${Date.now()}`)
    await mkdir(profileDir, { recursive: true })
    this.profileDir = profileDir
    const browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: LAUNCH_ARGS,
      timeout: this.timeoutMs,
      protocolTimeout: Math.max(this.timeoutMs * 2, 120000),
      userDataDir: profileDir,
      env: { ...process.env, HOME: '/root' },
    })
    browser.on('disconnected', () => {
      if (this.browser === browser) this.browser = null
    })
    this.browser = browser
    this.lastError = ''
    this.#armIdle()
    return browser
  }

  #armIdle() {
    clearTimeout(this.idleTimer)
    if (this.active > 0) return
    this.idleTimer = setTimeout(() => this.close().catch(() => {}), this.idleMs)
    this.idleTimer.unref?.()
  }

  async close() {
    const b = this.browser
    this.browser = null
    if (b) await b.close().catch(() => {})
    const dir = this.profileDir
    this.profileDir = null
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
  }

  /** 串行执行一次会话，callback(page, context)。 */
  withPage(fn, opts = {}) {
    const run = async () => {
      this.active++
      clearTimeout(this.idleTimer)
      try {
        if (opts.signal?.aborted) throw new Error('browser request cancelled')
        const browser = await this.ensure()
        let context
        try {
          context = await browser.createBrowserContext()
        } catch {
          context = browser.defaultBrowserContext()
        }
        const page = await context.newPage()
        const cancel = () => {
          void page.close().catch(() => {})
          if (typeof context.close === 'function') void context.close().catch(() => {})
        }
        opts.signal?.addEventListener('abort', cancel, { once: true })
        if (process.env.BROWSERD_ALLOW_PRIVATE !== '1') {
          await page.setRequestInterception(true)
          page.on('request', async (request) => {
            try {
              const target = request.url()
              if (target.startsWith('data:') || target.startsWith('blob:') || target === 'about:blank') {
                await request.continue()
                return
              }
              await assertPublicUrl(target)
              await request.continue()
            } catch {
              try { await request.abort('blockedbyclient') } catch { /* already handled */ }
            }
          })
        }
        page.setDefaultTimeout(opts.timeout || this.timeoutMs)
        page.setDefaultNavigationTimeout(opts.timeout || this.timeoutMs)
        if (opts.viewport !== false) {
          await page.setViewport(opts.viewport || { width: 1280, height: 900, deviceScaleFactor: 1 }).catch(() => {})
        }
        await page.setUserAgent(opts.userAgent || 'Mozilla/5.0 (Linux; Android 15; arm64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36').catch(() => {})
        try {
          return await fn(page, context)
        } finally {
          opts.signal?.removeEventListener('abort', cancel)
          await page.close().catch(() => {})
          if (typeof context.close === 'function') await context.close().catch(() => {})
        }
      } finally {
        this.active--
        this.#armIdle()
      }
    }
    const result = this.queue.then(run, run)
    this.queue = result.catch(() => {})
    return result
  }
}

export const shared = new Browser({
  idleMs: Number(process.env.BROWSERD_IDLE_MS || 120000),
  timeoutMs: Number(process.env.BROWSERD_TIMEOUT_MS || 45000),
})
