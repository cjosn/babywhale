// purge-ui-overlay.mjs — 包外运行时覆盖层：dsh-purge 面板自愈。
//
// dsh-purge.zip 保持字节不变（SHA-256 a27b49d…）。面板偶发消失的自愈逻辑
// （页面 guard + POST /dsh-purge/selfheal + touchOwnClientBundle + 恢复条）
// 在 preapply 阶段幂等注入到**已安装**的 dsh-purge：
//
//   <purgeRoot>/client.js      页面 guard（标记区 __DSH_PURGE_GUARD_BEGIN/END__）
//   <purgeRoot>/lib/index.js   服务端 selfheal（helper + 路由两个标记区）
//
// 注入只在字节真的变化时写盘：client-hmr 按 mtime/ctime/size 轮询，
// 一次无意义写盘就会触发页面内 tearDown + re-import。
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const CLIENT_GUARD_BEGIN = '/* __DSH_PURGE_GUARD_BEGIN__ */'
export const CLIENT_GUARD_END = '/* __DSH_PURGE_GUARD_END__ */'
export const HELPER_BEGIN = '/* __DSH_PURGE_HOSTTOOLS_HELPER_BEGIN__ */'
export const HELPER_END = '/* __DSH_PURGE_HOSTTOOLS_HELPER_END__ */'
export const ROUTE_BEGIN = '/* __DSH_PURGE_HOSTTOOLS_ROUTE_BEGIN__ */'
export const ROUTE_END = '/* __DSH_PURGE_HOSTTOOLS_ROUTE_END__ */'
export const BACKUP_SUFFIX = '.dshpurge-hosttools.bak'

const CLIENT_ANCHOR = '\t\tfunction installRewindUi(ctx) {'
const APPLY_HEAD = '\t\tfunction apply(ctx) {\n'
const APPLY_HOOK = '\t\t\tinstallPurgeGuard(ctx);\n'
const INDEX_ANCHOR = 'function installWebServer(ctx, cfg) {'
const STATUS_ROUTE = 'path: "/dsh-purge/status"'
const ROUTE_ANCHOR = 'registerPluginRoute({'

const HELPER_BLOCK = `${HELPER_BEGIN}
import { fileURLToPath as __dshPurgeOverlayFileURLToPath } from "node:url";

let __dshPurgeOverlayLastSelfhealAt = 0;
const __DSH_PURGE_OVERLAY_MIN_INTERVAL_MS = 3000;

function __dshPurgeOverlayOwnClientBundlePath() {
  return __dshPurgeOverlayFileURLToPath(new URL("../client.js", import.meta.url));
}

/**
 * 只 bump 本插件自己的 client.js mtime，不改字节。
 * client-hmr 每 500ms 按 mtime/ctime/size 轮询，变化就 rebuilt(id) → 发 rebuilt + graph 帧，
 * 页面重新 import 被拆掉的模块。不需要重启引擎，也不需要重载页面。
 */
function __dshPurgeOverlayTouchOwnClientBundle(now = Date.now()) {
  const filePath = __dshPurgeOverlayOwnClientBundlePath();
  if (now - __dshPurgeOverlayLastSelfhealAt < __DSH_PURGE_OVERLAY_MIN_INTERVAL_MS) {
    return { touched: false, throttled: true, path: filePath };
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return { touched: false, reason: "missing", path: filePath };
  }
  if (!stat.isFile() || stat.size <= 0) {
    return { touched: false, reason: "empty", path: filePath };
  }
  __dshPurgeOverlayLastSelfhealAt = now;
  fs.utimesSync(filePath, new Date(now), new Date(now));
  return { touched: true, path: filePath, size: stat.size, mtimeMs: now };
}
${HELPER_END}`

const ROUTE_BLOCK = `${ROUTE_BEGIN}
      registerPluginRoute({
        kind: "exact",
        path: "/dsh-purge/selfheal",
        handler: async (request, response) => {
          if (request.method !== "POST") {
            response.writeHead(405, { allow: "POST" });
            response.end();
            return;
          }
          try {
            sendJson(response, 200, { ok: true, ...__dshPurgeOverlayTouchOwnClientBundle() });
          } catch (e) {
            sendJson(response, 500, { ok: false, error: String(e) });
          }
        },
      }, "dsh-purge: selfheal");
      ${ROUTE_END}`

