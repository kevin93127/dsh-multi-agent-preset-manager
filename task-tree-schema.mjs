/**
 * Requirement-breakdown tree shared by the lead-only tool and its Session projection.
 * Group nodes describe requirements/modules; leaf nodes bind real shared task ids.
 */

export const TASK_TREE_KEY = 'multiAgentTaskTree'
export const TASK_TREE_WRITE_TOOL = 'task_tree_write'
export const TASK_TREE_VERSION = 1
export const MAX_TASK_TREE_NODES = 200
export const MAX_TASK_TREE_DEPTH = 8

export const EMPTY_TASK_TREE = Object.freeze({ version: TASK_TREE_VERSION, nodes: Object.freeze([]) })

const NODE_KEYS = new Set(['id', 'parentId', 'title', 'taskId'])
const MAX_ID = 80
const MAX_TITLE = 200

function optionalText(value, where) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new Error(`${where} must be a string`)
  const text = value.trim()
  if (text.length > MAX_ID * 4) throw new Error(`${where} is too long`)
  return text.length === 0 ? null : text
}

/**
 * Validate and normalize a full replacement payload: `{ nodes: [...] }`.
 * Every node is either a parent group (title + children, no taskId) or a leaf
 * (taskId from a real shared task; optional title used only as fallback).
 */
