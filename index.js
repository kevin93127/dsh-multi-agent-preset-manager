/**
 * Multi-agent orchestration preset manager (Host half).
 *
 * Settings hold a library of templates. Each template groups lead presets and
 * their role presets. All lead presets stay visible to the new-session picker;
 * role presets are hidden from the public roster while remaining resolvable by
 * subagent `agent_preset` ids. A lead can delegate only to roles in its own
 * template. Saving settings updates definitions for future sessions/children;
 * agents already alive keep the generation they started with, as DSH presets do.
 */
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { COLLAB_GUIDE, DEFAULT_TEMPLATES, PLAN_SECTION, ROLE_COMMON } from './default-templates.js'
import { TASK_TREE_GUIDE } from './task-tree-schema.mjs'
import { buildMigrationUpdate, normalizeMigrationState, TEMPLATE_MIGRATION_SCHEMA } from './template-migration.mjs'

// Profile-installed bundles can resolve DSH peers beside their generation,
// but this manager is deliberately loaded from its canonical source path so
// reinstalls keep the same URL. Fall back to the packaged schemastery module.
let z
try {
  z = (await import('@deepseek-ai/schemastery')).default
} catch {
  const fromApp = join(dirname(process.execPath), 'resources', 'app.asar',
    'node_modules', '@deepseek-ai', 'schemastery', 'lib', 'index.mjs')
  z = (await import(pathToFileURL(fromApp).href)).default
}

export const name = 'multi-agent-preset-manager'
export const inject = ['agentPresets']

const ROLE_GUARD_URL = new URL('./role-guard.mjs', import.meta.url).href
const TASK_TREE_TOOL_URL = new URL('./task-tree-tool.mjs', import.meta.url).href
const CAPABILITIES = ['fsWrite', 'strReplaceEditor', 'bash', 'jobs', 'webRead', 'officeRead']
const BUDGET_CLASSES = ['research', 'acceptance', 'build']
const BUDGET_CLASS_INFO = {
  research: { label: '核实/调研类', limit: 150 },
  acceptance: { label: '验收类', limit: 100 },
  build: { label: '分析/实现类', limit: 250 },
}
const DEFAULT_BUDGET_BY_ROLE = new Map(DEFAULT_TEMPLATES.flatMap(template =>
  template.presets.filter(preset => preset.kind === 'role').map(preset => [preset.id, preset.budgetClass])))
const RESERVED_IDS = new Set(['standard', 'chat', 'ptc', 'minimal', 'cordis'])

/** Settings exposed by the dedicated multi-agent preset tab. */
export const Config = z.object({
  templates: z.array(z.any()).default(DEFAULT_TEMPLATES).volatile(),
  templateMigration: z.any().default({
    schemaVersion: TEMPLATE_MIGRATION_SCHEMA,
    handled: {},
    backups: [],
    pending: [],
  }).volatile(),
})

function plainRow(id, pluginName, options = {}) {
  const row = { id, name: pluginName }
  if (options.config !== undefined) row.config = options.config
  row.disabled = options.disabled ?? false
  return row
}

function group(id, isolate, children) {
  return {
    id,
    name: 'cordis:group',
    disabled: false,
    group: true,
    isolate,
    config: children,
  }
}

function personaRow(text) {
  return plainRow('persona', '@deepseek-ai/dsh-persona', { config: { prefix: text } })
}

function fsSearchRow() {
  return plainRow('tool-fs-search', '@deepseek-ai/dsh-tool-fs-search', {
    config: { sampleOverCapGlobResults: false },
  })
}

function compactionGroup() {
  return group('compaction', { compaction: true, toolResultPruner: true }, [
    plainRow('compaction-basic', '@deepseek-ai/dsh-compaction-basic'),
    plainRow('command-compact', '@deepseek-ai/dsh-command-compact'),
    plainRow('tool-result-pruner', '@deepseek-ai/dsh-compaction-tool-result-pruner', {
      config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 },
    }),
  ])
}

