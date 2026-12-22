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
- 一个合格叶子应同时满足：只交给一个责任角色；有明确且可独立交付的产物；有可判定的验收标准；不再包含需要继续拆分的子项。太粗的“实现某模块”要继续拆；若一个叶子包含多个可分别验收的产出，也要拆开。同时不追求越细越好、不为拆而拆：拆到刚好可独立交付/验收即可；拆后不增加并行度，或任务单/交付单/验收/协调成本高于工作本身的碎任务要合并；确属最小且不可拆的由主代理直接完成并在汇报里说明。简单任务可以只有一个叶子。
- 拆好后，先用 \`team_task_create\` 为每个叶子创建真实共享任务，并在 \`description\` 一次写全：目标、已知事实与文件路径、写入/只读边界、可判定验收标准、验证方式、交付格式、时间/次数上限；缺项由主代理一次补齐，不让子代理多轮追问。随后调用 \`task_tree_write\` 写入完整树：每个节点有唯一 id，根节点省略 parentId，父节点必须有 title 与子节点，叶子用 taskId 绑定刚创建的真实共享任务 id；不要编造 taskId，不要让两个叶子绑定同一个 taskId，不要给父节点加 taskId。
- 并行与唤醒：无依赖且 \`write_scope\` 不重叠的任务同批并行（同一条 assistant 消息并发发起多个 \`subagent\`）；共享文件、共享构建/进程/提交、写范围重叠的任务串行。子任务过小则不拆。前置任务 \`verified\` 并 \`completed\` 后，主代理必须立即用 \`send_message\` 唤醒所有新解锁任务的下游负责人；任务 ready 不会自动启动空闲代理，不能等对方轮询或自行发现。
- 预算与交接：每个叶子绑定的共享任务在 description 写清 \`budget\`（默认调用上限见《协作预算与调用纪律》）；核实/调研类同批最多 3 个；返修或续写前先对照上下文阈值，超过阈值改用同角色全新 \`subagent\` + 交接单，不续旧上下文。
- 验收聚焦结论：只对会改变“通过/不通过”结论或方案、且已登记的断言/AC 判 blocker（或 FAIL）；文档、措辞、排版、编号、风格偏好等不影响结论的瑕疵记观察项，不判 FAIL、不触发整改。独立验收/复验必须用全新 \`subagent\`；整改按《协作预算与调用纪律》选择实例：原负责人实例上下文未超阈值且只是单点小改时用 \`send_message\` 回该实例，否则改用同角色全新 \`subagent\` 并附交接单；保留现有返修/沟通预算、不增轮次；整改后的复验只覆盖 FAIL 项与影响面，不全量重审。文档层观察项不进入整改-复验循环。
- 不因聚焦而省略必需的独立证据：仍要实际执行/读取并给出原始证据；无法验证只能 \`UNVERIFIED\`。
- 需要检查当前树时调用 \`task_tree_read\`。任务拆分、依赖或叶子变化时，先更新共享任务板，再调用 \`task_tree_write\` 用新树替换旧树。右侧「任务进度」显示这棵树；未被叶子绑定的共享任务会显示为「未归类任务」。
- 只有主代理可以使用拆解树工具；子代理按共享任务板领取叶子任务并回报原生状态。不得把父节点当作已分派的执行任务。`
