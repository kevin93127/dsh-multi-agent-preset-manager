import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_TEMPLATES, ROLE_COMMON } from '../default-templates.js'

test('ships four templates and 21 globally unique presets', () => {
  assert.deepEqual(DEFAULT_TEMPLATES.map(template => template.name), ['软件开发', 'WEB UI设计', '软件测试', '需求分析'])
  const ids = DEFAULT_TEMPLATES.flatMap(template => template.presets.map(preset => preset.id))
  assert.equal(ids.length, 21)
  assert.equal(new Set(ids).size, ids.length)
  assert.equal(ids.includes('standard'), false)
  assert.equal(ids.includes('software-testing'), false)
})

test('each template has one lead and at least three role presets', () => {
  for (const template of DEFAULT_TEMPLATES) {
    assert.equal(template.presets.filter(preset => preset.kind === 'lead').length, 1, template.id)
    assert.ok(template.presets.filter(preset => preset.kind === 'role').length >= 3, template.id)
  }
})

test('built-in roles use only supported capabilities', () => {
  const supported = new Set(['fsWrite', 'strReplaceEditor', 'bash', 'jobs'])
  for (const template of DEFAULT_TEMPLATES) {
    const roles = template.presets.filter(preset => preset.kind === 'role')
    assert.ok(roles.some(role => role.capabilities.length === 0), template.id)
    for (const role of roles) {
      assert.ok(role.persona.length > 40, role.id)
      assert.ok(role.capabilities.every(capability => supported.has(capability)), role.id)
      assert.equal(role.name.includes('DevStudio'), false, role.id)
    }
  }
})

test('shared role rules no longer assume software-development paths', () => {
  assert.equal(ROLE_COMMON.includes('specs/'), false)
  assert.equal(ROLE_COMMON.includes('src/'), false)
  assert.equal(ROLE_COMMON.includes('cua_run_code'), true)
})
