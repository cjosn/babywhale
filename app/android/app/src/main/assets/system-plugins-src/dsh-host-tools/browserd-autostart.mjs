// browserd-autostart.mjs — keep the built-in 3099 browser sidecar up (idempotent).
//
// `dsh-cloud-browser` used to start it from its own apply(); that plugin is gone,
// so the host brings the sidecar up here, before the engine launches. This never
// downloads Chromium: `dsh-browserd/install.sh` stays the one on-demand installer.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync } from 'node:fs'

const ROOT = '/opt/dsh/node_modules/dsh-browserd'
const PORT = Number(process.env.BROWSERD_PORT || 3099)
const LOG_DIR = '/root/.cache/dsh-browserd'

async function alive() {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/status`, { signal: AbortSignal.timeout(800) })
    return response.ok
  } catch {
    return false
  }
}

export async function ensureBrowserd() {
  if (!existsSync(`${ROOT}/server.mjs`) || !existsSync(`${ROOT}/node_modules/puppeteer-core`)) return 'unavailable'
  if (await alive()) return 'running'
  mkdirSync(LOG_DIR, { recursive: true })
  const log = openSync(`${LOG_DIR}/browserd.log`, 'a')
  const child = spawn(process.execPath, [`${ROOT}/server.mjs`], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, BROWSERD_PORT: String(PORT) },
  })
  child.unref()
  return `started pid=${child.pid}`
}
