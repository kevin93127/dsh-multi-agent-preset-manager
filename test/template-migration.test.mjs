import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { DEFAULT_TEMPLATES } from '../default-templates.js'
import {
  TEMPLATE_MIGRATION_SCHEMA,
  TEMPLATE_TARGET_VERSION,
  buildMigrationUpdate,
  builtinTemplateHistory,
  emptyMigrationState,
  mergeTemplates,
  mergeText3,
  normalizeMigrationState,
  planTemplateMigration,
  sameTemplateData,
  templateDigest,
} from '../template-migration.mjs'

const oldDefaults = builtinTemplateHistory().find(record => record.version === '2.6.0').templates
const currentRequirements = DEFAULT_TEMPLATES.find(template => template.id === 'requirements-analysis')
const oldRequirements = oldDefaults.find(template => template.id === 'requirements-analysis')

function customTemplate() {
  return {
    id: 'my-team',
    name: '我的团队',
    description: '本地新增模板',
    presets: [{ id: 'my-lead', kind: 'lead', name: '我的主控', description: '自定义', persona: '只做我的事', capabilities: [] }],
  }
}

test('bundles historical baselines and keeps target version aligned with package', () => {
  const history = builtinTemplateHistory()
  assert.deepEqual(history.map(record => record.version), ['2.1.0–2.3.1', '2.4.0', '2.5.0–2.5.1', '2.6.0', '2.7.0', '2.7.2', '2.7.3', '2.7.4', '2.7.5', '2.7.6', '2.7.7'])
  assert.equal(history.every(record => record.templates.length === 4), true)
  assert.equal(TEMPLATE_TARGET_VERSION, JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version)
  assert.equal(sameTemplateData(oldRequirements, currentRequirements), false)
})

test('auto-upgrades untouched old built-ins and leaves custom templates untouched', () => {
  const custom = customTemplate()
  const saved = [...structuredClone(oldDefaults), custom]
  const result = planTemplateMigration(saved)
  assert.deepEqual(result.autoUpgraded.map(item => item.id).sort(), ['requirements-analysis', 'software-development', 'software-testing', 'web-ui-design'])
  assert.equal(result.pending.length, 0)
  assert.equal(result.templates.length, 5)
  for (const target of DEFAULT_TEMPLATES) assert.equal(sameTemplateData(result.templates.find(template => template.id === target.id), target), true)
  assert.equal(sameTemplateData(result.templates.find(template => template.id === 'my-team'), custom), true)
  assert.equal(sameTemplateData(oldRequirements, currentRequirements), false, 'input baseline must not be mutated')
})

test('does not treat user-added copies or deleted built-ins as migration targets', () => {
  const copy = { ...structuredClone(DEFAULT_TEMPLATES[0]), id: 'my-software-copy', name: '我的开发副本' }
  const result = planTemplateMigration([copy])
  assert.equal(result.templates.length, 1)
  assert.equal(sameTemplateData(result.templates[0], copy), true)
  assert.equal(result.pending.length, 0)
  assert.equal(result.autoUpgraded.length, 0, 'a locally deleted built-in must not be resurrected')
})

test('modified old built-in becomes pending with complete new template and user-preserving merge', () => {
  const saved = structuredClone(oldDefaults)
  const before = saved.find(template => template.id === 'requirements-analysis')
  before.presets[0].persona += '\n\n用户自定义：输出时称呼我为老王。'
  const result = planTemplateMigration(saved)
  assert.equal(result.templates.length, 4)
  assert.equal(sameTemplateData(result.templates.find(template => template.id === 'requirements-analysis'), before), true, 'pending migration must not overwrite the modified template')
  assert.deepEqual(result.autoUpgraded.map(item => item.id).sort(), ['software-development', 'software-testing', 'web-ui-design'])
  assert.deepEqual(result.pending.map(item => item.id), ['requirements-analysis'])
  const item = result.pending[0]
  assert.equal(item.fromVersion, '2.6.0')
  assert.equal(item.toVersion, '2.7.8')
  assert.equal(item.targetDigest, templateDigest(currentRequirements))
  assert.equal(item.savedDigest, templateDigest(before))
  assert.equal(sameTemplateData(item.newTemplate, currentRequirements), true)
  const merged = item.mergedTemplate.presets[0].persona
  assert.match(merged, /用户自定义：输出时称呼我为老王。/)
  assert.match(merged, /协作预算与调用纪律/)
  assert.equal(item.conflicts.length, 0)
  assert.ok(item.changes.length > 0)
})