function roleAllow(capabilities) {
  const caps = new Set(capabilities)
  const allow = [
    'glob', 'grep', 'list_agents', 'read', 'read_image', 'send_message',
    'team_task_create', 'team_task_get', 'team_task_list', 'team_task_update', 'wait_agent',
  ]
  if (caps.has('fsWrite')) allow.push('apply_patch', 'edit', 'write')
  if (caps.has('strReplaceEditor')) allow.push('str_replace_editor')
  if (caps.has('bash')) allow.push('bash')
  if (caps.has('jobs')) allow.push('job_kill', 'job_list', 'job_output')
  if (caps.has('webRead')) allow.push('web_search', 'web_fetch')
  if (caps.has('officeRead')) allow.push('skill', 'document_render', 'document_convert')
  return [...new Set(allow)].sort()
}

function buildRolePlugins(preset) {
  const caps = new Set(preset.capabilities)
  const budgetClass = preset.budgetClass || DEFAULT_BUDGET_BY_ROLE.get(preset.id) || 'build'
  const budgetInfo = BUDGET_CLASS_INFO[budgetClass]
  return [
    personaRow(`${preset.persona}${ROLE_COMMON}\n\n${COLLAB_GUIDE}\n\n默认预算类别：${budgetInfo.label}（budgetClass=${budgetClass}，默认调用上限 ≤${budgetInfo.limit} 次模型调用；以 Lead 在工单 budget 写明的上限为准）。`),
    plainRow('multi-agent-role-guard', ROLE_GUARD_URL, {
      config: { presetId: preset.id, allow: roleAllow(preset.capabilities) },
    }),
    plainRow('agent-instructions', '@deepseek-ai/dsh-agent-instructions', { disabled: true }),
    plainRow('time-context', '@deepseek-ai/dsh-time-context'),
    caps.has('bash')
      ? plainRow('tool-bash', '@deepseek-ai/dsh-tool-bash', {
          config: { enableRunInBackground: caps.has('jobs') },
        })
      : plainRow('tool-bash', '@deepseek-ai/dsh-tool-bash', { disabled: true }),
    plainRow('tool-pwsh', '@deepseek-ai/dsh-tool-pwsh', { disabled: true }),
    caps.has('fsWrite')
      ? plainRow('tool-fs', '@deepseek-ai/dsh-tool-fs')
      : plainRow('tool-fs', '@deepseek-ai/dsh-tool-fs', {
          config: { read: true, write: false, edit: false, applyPatch: false },
        }),
    fsSearchRow(),
    plainRow('tool-str-replace-editor', '@deepseek-ai/dsh-tool-str-replace-editor', {
      disabled: !caps.has('strReplaceEditor'),
    }),
    plainRow('tool-jobs', '@deepseek-ai/dsh-tool-jobs', { disabled: !caps.has('jobs') }),
    plainRow('tool-schedule', '@deepseek-ai/dsh-tool-schedule', { disabled: true }),
    plainRow('skill-filesystem', '@deepseek-ai/dsh-skill-filesystem', caps.has('officeRead') ? {} : { disabled: true }),
    plainRow('tool-skill', '@deepseek-ai/dsh-tool-skill', caps.has('officeRead') ? {} : { disabled: true }),
    plainRow('command-goal', '@deepseek-ai/dsh-command-goal', { disabled: true }),
    plainRow('tool-goal', '@deepseek-ai/dsh-tool-goal', { disabled: true }),
    plainRow('plan-mode', '@deepseek-ai/dsh-plan-mode', { disabled: true }),
    compactionGroup(),
    plainRow('tool-subagent-control', '@deepseek-ai/dsh-tool-subagent-control', {
      config: { interrupt: false },
    }),
    plainRow('tool-subagent', '@deepseek-ai/dsh-tool-subagent', { disabled: true }),
    plainRow('tool-subagent-fork', '@deepseek-ai/dsh-tool-subagent', { disabled: true }),
    plainRow('workflow-ptc', '@deepseek-ai/dsh-workflow-ptc', { disabled: true }),
    plainRow('tool-workflow', '@deepseek-ai/dsh-tool-workflow', { disabled: true }),
    plainRow('tool-ask-user', '@deepseek-ai/dsh-tool-ask-user', { disabled: true }),
    plainRow('tool-todo', '@deepseek-ai/dsh-tool-todo', { disabled: true }),
    plainRow('tool-web', '@deepseek-ai/dsh-tool-web', caps.has('webRead') ? { config: { fetch: true, searchTimeoutMs: 60000 } } : { disabled: true }),
    plainRow('tool-cordis', '@deepseek-ai/dsh-tool-cordis', { disabled: true }),
    plainRow('present', '@deepseek-ai/dsh-tool-present', { disabled: true }),
    plainRow('tool-document', '@deepseek-ai/dsh-tool-document', caps.has('officeRead') ? {} : { disabled: true }),
    plainRow('tool-plugin-manager', '@deepseek-ai/dsh-plugin-manager/tools', { disabled: true }),
    plainRow('tool-plugin-market', '@deepseek-ai/dsh-plugin-market/tools', { disabled: true }),
  ]
}

