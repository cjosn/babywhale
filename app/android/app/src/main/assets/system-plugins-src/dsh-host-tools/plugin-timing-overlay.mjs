// plugin-timing-overlay.mjs — out-of-package apply() timing for system plugins.
//
// The shipped zips are never edited. This rewrites only the installed entry files in place
// (marker-guarded, `.dshtiming.bak` kept, `node --check` verified, restored on failure) so
// every plugin `apply()` prints a start line and an elapsed-ms end line on engine stdout.
// Module evaluation markers are deliberately not injected: they changed plugin source shape
// and made preapply fail before the 3099 sidecar could start.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BEGIN = '// __DSH_TIMING_BEGIN__'
const END = '// __DSH_TIMING_END__'

const TARGETS = [
  { pkg: 'dsh-purge', file: 'lib/index.js', id: 'dsh-purge' },
  { pkg: 'dsh-purge', file: 'lib/redteam/index.js', id: 'dsh-purge/redteam' },
  { pkg: 'dsh-purge', file: 'lib/redteam/store.js', id: 'dsh-purge/redteam/store' },
  { pkg: 'dsh-purge', file: 'lib/redteam/ui.js', id: 'dsh-purge/redteam/ui' },
  { pkg: 'turn-budget', file: 'lib/index.js', id: 'turn-budget' },
  { pkg: 'dsh-gpt-assistant', file: 'lib/index.js', id: 'dsh-gpt-assistant' },
  { pkg: 'dsh-ego-browser', file: 'lib/index.js', id: 'dsh-ego-browser', local: true },
]

const helper = (id, orig) => `${BEGIN}
function __dshTimedApply_${id.replace(/[^a-z0-9]/gi, '_')}(...args) {
	const started = performance.now()
	console.log('[dsh-timing] ${id} apply start')
	const done = () => console.log('[dsh-timing] ${id} apply end ' + (performance.now() - started).toFixed(0) + 'ms')
	try {
		const out = ${orig}(...args)
		if (out && typeof out.then === 'function') return out.finally(done)
		done()
		return out
	} catch (error) {
		done()
		throw error
	}
}
${END}
`

function syntaxError(file) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  return result.status === 0 ? '' : (result.stderr || result.stdout || 'syntax check failed').trim()
}

function transform(text, id, local) {
  const name = '__dshApplyOrig'
  if (local) {
    const declarations = text.match(/\nfunction apply\(([^)]*)\)\s*\{/g) ?? []
    if (declarations.length !== 1) return null
    const renamed = text.replace(/\nfunction apply\(([^)]*)\)\s*\{/, `\nfunction ${name}($1) {`)
    const at = renamed.lastIndexOf('\nexport {')
    if (at < 0) return null
    const wrapper = `${helper(id, name)}function apply(...args) { return __dshTimedApply_${id.replace(/[^a-z0-9]/gi, '_')}(...args) }\n`
    return `${renamed.slice(0, at)}\n${wrapper}${renamed.slice(at)}`
  }
  const match = text.match(/export\s+(async\s+)?function\s+apply\s*\(([^)]*)\)\s*\{/)
  if (!match) return null
  const renamed = text.replace(/export\s+(async\s+)?function\s+apply\s*\(([^)]*)\)\s*\{/, `${match[1] ?? ''}function ${name}($2) {`)
  return `${renamed}\n${helper(id, name)}export function apply(...args) { return __dshTimedApply_${id.replace(/[^a-z0-9]/gi, '_')}(...args) }\n`
}

export function applyTimingOverlay({ roots }) {
  const result = { targets: [], changed: [], skipped: [], error: '' }
  for (const root of roots) {
    for (const target of TARGETS) {
      const file = join(root, target.pkg, target.file)
      if (!existsSync(file)) {
        result.skipped.push({ file, reason: 'missing' })
        continue
      }
      result.targets.push(file)
      const text = readFileSync(file, 'utf8')
      if (text.includes(BEGIN)) continue
      const next = transform(text, target.id, target.local === true)
      if (next === null) {
        result.skipped.push({ file, reason: 'no apply declaration' })
        continue
      }
      const backup = `${file}.dshtiming.bak`
      if (!existsSync(backup)) writeFileSync(backup, text)
      writeFileSync(file, next)
      const error = syntaxError(file)
      if (error) {
        writeFileSync(file, text)
        result.skipped.push({ file, reason: `restored: ${error.slice(0, 200)}` })
        continue
      }
      result.changed.push(file)
    }
  }
  return result
}
