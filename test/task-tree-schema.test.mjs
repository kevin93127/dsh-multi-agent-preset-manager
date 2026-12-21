import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EMPTY_TASK_TREE, TASK_TREE_KEY, TASK_TREE_VERSION, TASK_TREE_WRITE_TOOL,
  normalizeTaskTree, projectTaskTreeEvent, summarizeTaskTree,
} from '../task-tree-schema.mjs'

const valid = {
  nodes: [
    { id: 'R1', title: '需求', },
    { id: 'G1', parentId: 'R1', title: '子模块' },
    { id: 'T1', parentId: 'G1', taskId: 'task-1' },
    { id: 'T2', parentId: 'G1', taskId: 'task-2', title: 'fallback' },
    { id: 'T3', parentId: 'R1', taskId: 'task-3' },
  ],
}

test('task tree projection identity is namespaced and versioned', () => {
  assert.equal(TASK_TREE_KEY, 'multiAgentTaskTree')
  assert.equal(TASK_TREE_WRITE_TOOL, 'task_tree_write')
  assert.equal(EMPTY_TASK_TREE.version, TASK_TREE_VERSION)
  assert.deepEqual(EMPTY_TASK_TREE.nodes, [])
})

test('task tree folds only valid native task_tree_write calls and ignores unrelated events', () => {
  const args = { nodes: [{ id: 'R', title: '需求' }, { id: 'L', parentId: 'R', taskId: 'task-1' }] }
  const event = { type: 'tool/call', data: { name: 'task_tree_write', arguments: JSON.stringify(args) } }
  const state = projectTaskTreeEvent(EMPTY_TASK_TREE, event)
  assert.equal(state.nodes.length, 2)
  assert.equal(state.nodes[1].taskId, 'task-1')
  assert.equal(projectTaskTreeEvent(state, { type: 'unrelated/event', data: {} }), state)
  assert.equal(projectTaskTreeEvent(state, { type: 'tool/call', data: { name: 'other', arguments: '{}' } }), state)
  assert.equal(projectTaskTreeEvent(state, { type: 'tool/call', data: { name: 'task_tree_write', arguments: '{bad' } }), state)
  const bad = projectTaskTreeEvent(state, { type: 'tool/call', data: { name: 'task_tree_write', arguments: JSON.stringify({ nodes: [{ id: 'R' }] }) } })
  assert.equal(bad, state)
  const ptcArgs = { nodes: [{ id: 'R2', title: '需求二' }, { id: 'L2', parentId: 'R2', taskId: 'task-2' }] }
  const failed = projectTaskTreeEvent(state, { type: 'tool/ptc-dispatch', data: { name: 'task_tree_write', arguments: ptcArgs, isError: true } })
  assert.equal(failed, state)
  const ptc = projectTaskTreeEvent(state, { type: 'tool/ptc-dispatch', data: { name: 'task_tree_write', arguments: ptcArgs, isError: false } })
  assert.equal(ptc.nodes[0].id, 'R2')
})

test('task tree normalizes group and leaf fields and reports counts', () => {
  const tree = normalizeTaskTree(valid)
  assert.equal(tree.version, 1)
  assert.deepEqual(tree.nodes.map(node => [node.id, node.parentId, node.taskId]), [
    ['R1', null, null], ['G1', 'R1', null], ['T1', 'G1', 'task-1'], ['T2', 'G1', 'task-2'], ['T3', 'R1', 'task-3'],
  ])
  assert.equal(tree.nodes[3].title, 'fallback')
  assert.deepEqual(summarizeTaskTree(tree), { roots: 1, groups: 2, leaves: 3 })
  assert.deepEqual(normalizeTaskTree(tree), tree)
  assert.deepEqual(normalizeTaskTree({ nodes: [] }), { version: 1, nodes: [] })
})

test('task tree rejects malformed hierarchy and duplicate bindings', () => {
  const bad = (nodes, pattern) => assert.throws(() => normalizeTaskTree({ nodes }), pattern)
  bad([{ id: 'R', title: '需求' }], /at least one child/)
  bad([{ id: 'R', title: '需求' }, { id: 'L', parentId: 'missing', taskId: 't' }], /unknown parent/)
  bad([{ id: 'R', title: '需求' }, { id: 'L', parentId: 'R', taskId: 't' }, { id: 'C', parentId: 'L', title: 'child' }], /cannot contain child/)
  bad([{ id: 'L', taskId: 't' }, { id: 'L', taskId: 'u' }], /duplicate task-tree node id/)
  bad([{ id: 'R', title: '需求' }, { id: 'A', parentId: 'R', taskId: 'same' }, { id: 'B', parentId: 'R', taskId: 'same' }], /more than one leaf/)
  bad([{ id: 'R', title: '需求' }, { id: 'L', parentId: 'R', taskId: 't', children: [] }], /unknown field/)
  bad([{ id: 'A', parentId: 'B', title: 'A' }, { id: 'B', parentId: 'A', title: 'B' }], /no root node/)
})

test('task tree enforces depth and node caps', () => {
  const nodes = []
  for (let depth = 1; depth <= 9; depth++) {
    nodes.push({ id: 'G' + depth, title: 'G' + depth, ...(depth > 1 ? { parentId: 'G' + (depth - 1) } : {}) })
  }
  nodes.push({ id: 'T', parentId: 'G9', taskId: 'task-1' })
  assert.throws(() => normalizeTaskTree({ nodes }), /deeper than 8/)
  const many = Array.from({ length: 201 }, (_, index) => ({ id: 'T' + index, taskId: 'task-' + index }))
  assert.throws(() => normalizeTaskTree({ nodes: many }), /maximum is 200/)
})
