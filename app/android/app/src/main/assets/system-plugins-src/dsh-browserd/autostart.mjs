// autostart.mjs — 让 DSH 每次启动时把本地浏览器服务带起来（幂等）
import { spawn } from 'node:child_process'
import { openSync, mkdirSync } from 'node:fs'

const PORT = Number(process.env.BROWSERD_PORT || 3099)
const ROOT = '/opt/dsh/node_modules/dsh-browserd'

async function alive() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/status`, { signal: AbortSignal.timeout(800) })
    return r.ok
  } catch {
    return false
  }
}

export async function ensureDaemon() {
  if (await alive()) return 'running'
  mkdirSync('/root/.cache/dsh-browserd', { recursive: true })
  const log = openSync('/root/.cache/dsh-browserd/browserd.log', 'a')
  const child = spawn(process.execPath, [`${ROOT}/server.mjs`], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, BROWSERD_PORT: String(PORT) },
  })
  child.unref()
  // 等端口可用，最多 10s
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250))
    if (await alive()) return `started pid=${child.pid}`
  }
  return 'spawned-but-not-ready'
}