function buildLeadPlugins(preset, context) {
  const { roleIds, defaultRoleId, hasProfileContext, budgetRoster } = context
  const delegation = [
    plainRow('tool-subagent-control', '@deepseek-ai/dsh-tool-subagent-control', {
      config: { interrupt: true },
    }),
    ...(roleIds.length === 0
      ? [plainRow('tool-subagent', '@deepseek-ai/dsh-tool-subagent', { disabled: true })]
      : [plainRow('tool-subagent', '@deepseek-ai/dsh-tool-subagent', {
          config: {
            provider: 'spawn',
            toolName: 'subagent',
            modelSelection: true,
            modelDiscovery: true,
            agentPreset: defaultRoleId,
            allowedAgentPresets: roleIds,
            maxDepth: 2,
          },
        })]),
    plainRow('tool-subagent-fork', '@deepseek-ai/dsh-tool-subagent', {
      disabled: true,
      config: { provider: 'fork', toolName: 'subagent_fork' },
    }),
    plainRow('workflow-ptc', '@deepseek-ai/dsh-workflow-ptc', { config: { provider: 'spawn' } }),
    plainRow('tool-workflow', '@deepseek-ai/dsh-tool-workflow', { config: { enableRunInBackground: true } }),
  ]
  return [
    personaRow(`${preset.persona}\n\n${TASK_TREE_GUIDE}\n\n${COLLAB_GUIDE}${budgetRoster ? `\n\n## 本模板角色默认预算类别\n\n${budgetRoster}\n\n给子代理写工单 budget 时按角色 budgetClass 对应默认上限（research=核实/调研≤150，acceptance=验收≤100，build=分析/实现≤250）；可在 budget 写明理由调整。` : ''}`),
    plainRow('agent-instructions', '@deepseek-ai/dsh-agent-instructions', { config: { maxBytes: 65536 } }),
    plainRow('time-context', '@deepseek-ai/dsh-time-context'),
    plainRow('tool-bash', '@deepseek-ai/dsh-tool-bash', { config: { enableRunInBackground: true } }),
    plainRow('tool-pwsh', '@deepseek-ai/dsh-tool-pwsh', { disabled: true }),
    plainRow('tool-fs', '@deepseek-ai/dsh-tool-fs'),
    fsSearchRow(),
    plainRow('tool-str-replace-editor', '@deepseek-ai/dsh-tool-str-replace-editor'),
    plainRow('tool-jobs', '@deepseek-ai/dsh-tool-jobs'),
    plainRow('tool-schedule', '@deepseek-ai/dsh-tool-schedule'),
    plainRow('skill-filesystem', '@deepseek-ai/dsh-skill-filesystem'),
    plainRow('tool-skill', '@deepseek-ai/dsh-tool-skill'),
    plainRow('command-goal', '@deepseek-ai/dsh-command-goal'),
    plainRow('tool-goal', '@deepseek-ai/dsh-tool-goal'),
    group('planning', { planMode: true }, [
      plainRow('plan-mode', '@deepseek-ai/dsh-plan-mode', { config: { section: PLAN_SECTION } }),
    ]),
    compactionGroup(),
    group('delegation', { workflowEngine: true }, delegation),
    plainRow('tool-ask-user', '@deepseek-ai/dsh-tool-ask-user'),
    plainRow('tool-todo', '@deepseek-ai/dsh-tool-todo', { config: { allowParallelInProgress: true } }),
    plainRow('tool-task-tree', TASK_TREE_TOOL_URL),
    plainRow('tool-web', '@deepseek-ai/dsh-tool-web', { config: { fetch: true, searchTimeoutMs: 60000 } }),
    plainRow('tool-cordis', '@deepseek-ai/dsh-tool-cordis'),
    plainRow('present', '@deepseek-ai/dsh-tool-present'),
    plainRow('tool-document', '@deepseek-ai/dsh-tool-document'),
    plainRow('tool-plugin-manager', '@deepseek-ai/dsh-plugin-manager/tools', {
      disabled: !hasProfileContext,
    }),
    plainRow('tool-plugin-market', '@deepseek-ai/dsh-plugin-market/tools', { disabled: true }),
  ]
}

function normalizePreset(item, where, ids) {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    throw new Error(`${where} is not an object`)
  }
  const id = typeof item.id === 'string' ? item.id.trim() : ''
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`preset id "${id}" must use lowercase letters, digits and hyphens`)
  if (ids.has(id)) throw new Error(`duplicate preset id "${id}" across templates`)
  if (RESERVED_IDS.has(id)) throw new Error(`preset id "${id}" is reserved by DSH`)
  ids.add(id)
  if (item.kind !== 'lead' && item.kind !== 'role') throw new Error(`preset "${id}" has invalid kind`)
  const name = typeof item.name === 'string' ? item.name.trim() : ''
  const description = typeof item.description === 'string' ? item.description.trim() : ''
  const persona = typeof item.persona === 'string' ? item.persona.trim() : ''
  if (!name) throw new Error(`preset "${id}" needs a name`)
  if (!persona) throw new Error(`preset "${id}" needs a persona`)
  const rawCaps = item.capabilities === undefined ? [] : item.capabilities
  if (!Array.isArray(rawCaps) || rawCaps.some(cap => !CAPABILITIES.includes(cap))) {
    throw new Error(`preset "${id}" has an unknown capability`)
  }
  let budgetClass
  if (item.kind === 'role') {
    budgetClass = item.budgetClass === undefined || item.budgetClass === null || item.budgetClass === ''
      ? DEFAULT_BUDGET_BY_ROLE.get(id) || 'build'
      : item.budgetClass
    if (!BUDGET_CLASSES.includes(budgetClass)) throw new Error(`preset "${id}" has an unknown budgetClass`)
  }
  return {
    id, kind: item.kind, name, description, persona, capabilities: [...new Set(rawCaps)],
    ...(budgetClass === undefined ? {} : { budgetClass }),
  }
}