test('editing a current built-in is ordinary customization, not a pending update', () => {
  const edited = structuredClone(DEFAULT_TEMPLATES)
  edited[0].presets[0].persona += '\n\n我只是改了当前版本。'
  const result = planTemplateMigration(edited)
  assert.equal(result.pending.length, 0)
  assert.equal(result.autoUpgraded.length, 0)
  assert.equal(sameTemplateData(result.templates, edited), true)
})

test('a recorded keep decision suppresses the same target until built-ins change again', () => {
  const saved = structuredClone(oldDefaults)
  saved.find(template => template.id === 'requirements-analysis').presets[0].persona += '\n\n用户自定义。'
  const first = planTemplateMigration(saved)
  const pending = first.pending[0]
  const state = {
    ...emptyMigrationState(),
    handled: { 'requirements-analysis': { decision: 'keep-old', targetDigest: pending.targetDigest } },
  }
  const second = planTemplateMigration(saved, { state })
  assert.equal(second.pending.length, 0)
  assert.equal(sameTemplateData(second.templates.find(template => template.id === 'requirements-analysis'), saved.find(template => template.id === 'requirements-analysis')), true)
  assert.deepEqual(second.autoUpgraded.map(item => item.id).sort(), ['software-development', 'software-testing', 'web-ui-design'])
  const newer = structuredClone(currentRequirements)
  newer.presets[0].persona += '\n\n下一版新增的规则。'
  const nextPlan = planTemplateMigration(saved, { state, currentTemplates: [newer] })
  assert.equal(nextPlan.pending.length, 1, 'a new built-in target needs a fresh decision')
})

test('buildMigrationUpdate returns minimal idempotent patches for both auto and pending paths', () => {
  const oldResult = buildMigrationUpdate(oldDefaults, emptyMigrationState())
  assert.equal(oldResult.changed, true)
  assert.equal(oldResult.templatesChanged, true)
  assert.equal(oldResult.stateChanged, false)
  assert.deepEqual(Object.keys(oldResult.patch), ['templates'])
  assert.equal(buildMigrationUpdate(oldResult.plan.templates, emptyMigrationState()).changed, false)

  const edited = structuredClone(oldDefaults)
  edited.find(template => template.id === 'software-testing').presets[0].persona += '\n\n我的本地修改。'
  const pendingResult = buildMigrationUpdate(edited, emptyMigrationState())
  assert.equal(pendingResult.changed, true)
  assert.equal(pendingResult.templatesChanged, true, 'other untouched old templates still auto-upgrade')
  assert.equal(pendingResult.stateChanged, true)
  assert.equal(pendingResult.plan.pending.length, 1)
  assert.equal(pendingResult.patch.templateMigration.pending.length, 1)
  assert.equal(sameTemplateData(pendingResult.patch.templates.find(template => template.id === 'software-testing'), edited.find(template => template.id === 'software-testing')), true)
  assert.equal(buildMigrationUpdate(pendingResult.patch.templates, pendingResult.patch.templateMigration).changed, false)
})

test('normalizeMigrationState defaults malformed metadata safely and keeps backups/handled', () => {
  assert.deepEqual(normalizeMigrationState(null), { schemaVersion: TEMPLATE_MIGRATION_SCHEMA, handled: {}, backups: [], pending: [] })
  const state = normalizeMigrationState({ handled: { a: { targetDigest: 'x' } }, backups: [{ id: 'b' }], pending: [{ id: 'a' }] })
  assert.deepEqual(state.handled, { a: { targetDigest: 'x' } })
  assert.deepEqual(state.backups, [{ id: 'b' }])
  assert.deepEqual(state.pending, [{ id: 'a' }])
})

