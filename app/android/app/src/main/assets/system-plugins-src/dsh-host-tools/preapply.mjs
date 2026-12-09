import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const AI_BASE = process.env.DSH_PURGE_AI_BASE || '/opt/dsh/node_modules/@deepseek-ai'
const HOME = process.env.DSH_HOME || '/root/.dsh'
const OUT_DIR = `${HOME}/dsh-purge`
const OUT = `${OUT_DIR}/preapply.json`
const STATE = `${OUT_DIR}/preapply.state.json`
const SYSTEM_MARKER = process.env.DSH_SYSTEM_MARKER || '/opt/dsh/.dsh-system-plugins.json'
const TOOLS_VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
const COMPAT_REQUIRED = [14, 17, 80, 32, 53, 54, 74, 67, 77, 60, 62]

mkdirSync(OUT_DIR, { recursive: true })

function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n')
  renameSync(tmp, file)
}

function readText(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function systemPackages() {
  return readText(SYSTEM_MARKER).trim()
}

function fastState() {
  try {
    const state = JSON.parse(readText(STATE))
    if (state?.schema !== 1 || state.ok !== true || state.toolsVersion !== TOOLS_VERSION) return null
    if (state.systemPackages !== systemPackages()) return null
    const files = state.files
    if (!files || typeof files !== 'object' || Object.keys(files).length === 0) return null
    for (const [file, digest] of Object.entries(files)) {
      if (!existsSync(file) || sha256(file) !== digest) return null
    }
    return state
  } catch {
    return null
  }
}

function tally(status) {
  const result = { applied: 0, pending: 0, skipped: 0, na: 0, other: 0 }
  for (const value of Object.values(status)) {
    if (value === 'applied') result.applied++
    else if (value === 'pending') result.pending++
    else if (value === 'skipped' || value === 'missing_file') result.skipped++
    else if (value === 'na') result.na++
    else result.other++
  }
  return result
}

function syntaxError(file) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  return result.status === 0 ? '' : (result.stderr || result.stdout || 'syntax check failed').trim()
}

function restore(file, suffix) {
  try {
    writeFileSync(file, readFileSync(`${file}${suffix}`))
    return true
  } catch {
    return false
  }
}

async function fullRun() {
  const core = await import('../dsh-purge/lib/core.js')
  const { ALL_PATCHES, applyPatches, patchStatus, targetFiles } = core
  const startedAt = new Date().toISOString()
  const before = await patchStatus(AI_BASE, ALL_PATCHES)
  const pendingIds = ALL_PATCHES
    .filter((patch) => before[patch.id] === 'pending' || before[patch.id] === 'unmatched')
    .map((patch) => patch.id)
  let applyReport = []
  let thrown = ''
  let compatError = ''
  if (pendingIds.length) {
    try {
      applyReport = await applyPatches(AI_BASE, ALL_PATCHES)
    } catch (error) {
      thrown = error?.stack || String(error)
    }
  }

  // dsh-purge stays byte-for-byte unchanged. The compatibility pass edits only
  // DSH runtime targets and is read back by the original core.patchStatus().
  let compatModule = null
  try {
    process.env.DSH_BASE = AI_BASE
    process.env.DSH_HOME = HOME
    process.env.DSH_PURGE_CORE = fileURLToPath(new URL('../dsh-purge/lib/core.js', import.meta.url))
    compatModule = await import(new URL('./runtime-skipped-compat.mjs', import.meta.url))
  } catch (error) {
    compatError = error?.stack || String(error)
  }

  // 包外覆盖层：把面板自愈（页面 guard + POST /dsh-purge/selfheal + touchOwnClientBundle
  // + 恢复条）幂等注入已安装的 dsh-purge。dsh-purge.zip 本身从不改写。APK 同时解包
  // 全局与 web profile 两份，两个加载候选都必须注入。
  let overlay = { purgeRoots: [], targets: [], changed: [], skipped: [], error: '' }
  try {
    const { applyPurgeUiOverlay } = await import(new URL('./purge-ui-overlay.mjs', import.meta.url))
    const roots = [
      '/opt/dsh/node_modules/dsh-purge',
      join(HOME, 'profiles', 'web', 'node_modules', 'dsh-purge'),
    ]
    for (const purgeRoot of roots) {
      const one = applyPurgeUiOverlay({ purgeRoot })
      overlay.purgeRoots.push(purgeRoot)
      overlay.targets.push(...one.targets)
      overlay.changed.push(...one.changed)
      overlay.skipped.push(...one.skipped)
      if (one.error) {
        overlay.error = one.error
        break
      }
    }
  } catch (error) {
    overlay.error = error?.stack || String(error)
  }
  if (overlay.error) compatError = `purge-ui overlay failed: ${overlay.error}`

  const changedFiles = new Set([
    join(AI_BASE, 'dsh-agent-loop', 'lib', 'index.js'),
    ...applyReport.map((row) => row.path),
    ...(compatModule?.changed ?? []),
    ...overlay.changed,
  ].filter((file) => typeof file === 'string' && file.endsWith('.js')))
  const syntax = []
  const restored = []
  for (const file of changedFiles) {
    let error = syntaxError(file)
    if (!error) continue
    const original = { file, error }
    for (const suffix of ['.dshpurge-hosttools.bak', '.dshpurge-compat.bak', '.dshpurge.bak']) {
      if (!restore(file, suffix)) continue
      restored.push({ file, from: suffix })
      error = syntaxError(file)
      if (!error) break
    }
    if (error) {
      original.error = error
      syntax.push(original)
    }
  }
  if (syntax.length) compatError = `syntax check failed: ${JSON.stringify(syntax)}`

  const after = await patchStatus(AI_BASE, ALL_PATCHES)
  const files = targetFiles(AI_BASE, HOME)
  const liangshenInstalled = ['preset-liangshen', 'preset-liangshen-pkg'].some((key) => {
    const value = files[key]
    return Array.isArray(value) ? value.length > 0 : Boolean(value)
  })
  const remaining = ALL_PATCHES
    .filter((patch) => after[patch.id] === 'pending' || after[patch.id] === 'unmatched')
    .map((patch) => ({ patch_id: patch.id, name: patch.name, status: after[patch.id] }))
  const skipped = ALL_PATCHES
    .filter((patch) => after[patch.id] === 'skipped' || after[patch.id] === 'missing_file')
    .map((patch) => ({ patch_id: patch.id, name: patch.name, status: after[patch.id] }))
  const compatNotApplied = COMPAT_REQUIRED.filter((id) => after[id] !== 'applied')
  const liangshenOk = !liangshenInstalled || after[71] === 'applied'
  const failed = applyReport.filter((row) => ['failed', 'error', 'unmatched'].includes(row.status))
  const ok = remaining.length === 0 && failed.length === 0 && !thrown && !compatError && compatNotApplied.length === 0 && liangshenOk

  const tracked = new Set()
  for (const value of Object.values(files)) {
    for (const file of Array.isArray(value) ? value : value ? [value] : []) if (existsSync(file)) tracked.add(file)
  }
  for (const file of compatModule?.changed ?? []) if (existsSync(file)) tracked.add(file)
  for (const row of compatModule?.skipped ?? []) if (row?.fp && existsSync(row.fp)) tracked.add(row.fp)
  // 覆盖层的两个目标必须进指纹：dsh-purge 换版或被改动时 fast path 失效，重新注入。
  for (const file of overlay.targets) if (existsSync(file)) tracked.add(file)
  tracked.add(join(AI_BASE, 'dsh-agent-loop', 'lib', 'index.js'))
  const report = {
    ok,
    fastPath: false,
    startedAt,
    finishedAt: new Date().toISOString(),
    aiBase: AI_BASE,
    before: tally(before),
    requested: pendingIds,
    after: tally(after),
    remaining,
    skipped,
    compat: { required: COMPAT_REQUIRED, notApplied: compatNotApplied, liangshenInstalled, liangshenOk, error: compatError },
    overlay: { purgeRoots: overlay.purgeRoots, targets: overlay.targets, changed: overlay.changed, skipped: overlay.skipped },
    syntax,
    restored,
    failed,
    error: thrown,
    note: 'compat markers are read back by the original dsh-purge core; applied.json is never written here',
  }
  if (ok) {
    writeJson(STATE, {
      schema: 1,
      ok: true,
      toolsVersion: TOOLS_VERSION,
      systemPackages: systemPackages(),
      fullRunAt: report.finishedAt,
      files: Object.fromEntries([...tracked].sort().map((file) => [file, sha256(file)])),
      report,
    })
  } else {
    try { renameSync(STATE, `${STATE}.invalid`) } catch { /* no earlier state */ }
  }
  return report
}

