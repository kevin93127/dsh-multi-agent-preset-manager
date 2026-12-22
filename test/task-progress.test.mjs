import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { DEFAULT_TEMPLATES } from '../default-templates.js'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'client.js'), 'utf8')
let loaded
vm.runInNewContext(source, {
  window: { __ModuleLoader__: { load(definition) { loaded = definition } } },
  console,
}, { filename: 'client.js' })
const client = loaded.factory(name => {
  assert.equal(name, 'react')
  return { createElement() {}, useState() {}, useEffect() {}, useRef() {} }
})
const { buildTeamOverview, buildTaskTreeView, leadPresetIdsFromSnapshot } = client.__taskProgressTest

test('task progress is visible only for configured lead preset ids', () => {
  const leads = leadPresetIdsFromSnapshot({ status: 'ready', value: { templates: DEFAULT_TEMPLATES } })
  assert.deepEqual([...leads].sort(), ['devstudio', 'requirements-analysis-lead', 'software-testing-lead', 'web-ui-design-lead'])
  assert.equal(leads.has('devstudio-explorer'), false)
  assert.equal(leadPresetIdsFromSnapshot({ status: 'unavailable' }).size, 0)
})

test('preset settings labels are concise and card badges can wrap instead of overflowing', () => {
  assert.match(source, /isLead \? '主代理 · 新会话可见' : '子代理'/)
  assert.match(source, /主代理 ' \+ totalLeads \+ ' 个 · 新会话可选'/)
  assert.match(source, /子代理角色 ' \+ totalRoles \+ ' 个'\)/)
  assert.equal(source.includes('新模式可见'), false)
  assert.equal(source.includes('新模式可选'), false)
  assert.equal(source.includes('仅后台委派'), false)
  assert.match(source, /\.dsp-cardTop \{[^\n]*flex-wrap:wrap;[^\n]*\}/)
  assert.match(source, /\.dsp-cardTop > div \{ min-width:0; \}/)
})

test('shared tasks summarize completion, in-progress, pending and blocked state', () => {
  const team = {
    enabled: true,
    tasks: [
      { id: 'a', subject: 'Collect requirements', status: 'completed', ready: true, blockedBy: [], ownerName: 'lead' },
      { id: 'b', subject: 'Write tests', status: 'in_progress', ready: true, blockedBy: [], ownerName: 'reviewer/checker' },
      { id: 'c', subject: 'Implement API', status: 'pending', ready: true, blockedBy: [], ownerId: 'worker-a' },
      { id: 'd', subject: 'Acceptance', status: 'pending', ready: false, blockedBy: ['b', 'missing'], ownerName: 'verifier' },
      { id: 'e', subject: 'Historical deleted task', status: 'deleted', ready: false, blockedBy: [] },
    ],
  }
  const view = buildTeamOverview(team)
  assert.deepEqual([view.total, view.completed, view.inProgress, view.pending, view.blocked, view.percent], [4, 1, 1, 2, 1, 25])
  assert.deepEqual(view.rows.map(row => [row.subject, row.status]), [
    ['Write tests', 'in_progress'],
    ['Implement API', 'pending'],
    ['Acceptance', 'blocked'],
    ['Collect requirements', 'completed'],
  ])
  assert.equal(view.rows[1].owner, 'worker-a')
  assert.deepEqual([...view.rows[2].blockedBy], ['Write tests', 'missing'])
  assert.equal(view.rows[3].owner, 'lead')
})

test('empty and disabled shared task boards are distinguishable', () => {
  const disabled = buildTeamOverview(undefined)
  assert.deepEqual([disabled.total, disabled.completed, disabled.percent, disabled.enabled], [0, 0, 0, false])
  const empty = buildTeamOverview({ enabled: true, tasks: [] })
  assert.deepEqual([empty.total, empty.enabled], [0, true])
  const failed = buildTeamOverview({ enabled: true, tasks: [], failure: 'bad task record' })
  assert.equal(failed.failure, 'bad task record')
})

test('requirement tree nests groups and aggregates only their bound leaf tasks', () => {
  const team = {
    enabled: true,
    tasks: [
      { id: 'a', subject: 'Collect requirements', status: 'completed', ready: true, blockedBy: [], ownerName: 'lead' },
      { id: 'b', subject: 'Write tests', status: 'in_progress', ready: true, blockedBy: [], ownerName: 'reviewer/checker' },
      { id: 'c', subject: 'Implement API', status: 'pending', ready: true, blockedBy: [], ownerId: 'worker-a' },
      { id: 'd', subject: 'Acceptance', status: 'pending', ready: false, blockedBy: ['b'], ownerName: 'verifier' },
    ],
  }
  const tree = {
    version: 1,
    nodes: [
      { id: 'R1', parentId: null, title: '登录体验', taskId: null },
      { id: 'G1', parentId: 'R1', title: '前端实现', taskId: null },
      { id: 'L1', parentId: 'G1', title: '', taskId: 'a' },
      { id: 'L2', parentId: 'G1', title: '', taskId: 'b' },
      { id: 'L3', parentId: 'R1', title: '', taskId: 'c' },
      { id: 'R2', parentId: null, title: '验收', taskId: null },
      { id: 'L4', parentId: 'R2', title: '', taskId: 'd' },
    ],
  }
  const view = buildTaskTreeView(tree, buildTeamOverview(team).rows)
  assert.ok(view)
  assert.equal(view.ungrouped.length, 0)
  assert.equal(view.missing.length, 0)
  assert.equal(view.roots.length, 2)
  assert.equal(view.roots[0].title, '登录体验')
  assert.deepEqual([view.roots[0].summary.total, view.roots[0].summary.completed, view.roots[0].summary.percent], [3, 1, 33])
  assert.deepEqual([view.roots[1].summary.total, view.roots[1].summary.blocked], [1, 1])
  const frontend = view.roots[0].children[0]
  assert.equal(frontend.kind, 'group')
  assert.deepEqual([frontend.summary.completed, frontend.summary.inProgress], [1, 1])
  assert.deepEqual([...frontend.children].map(leaf => leaf.row.subject), ['Collect requirements', 'Write tests'])
})

test('flat fallback lists ungrouped tasks and unresolved leaf references without crashing', () => {
  const rows = buildTeamOverview({ enabled: true, tasks: [
    { id: 'a', subject: 'A', status: 'completed', ready: true, blockedBy: [] },
    { id: 'b', subject: 'B', status: 'pending', ready: true, blockedBy: [] },
    { id: 'c', subject: 'C', status: 'pending', ready: true, blockedBy: [] },
  ] }).rows
  assert.equal(buildTaskTreeView(undefined, rows), null)
  assert.equal(buildTaskTreeView({ version: 1, nodes: [] }, rows), null)
  const view = buildTaskTreeView({ version: 1, nodes: [
    { id: 'R1', parentId: null, title: '需求', taskId: null },
    { id: 'L1', parentId: 'R1', title: '任务 A', taskId: 'a' },
    { id: 'L2', parentId: 'R1', title: '已删除任务', taskId: 'gone' },
  ] }, rows)
  assert.ok(view)
  assert.deepEqual([...view.missing], ['gone'])
  assert.equal(view.roots[0].children[1].row, null)
  assert.equal(view.roots[0].children[1].fallbackTitle, '已删除任务')
  assert.deepEqual([...view.ungrouped].map(row => row.key), ['b', 'c'])
})
