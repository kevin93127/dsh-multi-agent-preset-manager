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
const { buildTeamOverview, buildTodoOverview, leadPresetIdsFromSnapshot } = client.__taskProgressTest

test('task progress is visible only for configured lead preset ids', () => {
  const leads = leadPresetIdsFromSnapshot({ status: 'ready', value: { templates: DEFAULT_TEMPLATES } })
  assert.deepEqual([...leads].sort(), ['devstudio', 'requirements-analysis-lead', 'software-testing-lead', 'web-ui-design-lead'])
  assert.equal(leads.has('devstudio-explorer'), false)
  assert.equal(leadPresetIdsFromSnapshot({ status: 'unavailable' }).size, 0)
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

test('lead todo list is summarized separately and ordered by remaining work', () => {
  const view = buildTodoOverview([
    { content: 'Write release notes', status: 'pending' },
    { content: 'Inspect call sites', status: 'completed' },
    { content: 'Implement panel', status: 'in_progress' },
    { content: 'Run smoke test', status: 'pending' },
  ])
  assert.deepEqual([view.total, view.completed, view.inProgress, view.pending, view.blocked, view.percent], [4, 1, 1, 2, 0, 25])
  assert.deepEqual(view.rows.map(row => row.subject), ['Implement panel', 'Write release notes', 'Run smoke test', 'Inspect call sites'])
  assert.equal(view.rows[0].owner, null)
  assert.deepEqual([buildTodoOverview(null).total, buildTodoOverview(undefined).rows.length], [0, 0])
})