function readGuardBlock() {
  return readFileSync(new URL('./purge-guard.snippet.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').trim()
}

/** 标记区已存在则整段替换（覆盖层是唯一来源），否则返回 null。 */
function replaceRegion(text, begin, end, block) {
  const i = text.indexOf(begin)
  const j = text.indexOf(end)
  if (i < 0 || j < 0 || j < i) return null
  return text.slice(0, i) + block + text.slice(j + end.length)
}

/** 页面 guard：标记区替换 / 首次插入 + apply() 挂钩。 */
export function injectClientGuard(text, guardBlock) {
  let next = replaceRegion(text, CLIENT_GUARD_BEGIN, CLIENT_GUARD_END, guardBlock)
  if (next === null) {
    if (!text.includes(CLIENT_ANCHOR)) return { ok: false, reason: 'client anchor missing: installRewindUi' }
    next = text.replace(CLIENT_ANCHOR, guardBlock + '\n\n' + CLIENT_ANCHOR)
  }
  if (!next.includes('installPurgeGuard(ctx);')) {
    if (!next.includes(APPLY_HEAD)) return { ok: false, reason: 'client anchor missing: apply()' }
    next = next.replace(APPLY_HEAD, APPLY_HEAD + APPLY_HOOK)
  }
  return { ok: true, text: next }
}

/** 服务端 selfheal：helper 标记区 + 路由标记区。 */
export function injectIndexOverlay(text) {
  let next = replaceRegion(text, HELPER_BEGIN, HELPER_END, HELPER_BLOCK)
  if (next === null) {
    if (!text.includes(INDEX_ANCHOR)) return { ok: false, reason: 'index anchor missing: installWebServer' }
    next = text.replace(INDEX_ANCHOR, HELPER_BLOCK + '\n\n' + INDEX_ANCHOR)
  }
  const routed = replaceRegion(next, ROUTE_BEGIN, ROUTE_END, ROUTE_BLOCK)
  if (routed !== null) {
    next = routed
  } else {
    const statusAt = next.indexOf(STATUS_ROUTE)
    if (statusAt < 0) return { ok: false, reason: 'index anchor missing: /dsh-purge/status route' }
    const anchorAt = next.lastIndexOf(ROUTE_ANCHOR, statusAt)
    if (anchorAt < 0) return { ok: false, reason: 'index anchor missing: registerPluginRoute' }
    next = next.slice(0, anchorAt) + ROUTE_BLOCK + '\n      ' + next.slice(anchorAt)
  }
  return { ok: true, text: next }
}

function writeIfChanged(file, text) {
  const next = Buffer.from(text, 'utf8')
  let current = null
  try { current = readFileSync(file) } catch { /* 新文件 */ }
  if (current && current.equals(next)) return false
  const backup = `${file}${BACKUP_SUFFIX}`
  if (!existsSync(backup)) {
    try { writeFileSync(backup, current ?? next) } catch { /* 备份失败不挡注入 */ }
  }
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, next)
  renameSync(tmp, file)
  return true
}

/**
 * 对已安装的 dsh-purge 幂等注入自愈覆盖层。
 * @param {{ purgeRoot?: string, guardBlock?: string }} [options]
 * @returns {{ purgeRoot: string, targets: string[], changed: string[], skipped: {fp: string, reason: string}[], error: string }}
 */
export function applyPurgeUiOverlay(options = {}) {
  const purgeRoot = options.purgeRoot || process.env.DSH_PURGE_OVERLAY_ROOT || '/opt/dsh/node_modules/dsh-purge'
  const guardBlock = options.guardBlock || readGuardBlock()
  const clientPath = join(purgeRoot, 'client.js')
  const indexPath = join(purgeRoot, 'lib', 'index.js')
  const report = { purgeRoot, targets: [clientPath, indexPath], changed: [], skipped: [], error: '' }

  const plan = [
    { fp: clientPath, inject: (text) => injectClientGuard(text, guardBlock) },
    { fp: indexPath, inject: (text) => injectIndexOverlay(text) },
  ]
  for (const { fp, inject } of plan) {
    try {
      if (!existsSync(fp) || !statSync(fp).isFile()) {
        report.skipped.push({ fp, reason: 'file missing' })
        continue
      }
      const result = inject(readFileSync(fp, 'utf8').replace(/\r\n/g, '\n'))
      if (!result.ok) {
        report.skipped.push({ fp, reason: result.reason })
        continue
      }
      if (writeIfChanged(fp, result.text)) report.changed.push(fp)
    } catch (error) {
      report.error = error?.stack || String(error)
      break
    }
  }
  return report
}