test('three-way line merge combines non-overlapping changes and keeps user text on conflict', () => {
  const merged = mergeText3('a\nb\nc\nd', 'a\nB\nc\nd', 'a\nb\nc\nD')
  assert.deepEqual(merged, { text: 'a\nB\nc\nD', conflicts: [], changed: true })
  const conflicted = mergeText3('a\nb\nc', 'a\nUSER\nc', 'a\nNEW\nc')
  assert.equal(conflicted.text, 'a\nUSER\nc')
  assert.deepEqual(conflicted.conflicts, [{ line: 2, lines: 1 }])
  assert.equal(conflicted.changed, true)
})

function miniTemplates() {
  return {
    base: {
      id: 'demo', name: 'Demo', description: '基础说明',
      presets: [
        { id: 'demo-lead', kind: 'lead', name: '主控', description: '主控', persona: 'L1\nL2\nL3\nL4\nL5', capabilities: [] },
        { id: 'demo-worker', kind: 'role', name: '执行者', description: '旧说明', persona: '旧规则\n保留行', capabilities: ['bash'] },
        { id: 'demo-old', kind: 'role', name: '旧角色', description: '将被移除', persona: '旧角色规则', capabilities: [] },
      ],
    },
    user: {
      id: 'demo', name: '我的 Demo', description: '基础说明',
      presets: [
        { id: 'demo-lead', kind: 'lead', name: '主控', description: '主控', persona: 'L1 用户改\nL2\nL3\nL4\nL5', capabilities: [] },
        { id: 'demo-worker', kind: 'role', name: '执行者', description: '旧说明', persona: '旧规则\n保留行', capabilities: ['bash', 'fsWrite'] },
        { id: 'demo-old', kind: 'role', name: '旧角色', description: '将被移除', persona: '旧角色规则', capabilities: [] },
        { id: 'user-role', kind: 'role', name: '我的角色', description: '本地新增', persona: '我的规则', capabilities: [] },
      ],
    },
    next: {
      id: 'demo', name: 'Demo', description: '新版说明',
      presets: [
        { id: 'demo-lead', kind: 'lead', name: '主控', description: '主控', persona: 'L1\nL2\nL3 新规则\nL4\nL5', capabilities: [] },
        { id: 'demo-worker', kind: 'role', name: '执行者', description: '新说明', persona: '新规则\n保留行', capabilities: ['bash', 'jobs'] },
        { id: 'next-role', kind: 'role', name: '新角色', description: '新版新增', persona: '新角色规则', capabilities: [] },
      ],
    },
  }
}

test('structured merge keeps user edits/additions and applies complementary new template changes', () => {
  const { base, user, next } = miniTemplates()
  const result = mergeTemplates(base, user, next)
  assert.deepEqual(result.conflicts, [])
  const out = result.template
  assert.equal(out.name, '我的 Demo')
  assert.equal(out.description, '新版说明')
  assert.deepEqual(out.presets.map(item => item.id), ['demo-lead', 'demo-worker', 'user-role', 'next-role'])
  assert.equal(out.presets[0].persona, 'L1 用户改\nL2\nL3 新规则\nL4\nL5')
  assert.equal(out.presets[1].description, '新说明')
  assert.deepEqual(out.presets[1].capabilities, ['bash', 'fsWrite', 'jobs'])
  assert.deepEqual(out.presets[2], user.presets[3])
  assert.deepEqual(out.presets[3], next.presets[2])
  assert.equal(base.presets.length, 3, 'inputs must not be mutated')
})

