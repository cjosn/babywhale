import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import dns from 'node:dns'
dns.setDefaultResultOrder('ipv4first')
const url = process.argv[2]
const out = process.argv[3]
const res = await fetch(url, { signal: AbortSignal.timeout(600000) })
if (!res.ok) { console.error('HTTP', res.status); process.exit(1) }
console.error('size', res.headers.get('content-length'))
await pipeline(Readable.fromWeb(res.body), createWriteStream(out))
console.error('done', out)
