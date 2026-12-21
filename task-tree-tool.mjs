/**
 * Lead-only structured requirement breakdown.
 *
 * The projection is session-scoped and client-visible. Leaf nodes bind real
 * shared team-task ids, so owners/status/blockers keep their single source of
 * truth in DSH's agentTeam projection; this plugin stores only the tree shape.
 */
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  EMPTY_TASK_TREE, TASK_TREE_KEY, TASK_TREE_VERSION,
  normalizeTaskTree, projectTaskTreeEvent, summarizeTaskTree,
} from './task-tree-schema.mjs'

let toolsModule
try {
  toolsModule = await import('@deepseek-ai/dsh-tools')
} catch {
  const fromApp = join(dirname(process.execPath), 'resources', 'app.asar',
    'node_modules', '@deepseek-ai', 'dsh-tools', 'lib', 'index.js')
  toolsModule = await import(pathToFileURL(fromApp).href)
}
let zod
try {
  zod = (await import('zod')).z
} catch {
  const fromApp = join(dirname(process.execPath), 'resources', 'app.asar', 'node_modules', 'zod', 'index.js')
  zod = (await import(pathToFileURL(fromApp).href)).z
}
const { defineTool, ToolArgsError, ToolContextUnavailableError } = toolsModule

export const name = 'multi-agent-task-tree-tool'
export const inject = ['tools', 'sessionProjections']

const nodeSchema = zod.object({
  id: zod.string(),
  parentId: zod.string().nullable(),
  title: zod.string(),
  taskId: zod.string().nullable(),
}).strict()
const treeSchema = zod.object({
  version: zod.literal(TASK_TREE_VERSION),
  nodes: zod.array(nodeSchema),
}).strict()

const TREE_DESCRIPTION = 'Record or replace the complete hierarchical requirement breakdown for this lead session. '
  + 'Use it after confirming the user request and before delegating work. Parent nodes are requirement/module groups. '
  + 'A leaf is the smallest independently deliverable and independently verifiable task unit and MUST set taskId '
  + 'to the real id of a shared team task created with team_task_create. The call replaces the previous tree. '
  + 'Validation rejects duplicate ids/taskIds, missing parents, leaf nodes with children, childless parent nodes, '
  + 'cycles, more than 200 nodes or depth above 8.'

function requireAgent(exec) {
  if (exec.agent === undefined) {
    throw new ToolContextUnavailableError('task_tree tools require an owning agent session')
  }
  return exec.agent
}

function renderCounts(value) {
  return [{
    type: 'text',
    text: `Recorded requirement task tree: ${value.roots} root(s), ${value.groups} group(s), ${value.leaves} minimal task(s).`,
  }]
}

/**
 * Register the write/read tools and their session projection for one lead preset scope.
 */
export async function apply(ctx) {
  const handle = await ctx.sessionProjections.register({
    key: TASK_TREE_KEY,
    stateSchema: treeSchema,
    init: () => EMPTY_TASK_TREE,
    // DSH already records every native tool call with its JSON arguments.
    // Deriving from those standard events avoids introducing a custom event
    // type that older DSH readers would refuse as an unknown required event.
    apply: projectTaskTreeEvent,
    wire: { viewSchema: treeSchema, view: state => state, summary: false },
    stateVersion: 1,
  })

  ctx.tools.register(defineTool({
    name: 'task_tree_write',
    host: 'independent',
    description: TREE_DESCRIPTION,
    parameters: {
      nodes: {
        type: 'array', required: true,
        description: 'Complete flattened tree. Root nodes omit parentId. A leaf sets taskId to an existing shared task id. Every parent node has a title and at least one child; every leaf has no children.',
        items: {
          type: 'object', additionalProperties: false,
          properties: {
            id: { type: 'string', required: true, description: 'Stable tree node id unique within this tree, e.g. R1 or T1.' },
            parentId: { type: 'string', description: 'Parent group node id. Omit on root nodes.' },
            title: { type: 'string', description: 'Short requirement/module title for a group node. Optional fallback title for a leaf; a resolved shared task subject is shown instead.' },
            taskId: { type: 'string', description: 'Only on leaf nodes: the real id returned by team_task_create. Never put taskId on a parent group.' },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          roots: { type: 'integer', required: true },
          groups: { type: 'integer', required: true },
          leaves: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => renderCounts(value),
    },
    execute(args, exec) {
      let tree
      try {
        tree = normalizeTaskTree(args)
      } catch (error) {
        throw new ToolArgsError([error instanceof Error ? error.message : String(error)])
      }
      return Promise.resolve(summarizeTaskTree(tree))
    },
  }))

  ctx.tools.register(defineTool({
    name: 'task_tree_read',
    host: 'independent',
    description: 'Read the current hierarchical requirement breakdown recorded for this lead session. '
      + 'Returns { version, nodes }; nodes is empty before the first task_tree_write.',
    parameters: {},
    output: {
      schema: { type: 'json' },
      render: (_args, value) => [{
        type: 'text',
        text: value.nodes.length === 0 ? 'No requirement task tree has been recorded yet.' : JSON.stringify(value),
      }],
    },
    execute(_args, exec) {
      const agent = requireAgent(exec)
      return Promise.resolve(handle.stateOf(agent.session))
    },
  }))
}
