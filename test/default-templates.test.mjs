import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { COLLAB_GUIDE, DEFAULT_TEMPLATES, ROLE_COMMON } from '../default-templates.js'
import { TASK_TREE_GUIDE } from '../task-tree-schema.mjs'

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

test('shared task-tree and role rules encode efficient dispatch, wakeups and focused acceptance', () => {
  for (const phrase of ['不追求越细越好', '不为拆而拆', '协调成本', '一次写全', 'send_message', 'ready 不会自动启动', '观察项', '只覆盖 FAIL 项与影响面', '原负责人实例']) {
    assert.ok(TASK_TREE_GUIDE.includes(phrase), phrase)
  }
  for (const phrase of ['一次列明缺项', '能自行查证', '只修 FAIL', '不复述过程', 'send_message', '观察项', '原负责人实例', '不全量重审']) {
    assert.ok(ROLE_COMMON.includes(phrase), phrase)
  }
})

test('every lead persona carries batch dispatch, verified wakeup and focused remediation rules', () => {
  const leads = Object.fromEntries(DEFAULT_TEMPLATES.map(template => [template.id, template.presets.find(preset => preset.kind === 'lead')]))
  for (const phrase of ['一页自包含任务单', '同批并行', 'send_message', 'ready 不会自动启动', '只覆盖 FAIL 项与影响面', '文档层观察项不进入整改-复验循环']) {
    assert.ok(leads['software-development'].persona.includes(phrase), 'software-development: ' + phrase)
  }
  for (const phrase of ['协作与效率', '不为拆而拆', '同批并行', 'send_message', 'ready 不会自动启动', '原设计师实例', '只覆盖 blocker/FAIL 项与影响面']) {
    assert.ok(leads['web-ui-design'].persona.includes(phrase), 'web-ui-design: ' + phrase)
  }
  for (const phrase of ['账号/数据/端口/构建不冲突的批次同批并行', 'send_message', 'ready 不会自动启动', '原执行负责人实例', '原修复者实例', '文档层观察项不重开复验']) {
    assert.ok(leads['software-testing'].persona.includes(phrase), 'software-testing: ' + phrase)
  }
  for (const phrase of ['原文条款/版本与文件路径', '多个 `requirements-researcher` 同批并行', '不为碎问题另开代理', 'send_message', 'ready 不会自动启动', '原 analyst 实例', '只覆盖 blocker 与影响面']) {
    assert.ok(leads['requirements-analysis'].persona.includes(phrase), 'requirements-analysis: ' + phrase)
  }
})

test('reviewers, verifier, coder and designers keep acceptance focused without weakening evidence', () => {
  const presets = Object.fromEntries(DEFAULT_TEMPLATES.flatMap(template => template.presets).map(preset => [preset.id, preset]))
  for (const phrase of ['blocker 仅限有证据且会改变', '观察项', '不判 blocker', '只覆盖 blocker/FAIL 项与影响面', '全新 `subagent`', 'send_message']) {
    assert.ok(presets['devstudio-reviewer'].persona.includes(phrase), 'devstudio-reviewer: ' + phrase)
  }
  for (const phrase of ['按工单/项目约定只运行与本次验收相关的必需检查', '不为形式重复全量跑无关项', '`compile`、`typecheck`、`lint`、`tests`、`schema`', 'UNVERIFIED']) {
    assert.ok(presets['devstudio-verifier'].persona.includes(phrase), 'devstudio-verifier: ' + phrase)
  }
  assert.ok(presets['devstudio-coder'].persona.includes('最短可复现验证步骤与预期结果'))
  for (const phrase of ['原设计师实例', '只覆盖 blocker/FAIL 项与影响面', '观察项', '不因聚焦省略必需独立证据']) {
    assert.ok(presets['web-ui-accessibility-reviewer'].persona.includes(phrase), 'web-ui-accessibility-reviewer: ' + phrase)
  }
  for (const id of ['web-ui-interaction-designer', 'web-ui-visual-designer']) {
    assert.ok(presets[id].persona.includes('可复核证据（file:line 或文件章节）'))
    assert.ok(presets[id].persona.includes('已满足 AC 的自查'))
  }
  for (const phrase of ['只覆盖上一轮 FAIL 项与影响面', '文档层观察项不重开复验', '全新 `subagent`']) {
    assert.ok(presets['qa-reviewer'].persona.includes(phrase), 'qa-reviewer: ' + phrase)
  }
  for (const phrase of ['只对会改变需求基线结论或可交付性', '文档层瑕疵记观察项', '不进入整改-复验循环', '只复核 blocker/FAIL 项与影响面', '不得因此降低原文覆盖']) {
    assert.ok(presets['requirements-acceptance-reviewer'].persona.includes(phrase), 'requirements-acceptance-reviewer: ' + phrase)
  }
})

