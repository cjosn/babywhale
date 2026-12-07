import { isIP } from 'node:net'

export const ACTION_TYPES = new Set(['click', 'type', 'wait', 'waitFor', 'press', 'select', 'scroll'])
export const MAX_ACTIONS = 20
export const MAX_URL_LENGTH = 2048
export const MAX_SELECTOR_LENGTH = 500
export const MAX_TEXT_LENGTH = 2000
export const MAX_WAIT_MS = 10000

export class BrowserInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'BrowserInputError'
  }
}

function privateIPv4(host) {
  const parts = host.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b] = parts
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  )
}

function privateIPv6(host) {
  const value = host.toLowerCase()
  if (value === '::' || value === '::1') return true
  if (value.startsWith('fc') || value.startsWith('fd')) return true
  if (value.startsWith('fe8') || value.startsWith('fe9') || value.startsWith('fea') || value.startsWith('feb')) return true
  if (value.startsWith('::ffff:')) return privateIPv4(value.slice(7))
  return false
}

/**
 * Reject target URLs that cannot be handled by a public cloud browser.
 * This is a literal-address policy; the browser service still resolves DNS on
 * its own network, so DNS rebinding remains a documented residual risk.
 */
export function validateTargetUrl(raw, { allowPrivateHosts = false } = {}) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new BrowserInputError('url is required')
  if (raw.length > MAX_URL_LENGTH) throw new BrowserInputError(`url exceeds ${MAX_URL_LENGTH} characters`)
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new BrowserInputError('url is not a valid absolute URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BrowserInputError('only http and https URLs are supported')
  }
  if (url.username || url.password) throw new BrowserInputError('credentials in the URL are not allowed')
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!allowPrivateHosts) {
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
      throw new BrowserInputError('private and local hosts are disabled')
    }
    const ipVersion = isIP(host)
    if ((ipVersion === 4 && privateIPv4(host)) || (ipVersion === 6 && privateIPv6(host))) {
      throw new BrowserInputError('private and link-local addresses are disabled')
    }
  }
  return url.toString()
}

export function validateActions(actions) {
  if (actions === undefined) return []
  if (!Array.isArray(actions)) throw new BrowserInputError('actions must be an array')
  if (actions.length > MAX_ACTIONS) throw new BrowserInputError(`at most ${MAX_ACTIONS} actions are allowed`)
  return actions.map((action, index) => {
    const where = `actions[${index}]`
    if (action === null || typeof action !== 'object' || Array.isArray(action)) {
      throw new BrowserInputError(`${where} must be an object`)
    }
    if (!ACTION_TYPES.has(action.type)) throw new BrowserInputError(`${where}.type is not supported`)
    const out = { type: action.type }
    if (action.type === 'wait') {
      const ms = action.ms ?? 500
      if (!Number.isInteger(ms) || ms < 0 || ms > MAX_WAIT_MS) {
        throw new BrowserInputError(`${where}.ms must be an integer from 0 to ${MAX_WAIT_MS}`)
      }
      out.ms = ms
      return out
    }
    if (action.type !== 'press' && action.type !== 'scroll') {
      if (typeof action.selector !== 'string' || action.selector.trim() === '') {
        throw new BrowserInputError(`${where}.selector is required`)
      }
      if (action.selector.length > MAX_SELECTOR_LENGTH) {
        throw new BrowserInputError(`${where}.selector exceeds ${MAX_SELECTOR_LENGTH} characters`)
      }
      out.selector = action.selector
    }
    if (action.type === 'type') {
      if (typeof action.text !== 'string') throw new BrowserInputError(`${where}.text is required`)
      if (action.text.length > MAX_TEXT_LENGTH) throw new BrowserInputError(`${where}.text exceeds ${MAX_TEXT_LENGTH} characters`)
      out.text = action.text
    }
    if (action.type === 'press') {
      if (typeof action.key !== 'string' || action.key.trim() === '') throw new BrowserInputError(`${where}.key is required`)
      out.key = action.key.slice(0, 64)
    }
    if (action.type === 'select') {
      if (typeof action.value !== 'string') throw new BrowserInputError(`${where}.value is required`)
      out.value = action.value.slice(0, MAX_TEXT_LENGTH)
    }
    if (action.type === 'scroll') {
      const y = action.y ?? 600
      if (!Number.isInteger(y) || Math.abs(y) > 20000) throw new BrowserInputError(`${where}.y must be an integer within ±20000`)
      out.y = y
    }
    return out
  })
}

export function normalizeEndpoint(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') throw new BrowserInputError('browser endpoint is not configured')
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new BrowserInputError('browser endpoint is not a valid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BrowserInputError('browser endpoint must be http or https')
  }
  url.search = ''
  url.hash = ''
  return url.toString().replace(/\/$/, '')
}

export function redactEndpoint(raw) {
  try {
    const url = new URL(raw)
    return `${url.origin}${url.pathname.replace(/\/$/, '')}`
  } catch {
    return '(invalid endpoint)'
  }
}

export function normalizeConfig(config = {}) {
  const token = config.token || process.env.BROWSERLESS_TOKEN || process.env.DSH_CLOUD_BROWSER_TOKEN || ''
  return {
    endpoint: config.endpoint || process.env.BROWSERLESS_URL || 'http://127.0.0.1:3099',
    token,
    tokenEnv: config.tokenEnv || 'BROWSERLESS_TOKEN',
    readerEndpoint: config.readerEndpoint || 'http://127.0.0.1:3099/reader',
    readerToken: config.readerToken || process.env.JINA_API_KEY || '',
    readerFallback: config.readerFallback !== false,
    allowPrivateHosts: config.allowPrivateHosts === true,
    timeoutMs: Number.isInteger(config.timeoutMs) && config.timeoutMs >= 5000 ? Math.min(config.timeoutMs, 120000) : 45000,
    maxBytes: Number.isInteger(config.maxBytes) && config.maxBytes >= 65536 ? Math.min(config.maxBytes, 8 * 1024 * 1024) : 2 * 1024 * 1024,
    maxChars: Number.isInteger(config.maxChars) && config.maxChars >= 1000 ? Math.min(config.maxChars, 50000) : 20000,
  }
}
