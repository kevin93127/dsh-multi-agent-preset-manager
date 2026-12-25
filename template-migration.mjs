import { createHash } from 'node:crypto'
import { brotliDecompressSync } from 'node:zlib'
import { DEFAULT_TEMPLATES } from './default-templates.js'
import { BUILTIN_HISTORY_BROTLI } from './template-history.mjs'

export const TEMPLATE_TARGET_VERSION = '2.7.5'
export const TEMPLATE_MIGRATION_SCHEMA = 1

let historyCache

function cloneJson(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value))
}

function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
  }
  return JSON.stringify(value) ?? 'null'
}

export function sameTemplateData(left, right) {
  return canonical(left) === canonical(right)
}

export function templateDigest(template) {
  return createHash('sha256').update(canonical(template)).digest('hex').slice(0, 16)
}

export function builtinTemplateHistory() {
  if (historyCache === undefined) {
    historyCache = JSON.parse(brotliDecompressSync(Buffer.from(BUILTIN_HISTORY_BROTLI, 'base64')).toString('utf8'))
  }
  return historyCache
}

export function emptyMigrationState() {
  return { schemaVersion: TEMPLATE_MIGRATION_SCHEMA, handled: {}, backups: [], pending: [] }
}

export function normalizeMigrationState(raw) {
  const state = raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const handled = state.handled !== null && typeof state.handled === 'object' && !Array.isArray(state.handled)
    ? { ...state.handled }
    : {}
  return {
    schemaVersion: TEMPLATE_MIGRATION_SCHEMA,
    handled,
    backups: Array.isArray(state.backups) ? state.backups : [],
    pending: Array.isArray(state.pending) ? state.pending : [],
  }
}

function shingles(value, size = 4) {
  const text = canonical(value)
  const result = new Set()
  for (let at = 0; at + size <= text.length; at += 1) result.add(text.slice(at, at + size))
  return result
}

function similarity(left, right) {
  const a = shingles(left)
  const b = shingles(right)
  let common = 0
  for (const item of a) if (b.has(item)) common += 1
  return common / Math.max(1, a.size + b.size - common)
}

function bestBaseline(saved, id, history, currentTemplates) {
  const candidates = []
  for (const record of history) {
    const template = record.templates.find(item => item.id === id)
    if (template) candidates.push({ version: record.version, template })
  }
  const current = currentTemplates.find(item => item.id === id)
  if (current) candidates.push({ version: TEMPLATE_TARGET_VERSION, template: current })
  let best = null
  let bestScore = -1
  for (const candidate of candidates) {
    const score = similarity(saved, candidate.template)
    if (score >= bestScore) {
      best = candidate
      bestScore = score
    }
  }
  return best
}

function makePending(saved, target, baseline, merged) {
  return {
    id: saved.id,
    name: saved.name,
    fromVersion: baseline ? baseline.version : 'unknown',
    toVersion: TEMPLATE_TARGET_VERSION,
    targetDigest: templateDigest(target),
    savedDigest: templateDigest(saved),
    newTemplate: cloneJson(target),
    mergedTemplate: merged.template,
    conflicts: merged.conflicts,
    changes: merged.changes,
  }
}

/**
 * Classify saved templates against the current built-ins.
 * Custom templates are returned untouched. Unmodified old defaults are
 * upgraded. Modified built-ins become pending unless this target digest was
 * already decided by the user.
 */
export function planTemplateMigration(templates, options = {}) {
  const state = normalizeMigrationState(options.state)
  const currentTemplates = options.currentTemplates || DEFAULT_TEMPLATES
  const history = options.history || builtinTemplateHistory()
  const currentById = new Map(currentTemplates.map(template => [template.id, template]))
  const nextTemplates = []
  const pending = []
  const autoUpgraded = []

  for (const saved of templates) {
    const target = saved && typeof saved === 'object' ? currentById.get(saved.id) : undefined
    if (!target || sameTemplateData(saved, target)) {
      nextTemplates.push(saved)
      continue
    }
    const wasBuiltin = history.some(record => {
      const old = record.templates.find(template => template.id === saved.id)
      return old !== undefined && sameTemplateData(saved, old)
    })
    if (wasBuiltin) {
      nextTemplates.push(cloneJson(target))
      autoUpgraded.push({ id: saved.id, name: saved.name, toVersion: TEMPLATE_TARGET_VERSION })
      continue
    }
    const targetDigest = templateDigest(target)
    const decision = state.handled[saved.id]
    if (decision && decision.targetDigest === targetDigest) {
      nextTemplates.push(saved)
      continue
    }
    const baseline = bestBaseline(saved, saved.id, history, currentTemplates)
    if (baseline && sameTemplateData(baseline.template, target)) {
      nextTemplates.push(saved)
      continue
    }
    const merged = mergeTemplates(baseline ? baseline.template : target, saved, target)
    nextTemplates.push(saved)
    pending.push(makePending(saved, target, baseline, merged))
  }

  return { templates: nextTemplates, pending, autoUpgraded }
}