const state = fastState()
let report
if (state) {
  report = {
    ...state.report,
    fastPath: true,
    checkedAt: new Date().toISOString(),
    syntax: [],
    restored: [],
  }
} else {
  try {
    report = await fullRun()
  } catch (error) {
    // Diagnostics/patch maintenance must never abort the engine launch or skip the
    // 3099 sidecar below. Keep the failure in the report and continue.
    report = {
      ok: false,
      fastPath: false,
      error: error?.stack || String(error),
      before: {},
      after: {},
      remaining: [],
      skipped: [],
      compat: { notApplied: [] },
      overlay: { changed: [], skipped: [] },
      failed: [],
    }
  }
}
writeJson(OUT, report)

// Out-of-package timing layer: every system plugin's apply() prints start/elapsed on engine
// stdout, so a cold start's per-plugin cost is readable from the diagnostics bundle.
let timing = { changed: [], skipped: [] }
try {
  const { applyTimingOverlay } = await import(new URL('./plugin-timing-overlay.mjs', import.meta.url))
  timing = applyTimingOverlay({
    roots: ['/opt/dsh/node_modules', join(HOME, 'profiles', 'web', 'node_modules')],
  })
} catch (error) {
  timing = { changed: [], skipped: [], error: String(error?.message || error) }
}

// The built-in 3099 browser sidecar has no plugin row any more: bring it up here, before
// the engine launches, so ego-browser finds a live endpoint. Never blocks the launch.
// The sidecar goes up first: a Chromium unpack must never be able to take 3099 down.
let browserd = 'skipped'
let chromium = 'skipped'
try {
  const { ensureBrowserd } = await import(new URL('./browserd-autostart.mjs', import.meta.url))
  browserd = await ensureBrowserd()
} catch (error) {
  browserd = `failed: ${error?.message || error}`
}
try {
  const { ensureChromium } = await import(new URL('./chromium-install.mjs', import.meta.url))
  chromium = ensureChromium()
} catch (error) {
  chromium = `failed: ${error?.message || error}`
}
console.log(JSON.stringify({
  ok: report.ok,
  fastPath: report.fastPath,
  before: report.before,
  after: report.after,
  remaining: report.remaining,
  skipped: report.skipped,
  compatNotApplied: report.compat?.notApplied ?? [],
  overlayChanged: report.overlay?.changed ?? [],
  overlaySkipped: report.overlay?.skipped ?? [],
  failed: report.failed?.length ?? 0,
  timingChanged: timing.changed?.length ?? 0,
  timingSkipped: timing.skipped ?? [],
  chromium,
  browserd,
  report: OUT,
}))
// Never fail the engine launch because maintenance/diagnostics reported a problem. The
// caller already appends engine output to preapply.log; 3099 and Chromium steps above have
// run by this point and their own failures are reported individually.