function normalizeTemplates(raw) {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error('templates must be a non-empty array')
  const templateIds = new Set()
  const presetIds = new Set()
  return raw.map((template, index) => {
    if (template === null || typeof template !== 'object' || Array.isArray(template)) {
      throw new Error(`template[${index}] is not an object`)
    }
    const id = typeof template.id === 'string' ? template.id.trim() : ''
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`template id "${id}" must use lowercase letters, digits and hyphens`)
    if (templateIds.has(id)) throw new Error(`duplicate template id "${id}"`)
    templateIds.add(id)
    const name = typeof template.name === 'string' ? template.name.trim() : ''
    const description = typeof template.description === 'string' ? template.description.trim() : ''
    if (!name) throw new Error(`template "${id}" needs a name`)
    if (!Array.isArray(template.presets) || template.presets.length === 0) {
      throw new Error(`template "${id}" must contain presets`)
    }
    const presets = template.presets.map((item, presetIndex) =>
      normalizePreset(item, `template[${index}].presets[${presetIndex}]`, presetIds))
    if (!presets.some(item => item.kind === 'lead')) {
      throw new Error(`template "${id}" needs at least one lead preset`)
    }
    return { id, name, description, presets }
  })
}

function buildDefinitions(templates, context) {
  const roleDefinitions = []
  const leadDefinitions = []
  const hiddenIds = []
  let roleOrder = 100
  let leadOrder = 20
  for (const template of templates) {
    const roleIds = template.presets.filter(item => item.kind === 'role').map(item => item.id)
    const budgetRoster = template.presets
      .filter(item => item.kind === 'role')
      .map(item => `${item.id}=${item.budgetClass || DEFAULT_BUDGET_BY_ROLE.get(item.id) || 'build'}`)
      .join('、')
    hiddenIds.push(...roleIds)
    const defaultRoleId = roleIds.includes('devstudio-explorer') ? 'devstudio-explorer' : roleIds[0]
    for (const item of template.presets.filter(preset => preset.kind === 'role')) {
      roleDefinitions.push({
        id: item.id,
        name: item.name,
        description: item.description,
        order: roleOrder++,
        plugins: buildRolePlugins(item),
      })
    }
    for (const item of template.presets.filter(preset => preset.kind === 'lead')) {
      leadDefinitions.push({
        id: item.id,
        name: item.name,
        description: item.description,
        order: leadOrder++,
        plugins: buildLeadPlugins(item, { ...context, roleIds, defaultRoleId, budgetRoster }),
      })
    }
  }
  // Roles first: a lead's spawn tool names its own template's roles in config.
  return { definitions: [...roleDefinitions, ...leadDefinitions], hiddenIds }
}

