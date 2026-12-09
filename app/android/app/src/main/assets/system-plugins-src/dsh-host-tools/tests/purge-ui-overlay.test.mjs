// node --test app/android/app/src/main/assets/system-plugins-src/dsh-host-tools/tests/*.test.mjs
//
// 覆盖层回归：注入幂等、字节不变不写盘、备份可回滚、缺锚点只跳过不抛、
// 注入后两个文件仍能通过 node --check，以及 dsh-purge.zip 的 SHA-256 不变。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  BACKUP_SUFFIX,
  CLIENT_GUARD_BEGIN,
  CLIENT_GUARD_END,
  HELPER_BEGIN,
  HELPER_END,
  ROUTE_BEGIN,
  ROUTE_END,
  applyPurgeUiOverlay,
  injectClientGuard,
  injectIndexOverlay,
} from '../purge-ui-overlay.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const toolsRoot = join(here, '..')
const guardBlock = readFileSync(join(toolsRoot, 'purge-guard.snippet.js'), 'utf8').replace(/\r\n/g, '\n').trim()

// 与已安装 dsh-purge 1.1.71 相同的锚点形状（缩进与唯一性都照抄真实文件）。
const CLIENT_FIXTURE = [
  '\t\tfunction TabRowPurgeMount() {',
  '\t\t\treturn null;',
  '\t\t}',
  '',
  '',
  '\t\tfunction installRewindUi(ctx) {',
  '\t\t\trewindHost = ctx;',
  '\t\t}',
  '',
  '\t\tfunction apply(ctx) {',
  '\t\t\tctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-purge: dictionaries");',
  '\t\t}',
  '',
].join('\n')

const INDEX_FIXTURE = [
  'import fs from "node:fs";',
  '',
  'let webTreeReady = false;',
  '',
  'function installWebServer(ctx, cfg) {',
  '  ctx.inject(["webServer"], (host) => {',
  '    host.effect(() => {',
  '      const registerPluginRoute = (spec, label) => host.webServer.register(spec, label);',
  '      registerPluginRoute({',
  '        kind: "exact",',
  '        path: "/dsh-purge/status",',
  '        handler: async (request, response) => { sendJson(response, 200, { ok: true }); },',
  '      }, "dsh-purge: status");',
  '    });',
  '  });',
  '}',
  '',
  'function sendJson(response, status, payload) {',
  '  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });',
  '  response.end(JSON.stringify(payload));',
  '}',
  '',
].join('\n')

function fixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), 'purge-overlay-'))
  mkdirSync(join(root, 'lib'), { recursive: true })
  writeFileSync(join(root, 'client.js'), CLIENT_FIXTURE)
  writeFileSync(join(root, 'lib', 'index.js'), INDEX_FIXTURE)
  return root
}

function countOf(text, needle) {
  let n = 0
  let at = text.indexOf(needle)
  while (at >= 0) {
    n += 1
    at = text.indexOf(needle, at + needle.length)
  }
  return n
}

