import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALL_PATCHES, applyPatches, patchStatus, targetFiles } from '../dsh-purge/lib/core.js'

const AI_BASE = process.env.DSH_PURGE_AI_BASE || '/opt/dsh/node_modules/@deepseek-ai'
const HOME = process.env.DSH_HOME || '/root/.dsh'
const OUT_DIR = `${HOME}/dsh-purge`
const OUT = `${OUT_DIR}/preapply.json`
const COMPAT_REQUIRED = [14, 17, 80, 32, 53, 54, 74, 67, 77, 60, 62]

mkdirSync(OUT_DIR, { recursive: true })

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

function writeReport(report) {
  const tmp = `${OUT}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(report, null, 2) + '\n')
  renameSync(tmp, OUT)
}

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

const changedFiles = new Set([
  join(AI_BASE, 'dsh-agent-loop', 'lib', 'index.js'),
  ...applyReport.map((row) => row.path),
  ...(compatModule?.changed ?? []),
].filter((file) => typeof file === 'string' && file.endsWith('.js')))
const syntax = []
const restored = []
for (const file of changedFiles) {
  let error = syntaxError(file)
  if (!error) continue
  const original = { file, error }
  for (const suffix of ['.dshpurge-compat.bak', '.dshpurge.bak']) {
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
const report = {
  ok: remaining.length === 0 && failed.length === 0 && !thrown && !compatError && compatNotApplied.length === 0 && liangshenOk,
  startedAt,
  finishedAt: new Date().toISOString(),
  aiBase: AI_BASE,
  before: tally(before),
  requested: pendingIds,
  after: tally(after),
  remaining,
  skipped,
  compat: { required: COMPAT_REQUIRED, notApplied: compatNotApplied, liangshenInstalled, liangshenOk, error: compatError },
  syntax,
  restored,
  failed,
  error: thrown,
  note: 'compat markers are read back by the original dsh-purge core; applied.json is never written here',
}
writeReport(report)
console.log(JSON.stringify({
  ok: report.ok,
  before: report.before,
  after: report.after,
  remaining,
  skipped,
  compatNotApplied,
  failed: failed.length,
  report: OUT,
}))
if (!report.ok) process.exitCode = 2
