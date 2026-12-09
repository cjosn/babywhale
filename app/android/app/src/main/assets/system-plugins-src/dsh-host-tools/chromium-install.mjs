// chromium-install.mjs — unpack a pre-staged Chromium archive into the 3099 sidecar cache.
//
// The sidecar never downloads: `dsh-browserd/install.sh` stays the on-demand installer.
// This only consumes an archive the operator already put on the phone (`/sdcard` is bound
// into the guest), so a phone without network still gets a working engine.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { inflateRawSync } from 'node:zlib'

const CACHE = '/root/.cache/dsh-browserd/chromium'
const CHROME = `${CACHE}/chrome-linux/chrome`
const SOURCES = ['/sdcard/Download/chromium-linux-arm64.zip']

function findEndOfCentralDirectory(buffer) {
  for (let at = buffer.length - 22; at >= 0; at--) {
    if (buffer.readUInt32LE(at) === 0x06054b50) return at
  }
  return -1
}

/** Minimal deflate ZIP reader: no external tool, no network, mode bits preserved. */
export function extract(buffer, destination) {
  const eocd = findEndOfCentralDirectory(buffer)
  if (eocd < 0) throw new Error('not a zip archive')
  const count = buffer.readUInt16LE(eocd + 10)
  let at = buffer.readUInt32LE(eocd + 16)
  for (let index = 0; index < count; index++) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('corrupt central directory')
    const method = buffer.readUInt16LE(at + 10)
    const compressedSize = buffer.readUInt32LE(at + 20)
    const nameLength = buffer.readUInt16LE(at + 28)
    const extraLength = buffer.readUInt16LE(at + 30)
    const commentLength = buffer.readUInt16LE(at + 32)
    const mode = buffer.readUInt32LE(at + 38) >>> 16
    const local = buffer.readUInt32LE(at + 42)
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength)
    at += 46 + nameLength + extraLength + commentLength
    if (compressedSize === 0xffffffff || local === 0xffffffff) throw new Error('zip64 archives are not supported')
    if (name.endsWith('/')) {
      mkdirSync(join(destination, name), { recursive: true })
      continue
    }
    if (buffer.readUInt32LE(local) !== 0x04034b50) throw new Error(`corrupt entry ${name}`)
    const dataStart = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28)
    const raw = buffer.subarray(dataStart, dataStart + compressedSize)
    const bytes = method === 0 ? raw : inflateRawSync(raw)
    const target = join(destination, name)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
    if (mode) chmodSync(target, mode & 0o777)
  }
}

export function ensureChromium() {
  if (existsSync(CHROME)) return 'present'
  const archive = SOURCES.find((path) => existsSync(path))
  if (!archive) return 'unavailable'
  mkdirSync(CACHE, { recursive: true })
  // A full Chromium archive inflates to hundreds of MB: never hold it in this process's
  // heap (the engine's node runs with a capped old-space and a crash here would take the
  // 3099 sidecar down with it). Use the system unzip; the in-process reader is only for
  // small archives.
  try {
    execFileSync('unzip', ['-q', '-o', archive, '-d', CACHE], { stdio: 'ignore' })
  } catch (error) {
    if (statSync(archive).size > 64 * 1024 * 1024) return `unzip unavailable: ${error?.message || error}`
    try {
      extract(readFileSync(archive), CACHE)
    } catch (inner) {
      return `unpack failed: ${inner?.message || inner}`
    }
  }
  if (!existsSync(CHROME)) return 'archive has no chrome-linux/chrome'
  try {
    // A Windows-built archive carries no Unix mode bits, so the launchers need them here.
    const bin = `${CACHE}/chrome-linux`
    for (const name of readdirSync(bin)) {
      const target = join(bin, name)
      if (statSync(target).isFile() && name.startsWith('chrome')) chmodSync(target, 0o755)
    }
  } catch { /* the archive's own mode bits already applied */ }
  return `unpacked ${statSync(CHROME).size} bytes from ${archive}`
}