export function normalizeTaskTree(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('task tree must be an object with a nodes array')
  }
  if (input.version !== undefined && input.version !== TASK_TREE_VERSION) {
    throw new Error(`unsupported task tree version: ${String(input.version)}`)
  }
  const extra = Object.keys(input).filter(key => key !== 'nodes' && key !== 'version')
  if (extra.length > 0) throw new Error(`task tree has unknown field(s): ${extra.join(', ')}`)
  if (!Array.isArray(input.nodes)) throw new Error('task tree.nodes must be an array')
  if (input.nodes.length > MAX_TASK_TREE_NODES) {
    throw new Error(`task tree has ${input.nodes.length} nodes; the maximum is ${MAX_TASK_TREE_NODES}`)
  }
  if (input.nodes.length === 0) return { version: TASK_TREE_VERSION, nodes: [] }

  const byId = new Map()
  const usedTasks = new Set()
  for (const [index, raw] of input.nodes.entries()) {
    const where = `nodes[${index}]`
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${where} must be an object`)
    const unknown = Object.keys(raw).filter(key => !NODE_KEYS.has(key))
    if (unknown.length > 0) throw new Error(`${where} has unknown field(s): ${unknown.join(', ')}`)
    if (typeof raw.id !== 'string' || raw.id.trim() === '') throw new Error(`${where}.id must be a non-empty string`)
    const id = raw.id.trim()
    if (id.length > MAX_ID) throw new Error(`${where}.id is too long`)
    if (byId.has(id)) throw new Error(`duplicate task-tree node id "${id}"`)
    const parentId = optionalText(raw.parentId, `${where}.parentId`)
    const title = optionalText(raw.title, `${where}.title`)
    const taskId = optionalText(raw.taskId, `${where}.taskId`)
    if (title !== null && title.length > MAX_TITLE) throw new Error(`${where}.title is too long`)
    if (title === null && taskId === null) throw new Error(`${where} needs a title (parent group) or a taskId (leaf)`)
    if (taskId !== null) {
      if (usedTasks.has(taskId)) throw new Error(`task "${taskId}" is assigned to more than one leaf`)
      usedTasks.add(taskId)
    }
    byId.set(id, { id, parentId, title: title ?? '', taskId })
  }

  const children = new Map([...byId.keys()].map(id => [id, []]))
  const roots = []
  for (const node of byId.values()) {
    if (node.parentId === null) {
      roots.push(node.id)
      continue
    }
    if (node.parentId === node.id) throw new Error(`node "${node.id}" cannot be its own parent`)
    const parent = byId.get(node.parentId)
    if (parent === undefined) throw new Error(`node "${node.id}" refers to unknown parent "${node.parentId}"`)
    if (parent.taskId !== null) throw new Error(`leaf task "${parent.id}" cannot contain child node "${node.id}"`)
    children.get(parent.id).push(node.id)
  }
  for (const node of byId.values()) {
    if (node.taskId !== null) {
      if (children.get(node.id).length > 0) throw new Error(`leaf task "${node.id}" cannot contain child nodes`)
    } else if (children.get(node.id).length === 0) {
      throw new Error(`parent node "${node.id}" must contain at least one child`)
    }
  }
  if (roots.length === 0) throw new Error('task tree has no root node')

  const seen = new Set()
  const visit = (id, depth, path) => {
    if (path.has(id)) throw new Error(`task tree contains a cycle at "${id}"`)
    if (depth > MAX_TASK_TREE_DEPTH) throw new Error(`task tree is deeper than ${MAX_TASK_TREE_DEPTH} levels`)
    seen.add(id)
    const nextPath = new Set(path)
    nextPath.add(id)
    for (const child of children.get(id)) visit(child, depth + 1, nextPath)
  }
  for (const id of roots) visit(id, 1, new Set())
  if (seen.size !== byId.size) throw new Error('task tree contains nodes that are not reachable from a root')

  return { version: TASK_TREE_VERSION, nodes: [...byId.values()].map(node => ({ ...node })) }
}

/** Counts returned to the model by task_tree_write. */
export function summarizeTaskTree(tree) {
  const nodes = tree?.nodes ?? []
  let groups = 0
  let leaves = 0
  let roots = 0
  for (const node of nodes) {
    if (node.taskId !== null) leaves += 1
    else groups += 1
    if (node.parentId === null) roots += 1
  }
  return { roots, groups, leaves }
}

/**
 * Fold only committed native tool calls: DSH logs every model tool call as a
 * standard `tool/call` event, so the plugin needs no custom session event type
 * (which older/unaware readers would reject) and writes no extra state.
 */
export function projectTaskTreeEvent(state, event) {
  const data = event?.data
  let raw
  if (event?.type === 'tool/call' && data?.name === TASK_TREE_WRITE_TOOL) {
    raw = data.arguments
  } else if (event?.type === 'tool/ptc-dispatch' && data?.name === TASK_TREE_WRITE_TOOL && data?.isError === false) {
    raw = data.arguments
  } else {
    return state
  }
  try {
    const args = typeof raw === 'string' ? JSON.parse(raw) : raw
    return normalizeTaskTree(args)
  } catch {
    return state
  }
}

export const TASK_TREE_GUIDE = `## 需求拆解树（本插件固定要求）

- 必须先拆解再执行：完成必要的需求澄清后，把需求组织成层级树。顶层是用户需求/交付范围，中间层是子需求、模块或阶段，叶子是**最小可交付、可独立验收的任务单元**。父节点只用于分组和汇总进度，不创建共享任务，不派给子代理当执行任务。
- 一个合格叶子应同时满足：只交给一个责任角色；有明确且可独立交付的产物；有可判定的验收标准；不再包含需要继续拆分的子项。太粗的“实现某模块”要继续拆；若一个叶子包含多个可分别验收的产出，也要拆开。简单任务可以只有一个叶子。
- 拆好后，先用 \`team_task_create\` 为每个叶子创建真实共享任务，并填写标题、完整说明与验收标准、blocked_by 和 write_scope。随后调用 \`task_tree_write\` 写入完整树：每个节点有唯一 id，根节点省略 parentId，父节点必须有 title 与子节点，叶子用 taskId 绑定刚创建的真实共享任务 id；不要编造 taskId，不要让两个叶子绑定同一个 taskId，不要给父节点加 taskId。
- 需要检查当前树时调用 \`task_tree_read\`。任务拆分、依赖或叶子变化时，先更新共享任务板，再调用 \`task_tree_write\` 用新树替换旧树。右侧「任务进度」显示这棵树；未被叶子绑定的共享任务会显示为「未归类任务」。
- 只有主代理可以使用拆解树工具；子代理按共享任务板领取叶子任务并回报原生状态。不得把父节点当作已分派的执行任务。`
