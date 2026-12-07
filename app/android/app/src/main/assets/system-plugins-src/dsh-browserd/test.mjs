import assert from 'node:assert/strict'
import { assertPublicUrl, resolveChrome } from './engine.mjs'

await assert.rejects(() => assertPublicUrl('file:///etc/passwd'), /http/)
await assert.rejects(() => assertPublicUrl('http://127.0.0.1/'), /private/)
await assert.rejects(() => assertPublicUrl('http://169.254.169.254/latest/meta-data'), /private/)
await assert.rejects(() => assertPublicUrl('http://[::1]/'), /private/)
await assert.rejects(() => assertPublicUrl('http://user:pass@example.com/'), /credentials/)
assert.equal(typeof resolveChrome(), 'string')
console.log('browserd policy checks: PASS')
