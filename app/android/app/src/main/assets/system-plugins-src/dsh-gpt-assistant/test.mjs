import assert from 'node:assert/strict'
import { apply } from './lib/index.js'

let handler
const ctx = {
  on: (name, fn) => { assert.equal(name, 'system-prompt/assemble'); handler = fn },
}
await apply(ctx)
const assembly = { sections: [], contexts: [], variables: {} }
const route = (provider, model) => async () => ({ ...assembly, variables: { provider, model } })

// National/custom non-GPT models never receive the layer.
const plain = await handler(assembly, { agent: { options: { provider: 'deepseek', model: 'deepseek-v4' } } }, route('deepseek', 'deepseek-v4'))
assert.equal(plain.sections.length, 0)

// Provider `gpt` activates it.
const gpt = await handler(assembly, {}, route('gpt', 'gpt-6.1-sol'))
assert.equal(gpt.sections.length, 1)
assert.equal(gpt.sections[0].name, 'dsh-gpt-assistant')
assert.ok(gpt.sections[0].text.length > 30000)

// A custom provider (observed as `tu`) is still GPT when the model id is GPT.
const custom = await handler(assembly, { agent: { options: { provider: 'tu', model: 'gpt-6.1-sol' } } }, route('tu', 'gpt-6.1-sol'))
assert.equal(custom.sections.length, 1)

// Similar names are not GPT models.
for (const model of ['chatgpt-wrapper', 'not-gpt', 'gptx', 'deepseek-v4']) {
  const result = await handler(assembly, {}, route('tu', model))
  assert.equal(result.sections.length, 0, model)
}

// The downstream model-selection listener may override the variables.
const overridden = await handler(
  { ...assembly, variables: { provider: 'deepseek', model: 'deepseek-v4' } },
  { agent: { options: { provider: 'deepseek', model: 'deepseek-v4' } } },
  route('tu', 'gpt-6.1-sol'),
)
assert.equal(overridden.sections.length, 1)

// Never duplicate the section.
const again = await handler(gpt, {}, async () => gpt)
assert.equal(again.sections.length, 1)
console.log('GPT assistant model gate: PASS')
