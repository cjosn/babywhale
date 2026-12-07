import { mkdir, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  BrowserInputError,
  normalizeConfig,
  normalizeEndpoint,
  redactEndpoint,
  validateActions,
  validateTargetUrl,
} from './policy.js'

export const name = 'dsh-cloud-browser'
export const inject = ['tools']

const TOOL_NAME = 'cloud_browser'
const ARTIFACT_DIR = 'browser-artifacts'

function outputText(value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

function maxCharsFor(args, config) {
  const requested = args.maxChars
  if (!Number.isInteger(requested)) return config.maxChars
  return Math.min(Math.max(requested, 1000), 50000, config.maxChars)
}

function stripHtml(html, maxChars) {
  const withoutNoise = html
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
  return withoutNoise.slice(0, maxChars)
}

function htmlTitle(html) {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return match ? stripHtml(match[1], 500) : ''
}

function readerTitle(text) {
  const match = /^Title:\s*(.+)$/m.exec(text)
  return match ? match[1].trim().slice(0, 500) : ''
}

function abortSignal(exec, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs)
  return exec?.signal ? AbortSignal.any([exec.signal, timeout]) : timeout
}

async function readBody(response, maxBytes) {
  const reader = response.body?.getReader()
  if (!reader) return Buffer.alloc(0)
  const chunks = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      try { await reader.cancel() } catch { /* already closed */ }
      throw new Error(`browser response exceeds ${maxBytes} bytes`)
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks, total)
}

function redact(text, token) {
  return token ? String(text).split(token).join('[redacted]') : String(text)
}

function safeErrorBody(bytes, token) {
  return redact(bytes.toString('utf8', 0, Math.min(bytes.length, 400)), token).replace(/\s+/g, ' ').trim()
}

async function request(config, method, path, body, exec) {
  const endpoint = normalizeEndpoint(config.endpoint)
  const url = new URL(endpoint + path)
  if (config.token) url.searchParams.set('token', config.token)
  let response
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: abortSignal(exec, config.timeoutMs),
    })
  } catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') throw new Error('cloud browser request timed out')
    throw new Error(`cloud browser request failed: ${error?.message ?? String(error)}`)
  }
  const bytes = await readBody(response, config.maxBytes)
  if (!response.ok) {
    throw new Error(`cloud browser HTTP ${response.status}: ${safeErrorBody(bytes, config.token)}`)
  }
  return { response, bytes }
}

async function readJson(config, method, path, body, exec) {
  const { bytes } = await request(config, method, path, body, exec)
  const text = bytes.toString('utf8')
  try {
    return { json: JSON.parse(text), text }
  } catch {
    throw new Error(`cloud browser returned non-JSON data: ${redact(text, config.token).slice(0, 300)}`)
  }
}

function browserlessConfigured(config) {
  const endpoint = new URL(normalizeEndpoint(config.endpoint))
  return Boolean(config.token) || endpoint.hostname !== 'chrome.browserless.io'
}

function browserlessBody(config, path, body, exec) {
  if (path !== '/pressure' && !config.token && new URL(normalizeEndpoint(config.endpoint)).hostname === 'chrome.browserless.io') {
    throw new Error('Browserless token is missing: set BROWSERLESS_TOKEN or the plugin token')
  }
  return request(config, config.token && path === '/pressure' ? 'GET' : 'POST', path, body, exec)
}

function functionCode(url, actions, maxChars) {
  return `export default async function ({ page }) {
  const maxChars = ${JSON.stringify(maxChars)};
  await page.goto(${JSON.stringify(url)}, { waitUntil: 'networkidle2', timeout: ${JSON.stringify(45000)} });
  const actions = ${JSON.stringify(actions)};
  for (const action of actions) {
    if (action.type === 'click') {
      await page.waitForSelector(action.selector, { timeout: 10000 });
      await page.click(action.selector);
    } else if (action.type === 'type') {
      await page.waitForSelector(action.selector, { timeout: 10000 });
      await page.click(action.selector);
      await page.evaluate((selector) => {
        const element = document.querySelector(selector);
        if (element) {
          element.value = '';
          element.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }, action.selector);
      await page.type(action.selector, action.text);
    } else if (action.type === 'select') {
      await page.waitForSelector(action.selector, { timeout: 10000 });
      await page.select(action.selector, action.value);
    } else if (action.type === 'waitFor') {
      await page.waitForSelector(action.selector, { timeout: 10000 });
    } else if (action.type === 'press') {
      await page.keyboard.press(action.key);
    } else if (action.type === 'scroll') {
      await page.mouse.wheel({ deltaY: action.y });
    } else if (action.type === 'wait') {
      await new Promise((resolve) => setTimeout(resolve, action.ms));
    }
  }
  const text = await page.evaluate(() => document.body ? document.body.innerText : '');
  return { title: await page.title(), url: page.url(), text: String(text).slice(0, maxChars) };
}`
}