test('requirements template asks the user to choose minimal or functional-module granularity', () => {
  const template = DEFAULT_TEMPLATES.find(item => item.id === 'requirements-analysis')
  assert.ok(template)
  assert.match(template.description, /最小粒度.*功能模块粒度/)
  const byId = Object.fromEntries(template.presets.map(preset => [preset.id, preset]))
  for (const id of ['requirements-analysis-lead', 'requirements-analyst', 'requirements-acceptance-reviewer']) {
    assert.ok(byId[id].persona.includes('granularity'), id)
    assert.ok(byId[id].persona.includes('最小粒度'), id)
    assert.ok(byId[id].persona.includes('功能模块粒度'), id)
  }
  for (const phrase of ['ask_user_question', '不得自行默认', 'granularity: minimal', 'granularity: module', '一个在系统中独立可识别的功能模块为一个需求单元', 'U01-01', '不再把 0.5–3 人日或“一个人可认领”当作单元硬门槛', '两种粒度不得混用', '写入每张任务单、需求说明书封面与需求单元总览']) {
    assert.ok(byId['requirements-analysis-lead'].persona.includes(phrase), 'lead: ' + phrase)
  }
  for (const phrase of ['`minimal`：最小粒度', '`module`：功能模块粒度', '五条全中才算合格需求单元', 'Uxx-01', '不再把 0.5–3 人日、一个人可认领当作功能模块单元的硬门槛', '模块级界面示意', 'granularity: minimal | module', '原口径列入配置与数据清单']) {
    assert.ok(byId['requirements-analyst'].persona.includes(phrase), 'analyst: ' + phrase)
  }
  for (const phrase of ['先核对粒度模式', '缺失、冲突或混用即 blocker（FAIL）', '拆分质量（按所选粒度）', '不得以单元超过 0.5–3 人日', '把同一全局配置面的配置项拆成多个单元', '封面/总览标注用户选定的拆分粒度']) {
    assert.ok(byId['requirements-acceptance-reviewer'].persona.includes(phrase), 'reviewer: ' + phrase)
  }
})

test('requirements template keeps confirmations business-only and records evidence-confirmed wording separately', () => {
  const template = DEFAULT_TEMPLATES.find(item => item.id === 'requirements-analysis')
  assert.ok(template)
  assert.ok(template.description.includes('已取证确证口径'))
  const byId = Object.fromEntries(template.presets.map(preset => [preset.id, preset]))
  for (const id of Object.keys(byId)) {
    assert.ok(byId[id].persona.includes('已取证确证口径'), id)
  }
  for (const phrase of ['待确认项只留给业务会议', '原文确实没说清', '经现有系统、代码、配置、数据和原文语义仍不能确证', '可配置的阈值、名单、授权、映射、默认值等即使需要业务提供初始值', '可修改的预设值', '不因此阻塞开发', '已取证确证口径不能只删不记', '本页不是待确认清单：已移出待业务确认范围，会议不再重复询问', '原词/概念、原文哪里不清楚、取证后的确证口径（采用结论）、证据（代码路径/数据）、应用在哪些规则或子项、结论标签', '口径与可行性、已取证确证口径、界面示意图', '属于 blocker']) {
    assert.ok(byId['requirements-analysis-lead'].persona.includes(phrase), 'lead: ' + phrase)
  }
  for (const phrase of ['evidence_confirmed_clarifications', '原词/概念', '原文哪里不清楚', '取证后的确证口径（采用结论）', '证据（代码路径/数据）', '应用在哪些规则或子项', '结论标签', '只是推断']) {
    assert.ok(byId['requirements-researcher'].persona.includes(phrase), 'researcher: ' + phrase)
  }
  for (const phrase of ['固定页「已取证确证口径」', '备选口径', '口径与可行性 → 已取证确证口径 → 界面示意图', '本页不是待确认清单：已移出待业务确认范围，会议不再重复询问', '不要把已确证内容继续留在待确认清单，也不要只删除不留记录', '待确认完整且只含无法自证且必须业务拍板的原文疑点']) {
    assert.ok(byId['requirements-analyst'].persona.includes(phrase), 'analyst: ' + phrase)
  }
  for (const phrase of ['已取证确证口径专页', '配置项（即使需业务给初始值）', '把推断写成确证，均 FAIL', '已取证确证口径、界面示意图', '结论标签']) {
    assert.ok(byId['requirements-acceptance-reviewer'].persona.includes(phrase), 'reviewer: ' + phrase)
  }
})