/** Compute the minimal config patch a host should write after inspecting saved templates. */
export function buildMigrationUpdate(templates, rawState) {
  const state = normalizeMigrationState(rawState)
  const plan = planTemplateMigration(templates, { state })
  const nextState = { ...state, pending: plan.pending }
  const templatesChanged = !sameTemplateData(templates, plan.templates)
  const stateChanged = !sameTemplateData(state, nextState)
  const patch = {}
  if (templatesChanged) patch.templates = plan.templates
  if (stateChanged) patch.templateMigration = nextState
  return { changed: templatesChanged || stateChanged, templatesChanged, stateChanged, patch, plan }
}

function splitLines(text) {
  return String(text).split('\n')
}

function diffHunks(base, other) {
  const n = base.length
  const m = other.length
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = base[i] === other[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  const hunks = []
  let current = null
  let i = 0
  let j = 0
  function begin() {
    if (current === null) current = { start: i, end: i, lines: [] }
    return current
  }
  while (i < n || j < m) {
    if (i < n && j < m && base[i] === other[j]) {
      if (current !== null) { hunks.push(current); current = null }
      i += 1
      j += 1
    } else if (j < m && (i === n || dp[i][j + 1] > dp[i + 1][j])) {
      begin().lines.push(other[j])
      j += 1
    } else {
      begin().end = i + 1
      i += 1
    }
  }
  if (current !== null) hunks.push(current)
  return hunks
}

function sameLines(left, right) {
  return left.length === right.length && left.every((line, index) => line === right[index])
}

function applyHunks(base, hunks, start, end) {
  const out = []
  let cursor = start
  for (const hunk of hunks) {
    out.push(...base.slice(cursor, hunk.start), ...hunk.lines)
    cursor = hunk.end
  }
  out.push(...base.slice(cursor, end))
  return out
}

/**
 * Line-level diff3. Non-overlapping edits from both sides are combined; an
 * overlapping conflict keeps the user's side and is recorded for the dialog.
 */
export function mergeText3(baseText, userText, nextText) {
  if (userText === baseText) return { text: nextText, conflicts: [], changed: nextText !== baseText }
  if (nextText === baseText) return { text: userText, conflicts: [], changed: false }
  if (userText === nextText) return { text: userText, conflicts: [], changed: false }
  const base = splitLines(baseText)
  const events = [
    ...diffHunks(base, splitLines(userText)).map(hunk => ({ ...hunk, side: 'user' })),
    ...diffHunks(base, splitLines(nextText)).map(hunk => ({ ...hunk, side: 'next' })),
  ].sort((a, b) => a.start - b.start || a.end - b.end)
  const clusters = []
  for (const hunk of events) {
    const last = clusters[clusters.length - 1]
    if (last && hunk.start <= last.end) {
      last.hunks.push(hunk)
      last.end = Math.max(last.end, hunk.end)
    } else {
      clusters.push({ start: hunk.start, end: hunk.end, hunks: [hunk] })
    }
  }
  const out = []
  const conflicts = []
  let cursor = 0
  let changed = false
  for (const cluster of clusters) {
    out.push(...base.slice(cursor, cluster.start))
    const baseSlice = base.slice(cluster.start, cluster.end)
    const userHunks = cluster.hunks.filter(hunk => hunk.side === 'user')
    const nextHunks = cluster.hunks.filter(hunk => hunk.side === 'next')
    const userResult = applyHunks(base, userHunks, cluster.start, cluster.end)
    const nextResult = applyHunks(base, nextHunks, cluster.start, cluster.end)
    if (sameLines(userResult, baseSlice)) {
      out.push(...nextResult)
      if (!sameLines(nextResult, baseSlice)) changed = true
    } else if (sameLines(nextResult, baseSlice) || sameLines(userResult, nextResult)) {
      out.push(...userResult)
    } else {
      out.push(...userResult)
      conflicts.push({ line: cluster.start + 1, lines: Math.max(1, cluster.end - cluster.start) })
    }
    cursor = cluster.end
  }
  out.push(...base.slice(cursor))
  return { text: out.join('\n'), conflicts, changed: changed || !sameLines(out, base) }
}

function mergeStringField(base, user, next, path, report) {
  if (typeof user !== 'string' || typeof next !== 'string') {
    if (next !== base && !sameTemplateData(user, next)) report.conflicts.push(path)
    return user
  }
  if (user === base) {
    if (next !== base) report.changes.push(path)
    return next
  }
  if (next === base || user === next) return user
  const result = mergeText3(base || '', user || '', next)
  if (result.conflicts.length > 0) {
    for (const conflict of result.conflicts) {
      report.conflicts.push(path + ':' + conflict.line + (conflict.lines > 1 ? '-' + (conflict.line + conflict.lines - 1) : ''))
    }
  } else if (result.text !== user) {
    report.changes.push(path)
  }
  return result.text
}

function mergeCapabilities(base, user, next, path, report) {
  if (sameTemplateData(user, base)) {
    if (!sameTemplateData(next, base)) report.changes.push(path)
    return [...next]
  }
  if (sameTemplateData(next, base)) return [...user]
  const baseSet = new Set(base)
  const userSet = new Set(user)
  const nextSet = new Set(next)
  const userAdded = [...userSet].filter(item => !baseSet.has(item))
  const userRemoved = [...baseSet].filter(item => !userSet.has(item))
  const nextAdded = [...nextSet].filter(item => !baseSet.has(item))
  const nextRemoved = [...baseSet].filter(item => !nextSet.has(item))
  const overlaps = userAdded.some(item => nextRemoved.includes(item)) ||
    userRemoved.some(item => nextAdded.includes(item))
  if (overlaps) {
    report.conflicts.push(path)
    return [...user]
  }
  const merged = user.filter(item => !nextRemoved.includes(item))
  for (const item of nextAdded) if (!merged.includes(item)) merged.push(item)
  if (!sameTemplateData(merged, user)) report.changes.push(path)
  return merged
}

function mergePreset(base, user, next, path, report) {
  const out = cloneJson(user)
  for (const field of ['kind', 'name', 'description', 'persona']) {
    if (typeof next[field] !== 'string' && typeof user[field] !== 'string') continue
    out[field] = mergeStringField(base[field] || '', user[field] || '', next[field] || '', path + '.' + field, report)
  }
  if (Array.isArray(user.capabilities) || Array.isArray(next.capabilities)) {
    out.capabilities = mergeCapabilities(base.capabilities || [], user.capabilities || [], next.capabilities || [], path + '.capabilities', report)
  }
  if (next.budgetClass !== undefined || user.budgetClass !== undefined || base.budgetClass !== undefined) {
    if (user.budgetClass === base.budgetClass) {
      if (next.budgetClass !== base.budgetClass) report.changes.push(path + '.budgetClass')
      out.budgetClass = next.budgetClass
    } else if (next.budgetClass !== base.budgetClass && user.budgetClass !== next.budgetClass) {
      report.conflicts.push(path + '.budgetClass')
    }
  }
  return out
}

function mergePresetLists(base, user, next, path, report) {
  const baseIds = new Set(base.map(item => item.id))
  const userIds = new Set(user.map(item => item.id))
  const nextById = new Map(next.map(item => [item.id, item]))
  const baseById = new Map(base.map(item => [item.id, item]))
  const userById = new Map(user.map(item => [item.id, item]))
  const out = []
  for (const local of user) {
    const old = baseById.get(local.id)
    const incoming = nextById.get(local.id)
    if (!old) { out.push(local); continue }
    if (!incoming) {
      if (sameTemplateData(local, old)) continue
      report.conflicts.push(path + '.' + local.id + '（新版删除、本地已改，保留本地）')
      out.push(local)
      continue
    }
    if (sameTemplateData(local, old)) {
      if (!sameTemplateData(incoming, old)) report.changes.push(path + '.' + local.id)
      out.push(cloneJson(incoming))
    } else if (sameTemplateData(incoming, old)) {
      out.push(local)
    } else {
      const before = report.changes.length
      const merged = mergePreset(old, local, incoming, path + '.' + local.id, report)
      if (!sameTemplateData(merged, local) && report.changes.length === before) report.changes.push(path + '.' + local.id)
      out.push(merged)
    }
  }
  for (const incoming of next) {
    if (baseIds.has(incoming.id)) continue
    if (userIds.has(incoming.id)) {
      report.conflicts.push(path + '.' + incoming.id + '（新版新增同 id，保留本地）')
      continue
    }
    report.changes.push(path + '.' + incoming.id)
    out.push(cloneJson(incoming))
  }
  return out
}

/** Merge a built-in's new defaults onto a user's modified template. */
export function mergeTemplates(base, user, next) {
  const report = { conflicts: [], changes: [] }
  const out = cloneJson(user)
  for (const field of ['name', 'description']) {
    out[field] = mergeStringField(base[field] || '', user[field] || '', next[field] || '', user.id + '.' + field, report)
  }
  if (sameTemplateData(user.presets, base.presets)) {
    if (!sameTemplateData(next.presets, user.presets)) report.changes.push(user.id + '.presets')
    out.presets = cloneJson(next.presets)
  } else if (!sameTemplateData(next.presets, base.presets)) {
    out.presets = mergePresetLists(base.presets, user.presets, next.presets, user.id, report)
  }
  return { template: out, conflicts: report.conflicts, changes: [...new Set(report.changes)] }
}