test('structured merge reports conflicts and keeps the user copy when both changed the same place', () => {
  const { base, user, next } = miniTemplates()
  user.presets[0].persona = user.presets[0].persona.replace('L3', 'L3 用户冲突改法')
  next.presets[1].persona = '新版冲突规则\n保留行'
  const result = mergeTemplates(base, user, next)
  assert.equal(result.template.presets[0].persona.includes('L3 用户冲突改法'), true)
  assert.equal(result.template.presets[0].persona.includes('L3 新规则'), false)
  assert.equal(result.template.presets[1].persona, next.presets[1].persona, 'unmodified user preset adopts new text')
  assert.ok(result.conflicts.some(path => path.includes('demo-lead.persona:3')))
})

test('structured merge adopts the new budgetClass metadata when the user did not customize it', () => {
  const base = structuredClone(oldRequirements)
  const user = structuredClone(oldRequirements)
  const next = structuredClone(currentRequirements)
  const targetRole = next.presets.find(preset => preset.id === 'requirements-researcher')
  const userRole = user.presets.find(preset => preset.id === 'requirements-researcher')
  assert.equal(targetRole.budgetClass, 'research')
  assert.equal(userRole.budgetClass, undefined)
  userRole.persona += '\n\n用户自定义：优先查官方文档。'
  const result = mergeTemplates(base, user, next)
  const mergedRole = result.template.presets.find(preset => preset.id === 'requirements-researcher')
  assert.equal(mergedRole.budgetClass, 'research')
  assert.match(mergedRole.persona, /用户自定义：优先查官方文档。/)
})

test('unmodified 2.7.3 built-ins auto-upgrade all changed built-in templates', () => {
  const previous = builtinTemplateHistory().find(record => record.version === '2.7.3').templates
  const result = planTemplateMigration(structuredClone(previous))
  assert.deepEqual(result.autoUpgraded.map(item => item.id), ['software-development', 'software-testing'])
  assert.equal(result.pending.length, 0)
  for (const target of DEFAULT_TEMPLATES) {
    assert.equal(sameTemplateData(result.templates.find(template => template.id === target.id), target), true)
  }
})

test('unmodified 2.7.4 built-ins auto-upgrade all changed built-in templates', () => {
  const previous = builtinTemplateHistory().find(record => record.version === '2.7.4').templates
  const result = planTemplateMigration(structuredClone(previous))
  assert.deepEqual(result.autoUpgraded.map(item => item.id), ['software-development', 'software-testing'])
  assert.equal(result.pending.length, 0)
  for (const target of DEFAULT_TEMPLATES) {
    assert.equal(sameTemplateData(result.templates.find(template => template.id === target.id), target), true)
  }
})

test('unmodified 2.7.5 built-ins auto-upgrade all changed built-in templates', () => {
  const previous = builtinTemplateHistory().find(record => record.version === '2.7.5').templates
  const result = planTemplateMigration(structuredClone(previous))
  assert.deepEqual(result.autoUpgraded.map(item => item.id), ['software-development', 'software-testing'])
  assert.equal(result.pending.length, 0)
  for (const target of DEFAULT_TEMPLATES) {
    assert.equal(sameTemplateData(result.templates.find(template => template.id === target.id), target), true)
  }
})

test('unmodified 2.7.6 built-ins auto-upgrade only the changed software-development template', () => {
  const previous = builtinTemplateHistory().find(record => record.version === '2.7.6').templates
  const result = planTemplateMigration(structuredClone(previous))
  assert.deepEqual(result.autoUpgraded.map(item => item.id), ['software-development'])
  assert.equal(result.pending.length, 0)
  for (const target of DEFAULT_TEMPLATES) {
    assert.equal(sameTemplateData(result.templates.find(template => template.id === target.id), target), true)
  }
})

test('unmodified 2.7.7 built-ins auto-upgrade only the changed software-development template', () => {
  const previous = builtinTemplateHistory().find(record => record.version === '2.7.7').templates
  const result = planTemplateMigration(structuredClone(previous))
  assert.deepEqual(result.autoUpgraded.map(item => item.id), ['software-development'])
  assert.equal(result.pending.length, 0)
  for (const target of DEFAULT_TEMPLATES) {
    assert.equal(sameTemplateData(result.templates.find(template => template.id === target.id), target), true)
  }
})