async function readerOpen(config, target, maxChars, exec) {
  if (!config.readerEndpoint) {
    if (!config.token && new URL(normalizeEndpoint(config.endpoint)).hostname === 'chrome.browserless.io') {
      throw new Error('Browserless token is missing: set BROWSERLESS_TOKEN, the plugin token, or a readerEndpoint')
    }
    throw new Error('no reader endpoint configured and Browserless is unavailable')
  }
  const readerUrl = config.readerEndpoint.replace(/\/$/, '') + '/' + target
  let response
  try {
    response = await fetch(readerUrl, {
      headers: config.readerToken ? { authorization: `Bearer ${config.readerToken}` } : {},
      signal: abortSignal(exec, config.timeoutMs),
    })
  } catch (error) {
    throw new Error(`cloud reader request failed: ${error?.message ?? String(error)}`)
  }
  const bytes = await readBody(response, config.maxBytes)
  if (!response.ok) throw new Error(`cloud reader HTTP ${response.status}: ${safeErrorBody(bytes, config.readerToken)}`)
  const text = bytes.toString('utf8').slice(0, maxChars)
  return { ok: true, action: 'open', via: 'reader', url: target, title: readerTitle(text), status: response.status, text }
}

async function open(config, args, exec) {
  const target = validateTargetUrl(args.url, { allowPrivateHosts: config.allowPrivateHosts })
  const maxChars = maxCharsFor(args, config)
  if (browserlessConfigured(config)) {
    try {
      const { bytes } = await browserlessBody(config, '/content', {
        url: target,
        gotoOptions: { waitUntil: 'networkidle2', timeout: 45000 },
      }, exec)
      const html = bytes.toString('utf8')
      return { ok: true, action: 'open', via: 'browserd', url: target, title: htmlTitle(html), text: stripHtml(html, maxChars), bytes: bytes.length }
    } catch (error) {
      if (!config.readerFallback || !config.readerEndpoint) throw error
    }
  }
  return readerOpen(config, target, maxChars, exec)
}

async function act(config, args, exec) {
  if (!browserlessConfigured(config)) {
    throw new Error('cloud browser interaction requires Browserless: set BROWSERLESS_TOKEN or a self-hosted endpoint')
  }
  const target = validateTargetUrl(args.url, { allowPrivateHosts: config.allowPrivateHosts })
  const actions = validateActions(args.actions)
  const maxChars = maxCharsFor(args, config)
  const { json } = await readJson(config, 'POST', '/act', { url: target, actions, maxChars }, exec)
  const value = json?.data ?? json
  if (value === null || typeof value !== 'object') throw new Error('cloud browser /function returned no page result')
  return {
    ok: true,
    action: 'act',
    via: 'browserd',
    url: String(value.url ?? target),
    title: String(value.title ?? ''),
    text: String(value.text ?? '').slice(0, maxChars),
    actions: actions.length,
  }
}

async function artifact(config, args, exec, kind) {
  if (!browserlessConfigured(config)) {
    throw new Error(`cloud browser ${kind} requires Browserless: set BROWSERLESS_TOKEN or a self-hosted endpoint`)
  }
  const target = validateTargetUrl(args.url, { allowPrivateHosts: config.allowPrivateHosts })
  const fullPage = args.fullPage !== false
  const { bytes, response } = await browserlessBody(config, `/${kind}`, {
    url: target,
    options: { fullPage },
  }, exec)
  const extension = kind === 'pdf' ? 'pdf' : (response.headers.get('content-type')?.includes('jpeg') ? 'jpg' : 'png')
  const dir = resolve(process.cwd(), ARTIFACT_DIR)
  await mkdir(dir, { recursive: true })
  const file = join(dir, `${kind}-${Date.now()}.${extension}`)
  await writeFile(file, bytes)
  return {
    ok: true,
    action: kind,
    via: 'browserd',
    url: target,
    bytes: bytes.length,
    contentType: response.headers.get('content-type') ?? '',
    artifact: relative(process.cwd(), file),
  }
}

