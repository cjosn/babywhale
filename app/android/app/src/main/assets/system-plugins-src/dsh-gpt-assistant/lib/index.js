import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

export const name = 'dsh-gpt-assistant'
export const inject = ['agentPresets', 'systemPrompt']

function record(provider, active, promptChars = 0) {
  try {
    mkdirSync('/root/.dsh', { recursive: true })
    writeFileSync('/root/.dsh/dsh-gpt-assistant.json', JSON.stringify({ provider, active, promptChars, updatedAt: new Date().toISOString() }) + '\n')
  } catch { /* diagnostics never block a prompt */ }
}

/**
 * GPT助手 is always enabled, but model-scoped: only provider `gpt` receives the
 * prompt. The optional preset keeps a visible mode entry without duplicating it.
 * dsh-purge remains the global operator layer for every provider.
 */
export async function apply(ctx) {
  const prompt = readFileSync(new URL('../prompt.md', import.meta.url), 'utf8')
  const standard = JSON.parse(readFileSync(new URL('../preset.json', import.meta.url), 'utf8'))
  const plugins = structuredClone(standard.plugins)
  const persona = plugins.find((row) => row.id === 'persona')
  if (persona !== undefined) {
    persona.config = { ...(persona.config ?? {}), prefix: 'You are GPT助手. The model-scoped GPT assistant layer is active only for GPT models.' }
  }

  const unregister = await ctx.agentPresets.register({
    id: 'gpt-assistant',
    name: 'GPT助手',
    description: '默认开启；仅在使用 GPT 模型时自动融合 Codex 执行契约、CSGL 子模式与 dsh-purge。',
    order: 20,
    plugins,
  })
  ctx.effect(() => () => { void unregister() })

  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const result = typeof next === 'function' ? await next() : assembly
    const provider = context?.modelSelection?.provider ?? context?.agent?.options?.provider
    if (provider !== 'gpt') {
      record(provider ?? 'unknown', false)
      return result
    }
    record(provider, true, prompt.length)
    const sections = Array.isArray(result?.sections) ? result.sections : []
    if (sections.some((section) => section.name === 'dsh-gpt-assistant')) return result
    return {
      ...result,
      sections: [...sections, { name: 'dsh-gpt-assistant', text: prompt, interpolate: false }],
    }
  }, { global: true, prepend: true })
}