test('client guard：标记区唯一、apply 挂钩装上、二次注入幂等', () => {
  const first = injectClientGuard(CLIENT_FIXTURE, guardBlock)
  assert.equal(first.ok, true)
  assert.equal(countOf(first.text, CLIENT_GUARD_BEGIN), 1)
  assert.equal(countOf(first.text, CLIENT_GUARD_END), 1)
  assert.match(first.text, /function apply\(ctx\) \{\n\t\t\tinstallPurgeGuard\(ctx\);\n/)
  assert.ok(first.text.indexOf(CLIENT_GUARD_BEGIN) < first.text.indexOf('function installRewindUi(ctx) {'))

  const second = injectClientGuard(first.text, guardBlock)
  assert.equal(second.ok, true)
  assert.equal(second.text, first.text)
})

test('client guard：锚点缺失只返回原因，不抛', () => {
  const noAnchor = injectClientGuard('const x = 1\n', guardBlock)
  assert.equal(noAnchor.ok, false)
  assert.match(noAnchor.reason, /installRewindUi/)

  const noApply = injectClientGuard('\t\tfunction installRewindUi(ctx) {}\n', guardBlock)
  assert.equal(noApply.ok, false)
  assert.match(noApply.reason, /apply\(\)/)
})

test('index overlay：helper 与路由标记区唯一、二次注入幂等', () => {
  const first = injectIndexOverlay(INDEX_FIXTURE)
  assert.equal(first.ok, true)
  assert.equal(countOf(first.text, HELPER_BEGIN), 1)
  assert.equal(countOf(first.text, HELPER_END), 1)
  assert.equal(countOf(first.text, ROUTE_BEGIN), 1)
  assert.equal(countOf(first.text, ROUTE_END), 1)
  assert.match(first.text, /path: "\/dsh-purge\/selfheal"/)
  assert.match(first.text, /__dshPurgeOverlayTouchOwnClientBundle\(\)/)
  assert.ok(first.text.indexOf(HELPER_BEGIN) < first.text.indexOf('function installWebServer(ctx, cfg) {'))
  assert.ok(first.text.indexOf(ROUTE_BEGIN) < first.text.indexOf('path: "/dsh-purge/status"'))

  const second = injectIndexOverlay(first.text)
  assert.equal(second.ok, true)
  assert.equal(second.text, first.text)
})

test('index overlay：锚点缺失只返回原因，不抛', () => {
  assert.match(injectIndexOverlay('const x = 1\n').reason, /installWebServer/)
  const noRoute = injectIndexOverlay('function installWebServer(ctx, cfg) {}\n')
  assert.equal(noRoute.ok, false)
  assert.match(noRoute.reason, /\/dsh-purge\/status/)
})

test('applyPurgeUiOverlay：首次写入 + 备份，二次运行不写盘，产物仍可 node --check', () => {
  const root = fixtureRoot()
  try {
    const first = applyPurgeUiOverlay({ purgeRoot: root })
    assert.equal(first.error, '')
    assert.deepEqual(first.skipped, [])
    assert.equal(first.changed.length, 2)
    assert.ok(existsSync(join(root, `client.js${BACKUP_SUFFIX}`)))
    assert.ok(existsSync(join(root, 'lib', `index.js${BACKUP_SUFFIX}`)))
    assert.equal(readFileSync(join(root, `client.js${BACKUP_SUFFIX}`), 'utf8'), CLIENT_FIXTURE)

    const second = applyPurgeUiOverlay({ purgeRoot: root })
    assert.equal(second.error, '')
    assert.deepEqual(second.changed, [], '字节未变不得再写盘（client-hmr 会因 mtime 变化重载）')

    for (const file of [join(root, 'client.js'), join(root, 'lib', 'index.js')]) {
      const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
      assert.equal(check.status, 0, `${file}: ${check.stderr}`)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('applyPurgeUiOverlay：覆盖层被手工改坏后重跑会按覆盖层重写', () => {
  const root = fixtureRoot()
  try {
    applyPurgeUiOverlay({ purgeRoot: root })
    const clientPath = join(root, 'client.js')
    const broken = readFileSync(clientPath, 'utf8').replace(CLIENT_GUARD_BEGIN, '/* tampered */')
    writeFileSync(clientPath, broken)
    const again = applyPurgeUiOverlay({ purgeRoot: root })
    assert.deepEqual(again.changed, [clientPath])
    assert.equal(countOf(readFileSync(clientPath, 'utf8'), CLIENT_GUARD_BEGIN), 1)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('applyPurgeUiOverlay：文件缺失 / 锚点缺失只跳过，不抛', () => {
  const empty = mkdtempSync(join(tmpdir(), 'purge-overlay-empty-'))
  try {
    const report = applyPurgeUiOverlay({ purgeRoot: empty })
    assert.equal(report.error, '')
    assert.equal(report.skipped.length, 2)
    assert.deepEqual(report.skipped.map((row) => row.reason), ['file missing', 'file missing'])
    assert.deepEqual(report.changed, [])
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }
})

test('dsh-purge.zip 保持字节不变（SHA-256 a27b49d…）', { skip: !existsSync(zipPath()) }, () => {
  const digest = createHash('sha256').update(readFileSync(zipPath())).digest('hex')
  assert.equal(digest, 'a27b49d224d27a90780143292083b32e0b713b37544003389bfcca85472f290c')
})

function zipPath() {
  return join(toolsRoot, '..', '..', 'system-plugins', 'dsh-purge.zip')
}

test('真实已安装 dsh-purge（可选）：覆盖层无跳过', { skip: !process.env.DSH_PURGE_OVERLAY_ROOT }, () => {
  const report = applyPurgeUiOverlay()
  assert.equal(report.error, '')
  assert.deepEqual(report.skipped, [])
})