test('shared collaboration guide fixes one-round rework, context handoff and call budgets', () => {
  for (const phrase of ['协作预算与调用纪律', '核实/调研类 ≤150 次模型调用', '验收类 ≤100 次', '分析/实现类 ≤250 次', '到 80% 仍未收口', '默认最多 1 轮整改', '一次列全所有 blocker/FAIL 与观察项', '20 万 token', '30 万 token', '交接单', '同角色的全新 `subagent`', '`timeout_ms` 不小于 60000', '`team_task_*` 只在状态迁移', '共享索引', '不全量重读原文/PNG']) {
    assert.ok(COLLAB_GUIDE.includes(phrase), phrase)
  }
})

test('rework and handoff rules are aligned across shared guides and default templates', () => {
  assert.ok(ROLE_COMMON.includes('默认总修订预算最多 1 轮'))
  assert.ok(ROLE_COMMON.includes('整改按《协作预算与调用纪律》选择实例'))
  assert.ok(ROLE_COMMON.includes('交接单'))
  assert.ok(TASK_TREE_GUIDE.includes('默认调用上限见《协作预算与调用纪律》'))
  assert.ok(TASK_TREE_GUIDE.includes('核实/调研类同批最多 3 个'))
  assert.ok(TASK_TREE_GUIDE.includes('交接单'))
  const byId = Object.fromEntries(DEFAULT_TEMPLATES.flatMap(template => template.presets).map(preset => [preset.id, preset]))
  for (const phrase of ['同一任务默认最多再修订 **1 轮**', '原 coder 实例上下文未超阈值', '交接单']) {
    assert.ok(byId.devstudio.persona.includes(phrase), 'devstudio: ' + phrase)
  }
  for (const phrase of ['默认最多 1 轮', '原设计师实例上下文未超阈值', '交接单']) {
    assert.ok(byId['web-ui-design-lead'].persona.includes(phrase), 'web-ui-design-lead: ' + phrase)
  }
  for (const phrase of ['同一任务默认最多再修订 1 轮', '原执行负责人实例上下文未超阈值', '原修复者实例上下文未超阈值']) {
    assert.ok(byId['software-testing-lead'].persona.includes(phrase), 'software-testing-lead: ' + phrase)
  }
  for (const phrase of ['同一任务默认最多再修订 1 轮', '原 analyst 实例上下文未超阈值']) {
    assert.ok(byId['requirements-analysis-lead'].persona.includes(phrase), 'requirements-analysis-lead: ' + phrase)
  }
  for (const [id, preset] of Object.entries(byId)) {
    assert.equal(preset.persona.includes('最多再修订 2 轮'), false, id)
    assert.equal(preset.persona.includes('最多再修订 **2 轮**'), false, id)
    assert.equal(preset.persona.includes('最多两轮'), false, id)
    assert.equal(preset.persona.includes('保留上下文'), false, id)
    assert.equal(preset.persona.includes('整改用 `send_message` 回原'), false, id)
  }
  assert.equal(ROLE_COMMON.includes('保留上下文'), false)
  assert.equal(TASK_TREE_GUIDE.includes('保留上下文'), false)
})

test('index appends the fixed collaboration guide to every lead and role persona', () => {
  const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  assert.ok(source.includes("import { COLLAB_GUIDE, DEFAULT_TEMPLATES, PLAN_SECTION, ROLE_COMMON } from './default-templates.js'"))
  assert.ok(source.includes('personaRow(`${preset.persona}${ROLE_COMMON}\\n\\n${COLLAB_GUIDE}`)'))
  assert.ok(source.includes('personaRow(`${preset.persona}\\n\\n${TASK_TREE_GUIDE}\\n\\n${COLLAB_GUIDE}`)'))
})
