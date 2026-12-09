import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

export const name = 'dsh-gpt-assistant'
export const inject = ['systemPrompt']

function record(provider, model, active, promptChars = 0) {
  try {
    mkdirSync('/root/.dsh', { recursive: true })
    writeFileSync(
      '/root/.dsh/dsh-gpt-assistant.json',
      JSON.stringify({ provider, model, active, promptChars, updatedAt: new Date().toISOString() }) + '\n',
    )
  } catch { /* diagnostics never block a prompt */ }
}

/**
 * GPT助手 is always enabled, but model-scoped. The effective route may use a
 * custom provider name, so the model id is authoritative as well: `provider=gpt`
 * or any `gpt-*` model activates the layer. No preset is registered: preset
 * validation cost 2-3 seconds at every engine start and is not needed for the
 * automatic prompt layer.
 */
export async function apply(ctx) {
  const prompt = readFileSync(new URL('../prompt.md', import.meta.url), 'utf8')
  console.log(`[dsh-gpt-assistant] applied at uptime=${process.uptime().toFixed(2)}s: model-scoped prompt layer`)

  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const result = typeof next === 'function' ? await next() : assembly
    const variables = result?.variables ?? {}
    const provider = variables.provider ?? context?.agent?.options?.provider ?? context?.modelSelection?.provider
    const model = variables.model ?? context?.agent?.options?.model ?? context?.modelSelection?.model
    const active = provider === 'gpt' || /^gpt(?:[-_.]|$)/i.test(String(model ?? ''))
    record(provider ?? 'unknown', model ?? 'unknown', active, active ? prompt.length : 0)
    console.log(`[dsh-gpt-assistant] assemble provider=${provider ?? 'unknown'} model=${model ?? 'unknown'} active=${active}`)
    if (!active) return result
    const sections = Array.isArray(result?.sections) ? result.sections : []
    if (sections.some((section) => section.name === 'dsh-gpt-assistant')) return result
    return {
      ...result,
      sections: [...sections, { name: 'dsh-gpt-assistant', text: prompt, interpolate: false }],
    }
  }, { global: true, prepend: true })
}
