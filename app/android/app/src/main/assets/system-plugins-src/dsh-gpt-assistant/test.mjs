import assert from 'node:assert/strict'
import { apply } from './lib/index.js'

let handler
let definition
const ctx = {
  agentPresets: { register: async (value) => { definition = value; return () => {} } },
  on: (name, fn) => { assert.equal(name, 'system-prompt/assemble'); handler = fn },
  effect: () => {},
}
await apply(ctx)
const assembly = { sections: [], contexts: [], variables: {} }
const next = async () => assembly
const plain = await handler(assembly, { modelSelection: { provider: 'deepseek' } }, next)
assert.equal(plain.sections.length, 0)
const gpt = await handler(assembly, { modelSelection: { provider: 'gpt' } }, next)
assert.equal(gpt.sections.length, 1)
assert.equal(gpt.sections[0].name, 'dsh-gpt-assistant')
assert.ok(gpt.sections[0].text.length > 30000)
const again = await handler(gpt, { modelSelection: { provider: 'gpt' } }, async () => gpt)
assert.equal(again.sections.length, 1)
assert.equal(definition.id, 'gpt-assistant')
assert.ok(definition.plugins[0].config.prefix.length < 200)
console.log('GPT assistant provider gate: PASS')
