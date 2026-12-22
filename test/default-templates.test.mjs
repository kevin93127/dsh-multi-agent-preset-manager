import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_TEMPLATES, ROLE_COMMON } from '../default-templates.js'

test('ships four templates and 22 globally unique presets', () => {
  assert.deepEqual(DEFAULT_TEMPLATES.map(template => template.name), ['软件开发', 'WEB UI设计', '软件测试', '需求分析'])
  const ids = DEFAULT_TEMPLATES.flatMap(template => template.presets.map(preset => preset.id))
  assert.equal(ids.length, 22)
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

test('requirements template encodes the verified-before-decomposition gates', () => {
  const template = DEFAULT_TEMPLATES.find(item => item.id === 'requirements-analysis')
  assert.ok(template)
  assert.equal(template.presets.length, 4)
  assert.match(template.description, /先核实、后拆解/)
  const byId = Object.fromEntries(template.presets.map(preset => [preset.id, preset]))
  assert.deepEqual(byId['requirements-researcher'].capabilities, ['bash'])
  assert.deepEqual(byId['requirements-analyst'].capabilities, ['fsWrite', 'bash'])
  assert.deepEqual(byId['requirements-acceptance-reviewer'].capabilities, [])
  for (const phrase of ['先核实、后拆解', '配置项', '数据补录', '待确认清单', 'workflow_state', 'task_tree_write', '全部原始需求', '用户确认前不得进入开发执行']) {
    assert.ok(byId['requirements-analysis-lead'].persona.includes(phrase), phrase)
  }
  for (const phrase of ['调研不外包', '可取 / 需补 / 做不到 / UNVERIFIED', 'file:line', '术语对照', '只读']) {
    assert.ok(byId['requirements-researcher'].persona.includes(phrase), phrase)
  }
  for (const phrase of ['单一目标、可独立验收、可独立上线', '0.5–3 人日', '背景/现状', '业务规则与口径', '验收要点', '需求单元总览', '待确认清单', '配置与数据清单', '口径与可行性', '界面示意图', '仅为线框，不代表最终视觉']) {
    assert.ok(byId['requirements-analyst'].persona.includes(phrase), phrase)
  }
  for (const phrase of ['原文覆盖', '待确认核实', '术语对齐', '分类正确', '拆分质量', '界面示意', 'UNVERIFIED', 'changes_requested']) {
    assert.ok(byId['requirements-acceptance-reviewer'].persona.includes(phrase), phrase)
  }
})

test('software-testing template encodes the standards-first T0-T8 pipeline and fix closure', () => {
  const template = DEFAULT_TEMPLATES.find(item => item.id === 'software-testing')
  assert.ok(template)
  assert.equal(template.presets.length, 6)
  const byId = Object.fromEntries(template.presets.map(preset => [preset.id, preset]))
  assert.deepEqual(byId['qa-risk-analyst'].capabilities, [])
  assert.deepEqual(byId['qa-case-designer'].capabilities, ['fsWrite'])
  assert.deepEqual(byId['qa-automation-engineer'].capabilities, ['fsWrite', 'strReplaceEditor', 'bash', 'jobs'])
  assert.deepEqual(byId['qa-reviewer'].capabilities, ['bash'])
  assert.deepEqual(byId['qa-fix-engineer'].capabilities, ['fsWrite', 'strReplaceEditor', 'bash', 'jobs'])
  for (const phrase of ['T0 受理与解析', 'T5 测试执行', 'T7 独立复验', 'T8 修复与回归', '七类逐项给', 'PASS / FAIL / BLOCKED', 'S1 阻断', 'B1 测试执行', '未获批准不得派发任何测试执行子代理', 'qa-fix-engineer', 'workflow_state', 'task_tree_write']) {
    assert.ok(byId['software-testing-lead'].persona.includes(phrase), phrase)
  }
  for (const phrase of ['方法选型', '等价类划分', '质量门禁', '环境与数据', '度量口径', '风险清单']) {
    assert.ok(byId['qa-risk-analyst'].persona.includes(phrase), phrase)
  }
  for (const phrase of ['caseId', 'TC-<模块>-<序号>', '覆盖矩阵', '前置条件', '证据要求', 'P0–P3']) {
    assert.ok(byId['qa-case-designer'].persona.includes(phrase), phrase)
  }
  for (const phrase of ['B1', '真实用户入口', '执行记录', '禁止削弱断言', 'PASS', 'FAIL', 'BLOCKED']) {
    assert.ok(byId['qa-automation-engineer'].persona.includes(phrase), phrase)
  }
  for (const phrase of ['B2', 'B4', '复验单', '回归复验单', 'UNVERIFIED', '不得修改任何文件', '全新 `subagent`']) {
    assert.ok(byId['qa-reviewer'].persona.includes(phrase), phrase)
  }
  for (const phrase of ['只有', '用户明确提出修复要求', '根因', '范围白名单', '修复交付单', '不得改测试用例或断言']) {
    assert.ok(byId['qa-fix-engineer'].persona.includes(phrase), phrase)
  }
})
