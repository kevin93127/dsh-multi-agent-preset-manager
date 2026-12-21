/**
 * Multi-agent role guard — enforced tool whitelist for every role preset.
 *
 * The role preset's own rows (`tool-fs`, `tool-bash`, ...) are composed tools.
 * Once the Agent exists and its rows have registered, restrict its inherited
 * tool view to the exact allow-list. This also hides tools provided by other
 * installed Host plugins (Office/PPT writers, CUA, MCP, rule context, ...).
 *
 * dsh-cua 0.3.0-rc.2 injects `cua_run_code` directly into each Agent's own
 * scope, outside preset ownership, so a scope restriction cannot hide its
 * schema. The monotonic guard below still rejects every non-allowlisted call
 * before dispatch, so the capability is hard-denied even though that one
 * Host-owned schema remains visible.
 */
export const name = 'multi-agent-role-guard'
export const inject = ['tools', 'agents']

export function apply(ctx, config) {
  const allow = config?.allow
  const presetId = config?.presetId
  if (!Array.isArray(allow) || allow.length === 0
      || allow.some(item => typeof item !== 'string' || item.length === 0)
      || typeof presetId !== 'string' || presetId.length === 0) {
    throw new Error('multi-agent-role-guard: config.allow and config.presetId are required')
  }
  const allowSet = new Set(allow)
  const guarded = new WeakSet()

  const restrictAgent = (agent, attempt = 0) => {
    if (ctx.get('agentPresets')?.composedPreset(agent.ctx) !== presetId || guarded.has(agent)) return
    try {
      // Restrictions belong to the Agent scope. The allow-list hides every
      // inherited tool outside it; cua_run_code is also explicitly denied
      // (the pre-dispatch guard below covers that Agent-owned tool).
      agent.ctx.tools.restrict({ allow, deny: ['cua_run_code'] })
      guarded.add(agent)
    } catch (error) {
      // agent/created can fire while this preset's own rows are still
      // registering. Retry briefly until all allowed names are observable.
      if (String(error?.message).includes('unknown inherited tools') && attempt < 400) {
        setTimeout(() => restrictAgent(agent, attempt + 1), 25)
        return
      }
      ctx.logger.warn(`multi-agent-role-guard: restriction failed for ${presetId}: ${error?.stack ?? String(error)}`)
    }
  }

  ctx.on('agent/created', ({ agent }) => restrictAgent(agent))
  ctx.on('agent-preset/selected', id => {
    const agent = ctx.agents.get(id)
    if (agent !== undefined) restrictAgent(agent)
  })

  // Monotonic pre-dispatch backstop: no prompt can re-allow a foreign tool.
  ctx.tools.guard(exec => {
    if (exec.agent === undefined || allowSet.has(exec.name)) return undefined
    return `multi-agent-role-guard: tool "${exec.name}" is not permitted in ${presetId}`
  })
}