async function status(config, args, exec) {
  const result = {
    ok: true,
    action: 'status',
    endpoint: redactEndpoint(config.endpoint),
    viewer: redactEndpoint(config.endpoint) + '/ui',
    tokenRequired: false,
    browserlessConfigured: browserlessConfigured(config),
    tokenConfigured: Boolean(config.token),
    tokenEnv: config.tokenEnv,
    readerConfigured: Boolean(config.readerEndpoint),
    readerFallback: config.readerFallback,
    allowPrivateHosts: config.allowPrivateHosts,
    reachable: null,
  }
  if (args.probe === true) {
    try {
      const { response } = await browserlessBody(config, '/pressure', undefined, exec)
      result.reachable = response.ok
      result.probeStatus = response.status
    } catch (error) {
      result.reachable = false
      result.message = error?.message ?? String(error)
    }
  }
  return result
}

export function createTool(config = {}) {
  const normalized = normalizeConfig(config)
  return defineTool({
    name: TOOL_NAME,
    description:
      'Built-in local Chromium browser via 127.0.0.1:3099; no token or cloud account is required. ' +
      'Actions: open (rendered text), act (virtual mouse click/type/select/press/scroll then read), screenshot, pdf, status. ' +
      'status returns a viewer URL for the sidebar live page and virtual mouse. Target URLs are http(s) only; private/local addresses are blocked by default.',
    parameters: {
      action: {
        type: 'string',
        enum: ['open', 'act', 'screenshot', 'pdf', 'status'],
        required: true,
        description: 'What to do. status checks configuration without visiting a target.',
      },
      url: { type: 'string', description: 'Target http(s) URL for open/act/screenshot/pdf.' },
      actions: {
        type: 'array',
        description: 'For act: up to 20 steps, each with type click/type/wait/waitFor/press/select/scroll.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            type: { type: 'string', required: true, enum: ['click', 'type', 'wait', 'waitFor', 'press', 'select', 'scroll'] },
            selector: { type: 'string' },
            text: { type: 'string' },
            value: { type: 'string' },
            key: { type: 'string' },
            ms: { type: 'integer' },
            y: { type: 'integer' },
          },
        },
      },
      fullPage: { type: 'boolean', description: 'For screenshot/pdf: capture the full page. Default true.' },
      probe: { type: 'boolean', description: 'For status: make a lightweight reachability request.' },
      maxChars: { type: 'integer', description: 'Maximum returned page text, 1000-50000. Default 20000.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          action: { type: 'string', required: true },
          via: { type: 'string' },
          url: { type: 'string' },
          title: { type: 'string' },
          text: { type: 'string' },
          status: { type: 'integer' },
          bytes: { type: 'integer' },
          artifact: { type: 'string' },
          actions: { type: 'integer' },
          endpoint: { type: 'string' },
          viewer: { type: 'string' },
          tokenRequired: { type: 'boolean' },
          browserlessConfigured: { type: 'boolean' },
          tokenConfigured: { type: 'boolean' },
          tokenEnv: { type: 'string' },
          readerConfigured: { type: 'boolean' },
          readerFallback: { type: 'boolean' },
          allowPrivateHosts: { type: 'boolean' },
          reachable: { oneOf: [{ type: 'boolean' }, { type: 'null' }] },
          probeStatus: { type: 'integer' },
          message: { type: 'string' },
        },
      },
      render: (_args, value) => outputText(value),
    },
    timeoutMs: normalized.timeoutMs + 5000,
    isConcurrencySafe: () => false,
    execute: async (args, exec) => {
      if (args.action === 'status') return status(normalized, args, exec)
      if (args.action === 'open') return open(normalized, args, exec)
      if (args.action === 'act') return act(normalized, args, exec)
      if (args.action === 'screenshot' || args.action === 'pdf') return artifact(normalized, args, exec, args.action)
      throw new BrowserInputError('unsupported action')
    },
  })
}

export async function apply(ctx, config = {}) {
  try {
    const daemon = await import('file:///opt/dsh/node_modules/dsh-browserd/autostart.mjs')
    await daemon.ensureDaemon()
  } catch (error) {
    try { console.warn(`[dsh-cloud-browser] local browserd start: ${error?.message || error}`) } catch { /* ignore */ }
  }
  const tool = createTool(config)
  ctx.tools.register(tool)
  return () => {
    try {
      ctx.tools.unregister?.(TOOL_NAME)
    } catch { /* best effort */ }
  }
}