export function apply(ctx, config) {
  const registry = ctx.agentPresets
  let disposed = false
  let migrationStarted = false
  let activeDisposers = []
  let activeDefinitions = []
  let hiddenIds = new Set(DEFAULT_TEMPLATES.flatMap(template =>
    template.presets.filter(item => item.kind === 'role').map(item => item.id)))
  let chain = Promise.resolve()

  // The public roster is used by the new-session picker and the generic
  // Agent-preset settings page. Hide only this plugin's role presets; the
  // registry keeps the full definitions for subagent resolution and the
  // dedicated settings tab reads its own template config form directly.
  const hadOwn = Object.hasOwn(registry, 'remoteExportList')
  const ownDescriptor = hadOwn ? Object.getOwnPropertyDescriptor(registry, 'remoteExportList') : undefined
  const originalRemoteList = registry.remoteExportList
  let wrapperInstalled = false
  try {
    Object.defineProperty(registry, 'remoteExportList', {
      configurable: true,
      writable: true,
      value: async function devstudioFilteredRemoteList(...args) {
        const roster = await originalRemoteList.apply(registry, args)
        return { ...roster, presets: roster.presets.filter(row => !hiddenIds.has(row.id)) }
      },
    })
    wrapperInstalled = true
  } catch (error) {
    ctx.logger.warn(`multi-agent-preset-manager: could not install roster filter: ${String(error)}`)
  }
  const restoreRosterView = () => {
    if (!wrapperInstalled) return
    if (hadOwn) Object.defineProperty(registry, 'remoteExportList', ownDescriptor)
    else delete registry.remoteExportList
    wrapperInstalled = false
  }

  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber))
    child.effect(() => {
      let active = true
      queueMicrotask(() => {
        if (!active || disposed || migrationStarted) return
        migrationStarted = true
        void migrateSavedTemplates(child.settings).finally(() => { migrationStarted = false })
      })
      return () => { active = false }
    })
  })

  async function migrateSavedTemplates(settings) {
    try {
      const descriptor = settings.describe().find(row => row.ns === name)
      if (!descriptor || !descriptor.value || !Array.isArray(descriptor.value.templates)) return
      const templates = descriptor.value.templates
      const state = normalizeMigrationState(descriptor.value.templateMigration)
      const update = buildMigrationUpdate(templates, state)
      if (!update.changed) return
      await settings.update(name, update.patch)
      const plan = update.plan
      if (plan.autoUpgraded.length > 0) {
        ctx.logger.info(`multi-agent-preset-manager: auto-upgraded untouched built-ins: ${plan.autoUpgraded.map(item => item.id).join(', ')}`)
      }
      if (plan.pending.length > 0) {
        ctx.logger.info(`multi-agent-preset-manager: migration needs a decision for: ${plan.pending.map(item => item.id).join(', ')}`)
      }
    } catch (error) {
      ctx.logger.warn(`multi-agent-preset-manager: template migration check failed: ${error?.stack ?? String(error)}`)
    }
  }

  async function unregisterActive() {
    const disposers = activeDisposers
    activeDisposers = []
    for (const dispose of disposers.reverse()) await dispose()
  }

  async function reconcile() {
    if (disposed) return
    const raw = typeof config.templates?.get === 'function' ? config.templates.get() : config.templates
    const templates = normalizeTemplates(raw)
    const { definitions, hiddenIds: nextHiddenIds } = buildDefinitions(templates, {
      hasProfileContext: ctx.get('profileContext') !== undefined,
    })
    const ownIds = new Set(activeDefinitions.map(item => item.id))
    const foreign = (await registry.list()).filter(row => !ownIds.has(row.id))
    for (const row of foreign) {
      if (definitions.some(item => item.id === row.id)) {
        throw new Error(`preset id "${row.id}" is already provided by another plugin`)
      }
    }

    const previousDefinitions = activeDefinitions
    await unregisterActive()
    const registered = []
    try {
      for (const definition of definitions) {
        registered.push(await registry.register(definition))
      }
    } catch (error) {
      for (const dispose of registered.reverse()) await dispose().catch(() => undefined)
      // Restore the last known good revision so a bad edit cannot strand delegation.
      const restored = []
      for (const definition of previousDefinitions) {
        try { restored.push(await registry.register(definition)) } catch { /* best effort */ }
      }
      activeDisposers = restored
      activeDefinitions = restored.length === previousDefinitions.length ? previousDefinitions : []
      throw error
    }
    activeDisposers = registered
    activeDefinitions = definitions
    hiddenIds = new Set(nextHiddenIds)
    // The built-in picker only reloads its roster on its own settings event.
    // Nudge it after our definitions changed; no value is modified.
    try { ctx.emit('settings/document-updated', 'agent-preset-registry', 0) } catch { /* observer only */ }
    ctx.logger.info(`multi-agent-preset-manager: active ${definitions.length} presets from ${templates.length} templates (${nextHiddenIds.length} roles hidden from new-session picker)`)
  }

  const enqueue = () => {
    chain = chain.then(reconcile).catch((error) => {
      ctx.logger.warn(`multi-agent-preset-manager: preset reload failed: ${error?.stack ?? String(error)}`)
    })
    return chain
  }

  ctx.on('loader/volatile-update', () => { void enqueue() })
  ctx.effect(() => async () => {
    disposed = true
    restoreRosterView()
    await unregisterActive()
  })
  // Do not await reconciliation here: registry.list() audits rows by waiting
  // for the Host Loader to settle, which would deadlock while this apply is
  // still the activation in progress. The queued microtask runs as soon as
  // this row returns.
  void enqueue()
}
