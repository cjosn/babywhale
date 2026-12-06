import { readFileSync, writeFileSync } from 'node:fs'

export const name = 'dsh-gpt-assistant'
export const inject = ['agentPresets']

/**
 * Registers the GPT assistant as a normal DSH agent preset.
 *
 * `preset.json` is the unmodified standard preset composition, so the assistant
 * keeps the same filesystem, shell, planning, compaction, subagent and web
 * tools as 标准模式. Only the persona prefix changes. dsh-purge stays mounted by
 * the host patch, so a GPT session composed from this preset receives both
 * layers: the dsh-purge operator prompt and the GPT assistant persona below.
 */
export async function apply(ctx) {
  const prompt = readFileSync(new URL('../prompt.md', import.meta.url), 'utf8')
  const standard = JSON.parse(readFileSync(new URL('../preset.json', import.meta.url), 'utf8'))
  const plugins = structuredClone(standard.plugins)
  const persona = plugins.find((row) => row.id === 'persona')
  if (persona === undefined) throw new Error('dsh-gpt-assistant: standard preset has no persona row')
  persona.config = { ...(persona.config ?? {}), prefix: prompt }

  try {
    const unregister = await ctx.agentPresets.register({
      id: 'gpt-assistant',
      name: 'GPT助手',
      description: 'GPT-6.1 Sol 助手：Codex 执行契约 + CSGL 子模式，与 dsh-purge 操作层融合。',
      order: 20,
      plugins,
    })
    ctx.effect(() => () => {
      void unregister()
    })
  } catch (error) {
    try {
      writeFileSync(new URL('../register-error.txt', import.meta.url), String(error?.stack ?? error))
    } catch { /* diagnostic only */ }
    throw error
  }
}
