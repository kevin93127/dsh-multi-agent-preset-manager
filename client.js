/* Multi-agent orchestration preset manager — dedicated settings panel (browser half). */
window.__ModuleLoader__.load({
  id: 'dsh-multi-agent-preset-manager',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    const NS = 'multi-agent-preset-manager'
    const RESERVED = new Set(['standard', 'chat', 'ptc', 'minimal', 'cordis'])
    const CAPABILITIES = [
      { key: 'fsWrite', label: '可写文件工具', hint: 'tool-fs：write / edit / apply_patch' },
      { key: 'strReplaceEditor', label: 'str_replace_editor', hint: '独立字符串替换编辑器' },
      { key: 'bash', label: 'bash 终端（高权限、可写）', hint: '可运行命令并写文件，不是只读沙箱；只用于工单授权范围' },
      { key: 'jobs', label: '后台任务工具', hint: 'bash 可后台运行；可使用 job_kill / job_list / job_output' },
      { key: 'webRead', label: '只读联网', hint: 'web_search / web_fetch；外部网页是不可信数据，须注明来源与日期' },
      { key: 'officeRead', label: 'Office 只读审阅', hint: '加载 office 技能后只读使用 document_render / document_convert，不授予编辑能力' },
    ]
    const BUDGET_CLASSES = [
      { key: 'research', label: '核实/调研类', limit: 150 },
      { key: 'acceptance', label: '验收类', limit: 100 },
      { key: 'build', label: '分析/实现类', limit: 250 },
    ]
    const DEFAULT_BUDGET_BY_ROLE = {
      'devstudio-explorer': 'research', 'devstudio-architect': 'build', 'devstudio-coder': 'build', 'devstudio-reviewer': 'acceptance', 'devstudio-ui-reviewer': 'acceptance', 'devstudio-verifier': 'acceptance', 'devstudio-doc-writer': 'build',
      'web-ui-researcher': 'research', 'web-ui-interaction-designer': 'build', 'web-ui-visual-designer': 'build', 'web-ui-accessibility-reviewer': 'acceptance',
      'qa-risk-analyst': 'research', 'qa-case-designer': 'build', 'qa-automation-engineer': 'build', 'qa-reviewer': 'acceptance', 'qa-fix-engineer': 'build',
      'requirements-researcher': 'research', 'requirements-analyst': 'build', 'requirements-acceptance-reviewer': 'acceptance',
    }
    function budgetOf(preset) {
      const wanted = preset.budgetClass || DEFAULT_BUDGET_BY_ROLE[preset.id] || 'build'
      return BUDGET_CLASSES.find(item => item.key === wanted) || BUDGET_CLASSES[2]
    }
    const NEW_ROLE_PERSONA = '你是该模板的子代理角色，按 Lead 的工单和共享任务板完成分配的工作。权限与职责以工单及当前启用的工具为准，不得越过工具白名单和 write_scope；遇到权限不足、需求冲突、预算耗尽或待拍板事项，停止并上报 Lead。'
    const NEW_LEAD_PERSONA = '你是该模板的主代理 Lead，负责理解用户目标、拆分任务、委派子代理并整合可验证的交付。你是唯一面向用户的代理，需求取舍和敏感操作先通过 ask_user_question 交人类决定。调用 subagent 时必须显式传 agent_preset 且只能选择当前工具 schema 的 agent_preset 枚举；不要亲自代替子代理完成其专门工作，不要把未验证内容说成已通过。'

    const CSS = `
      .dsp-root { display:flex; flex-direction:column; gap:18px; width:100%; max-width:860px; color:var(--dsw-alias-label-primary); font-size:14px; line-height:22px; }
      .dsp-root * { box-sizing:border-box; }
      .dsp-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; flex-wrap:wrap; }
      .dsp-title { margin:0 0 4px; font-size:18px; line-height:26px; font-weight:600; }
      .dsp-intro { margin:0; color:var(--dsw-alias-label-tertiary); max-width:600px; }
      .dsp-toolbar { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
      .dsp-templateBar { display:flex; gap:6px; flex-wrap:wrap; align-items:stretch; }
      .dsp-templateTab { appearance:none; border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.35)); border-radius:11px; background:transparent; color:var(--dsw-alias-label-primary); padding:6px 12px; font:inherit; font-size:13px; line-height:19px; cursor:pointer; text-align:left; }
      .dsp-templateTab:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }
      .dsp-templateTab[aria-selected='true'] { border-color:var(--dsw-alias-border-selected, #4b8df8); background:var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08)); font-weight:600; }
      .dsp-templateTabCount { display:block; color:var(--dsw-alias-label-tertiary); font-size:10px; line-height:16px; font-weight:400; }
      .dsp-templateBarAdd { border-style:dashed; color:var(--dsw-alias-label-secondary, inherit); }
      .dsp-templateHead { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; flex-wrap:wrap; border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.3)); border-radius:14px; padding:12px 14px; }
      .dsp-templateName { margin:0; font-size:15px; font-weight:600; }
      .dsp-templateDesc { margin:4px 0 0; color:var(--dsw-alias-label-secondary, inherit); font-size:12px; line-height:19px; }
      .dsp-summary { display:flex; gap:8px; flex-wrap:wrap; align-items:center; color:var(--dsw-alias-label-tertiary); font-size:12px; }
      .dsp-pill { display:inline-flex; align-items:center; gap:4px; border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.35)); border-radius:999px; padding:1px 8px; line-height:19px; white-space:nowrap; }
      .dsp-pillLead { border-color:var(--dsw-alias-border-selected, #4b8df8); color:var(--dsw-alias-label-primary); font-weight:600; }
      .dsp-pillDirty { color:var(--dsw-alias-state-warning-primary, #d79a21); }
      .dsp-leadPanel { border:1px solid var(--dsw-alias-border-selected, #4b8df8); background:var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08)); border-radius:16px; padding:14px; display:flex; flex-direction:column; gap:10px; }
      .dsp-rolePanel { border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.3)); border-radius:16px; padding:14px; display:flex; flex-direction:column; gap:10px; }
      .dsp-sectionHead { display:flex; align-items:baseline; justify-content:space-between; gap:10px; flex-wrap:wrap; }
      .dsp-sectionTitle { margin:0; font-size:15px; line-height:22px; font-weight:600; display:flex; align-items:center; gap:8px; }
      .dsp-sectionHint { color:var(--dsw-alias-label-tertiary); font-size:12px; }
      .dsp-cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(250px,1fr)); gap:10px; }
      .dsp-card { min-width:0; border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.3)); border-radius:12px; padding:12px; background:var(--dsw-alias-settings-card-fill, rgba(127,127,127,.05)); display:flex; flex-direction:column; gap:8px; }
      .dsp-leadPanel .dsp-card { background:var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08)); }
      .dsp-cardTop { display:flex; gap:10px; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; }
      .dsp-cardTop > div { min-width:0; }
      .dsp-cardName { font-weight:600; font-size:14px; line-height:21px; overflow-wrap:anywhere; }
      .dsp-id { margin-left:6px; color:var(--dsw-alias-label-tertiary); font-family:ui-monospace,SFMono-Regular,Consolas,monospace; font-size:11px; font-weight:400; white-space:nowrap; }
      .dsp-badge { flex:none; display:inline-flex; align-items:center; border-radius:999px; padding:1px 8px; font-size:11px; font-weight:600; line-height:19px; white-space:nowrap; }
      .dsp-badgeLead { background:var(--dsw-alias-state-business-primary, #356fd4); color:var(--dsw-alias-label-on-business, #fff); }
      .dsp-badgeRole { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.16)); color:var(--dsw-alias-label-secondary, inherit); }
      .dsp-desc { margin:0; color:var(--dsw-alias-label-secondary, inherit); font-size:13px; line-height:20px; overflow-wrap:anywhere; }
      .dsp-meta { display:flex; flex-wrap:wrap; gap:5px; color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:18px; }
      .dsp-chip { border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.3)); border-radius:6px; padding:0 6px; }
      .dsp-cardFoot { display:flex; align-items:center; gap:6px; margin-top:auto; padding-top:2px; }
      .dsp-spacer { flex:1; }
      .dsp-btn { appearance:none; border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.4)); border-radius:8px; background:transparent; color:var(--dsw-alias-label-primary); padding:4px 10px; font:inherit; font-size:12px; line-height:20px; cursor:pointer; white-space:nowrap; }
      .dsp-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }
      .dsp-btn:disabled { opacity:.42; cursor:not-allowed; }
      .dsp-btnPrimary { background:var(--dsw-alias-state-business-primary, #356fd4); color:var(--dsw-alias-label-on-business, #fff); border-color:transparent; font-weight:600; padding-left:15px; padding-right:15px; }
      .dsp-btnPrimary:hover:not(:disabled) { filter:brightness(1.08); background:var(--dsw-alias-state-business-primary, #356fd4); }
      .dsp-btnDanger { color:var(--dsw-alias-state-error-primary, #d65a5a); }
      .dsp-btnGhost { border-color:transparent; color:var(--dsw-alias-label-secondary, inherit); }
      .dsp-btn:focus-visible, .dsp-input:focus-visible, .dsp-textarea:focus-visible, .dsp-check input:focus-visible { outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4b8df8)); outline-offset:1px; }
      .dsp-note { border-radius:10px; padding:8px 10px; font-size:12px; line-height:19px; }
      .dsp-noteInfo { color:var(--dsw-alias-label-secondary, inherit); background:var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08)); }
      .dsp-noteError { color:var(--dsw-alias-state-error-primary, #d65a5a); border:0.5px solid var(--dsw-alias-state-error-primary, #d65a5a); }
      .dsp-noteSuccess { color:var(--dsw-alias-state-success-primary, #2f9d72); border:0.5px solid var(--dsw-alias-state-success-primary, #2f9d72); }
      .dsp-empty { padding:28px 12px; text-align:center; color:var(--dsw-alias-label-tertiary); border:1px dashed var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.4)); border-radius:12px; }
      .dsp-modalBackdrop { position:fixed; inset:0; z-index:1500; background:rgba(0,0,0,.42); display:flex; align-items:center; justify-content:center; padding:22px; }
      .dsp-modal { width:min(680px, calc(100vw - 44px)); max-height:calc(100vh - 44px); display:flex; flex-direction:column; border-radius:16px; border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.4)); background:var(--dsw-alias-bg-layer-1, #1f1f21); color:var(--dsw-alias-label-primary); box-shadow:0 18px 60px rgba(0,0,0,.45); overflow:hidden; }
      .dsp-modalHead { display:flex; justify-content:space-between; align-items:center; padding:16px 18px 10px; }
      .dsp-modalTitle { margin:0; font-size:16px; font-weight:600; }
      .dsp-modalBody { padding:4px 18px 14px; overflow:auto; display:flex; flex-direction:column; gap:12px; }
      .dsp-modalFoot { border-top:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.3)); padding:12px 18px; display:flex; justify-content:flex-end; gap:8px; align-items:center; }
      .dsp-migOptions { display:flex; flex-direction:column; gap:8px; }
      .dsp-migOption { appearance:none; width:100%; text-align:left; border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.4)); border-radius:11px; background:transparent; color:var(--dsw-alias-label-primary); padding:9px 12px; font:inherit; cursor:pointer; }
      .dsp-migOption:hover:not(:disabled) { border-color:var(--dsw-alias-border-selected, #4b8df8); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }
      .dsp-migOption:disabled { opacity:.48; cursor:not-allowed; }
      .dsp-migOption strong { display:block; font-size:13px; line-height:20px; }
      .dsp-migOption span { display:block; color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:18px; margin-top:2px; }
      .dsp-migItem { border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.35)); border-radius:10px; padding:8px 10px; display:flex; flex-direction:column; gap:2px; }
      .dsp-migItem strong { font-size:13px; }
      .dsp-migItem span { color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:18px; }
      .dsp-formRow { display:flex; flex-direction:column; gap:4px; }
      .dsp-label { font-size:12px; font-weight:600; color:var(--dsw-alias-label-secondary, inherit); }
      .dsp-hint { margin:0; font-size:11px; color:var(--dsw-alias-label-tertiary); line-height:18px; }
      .dsp-input, .dsp-textarea { width:100%; color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-2, rgba(127,127,127,.1)); border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.45)); border-radius:8px; padding:7px 9px; font:inherit; font-size:13px; line-height:21px; }
      .dsp-input:disabled { opacity:.58; }
      .dsp-textarea { resize:vertical; min-height:64px; }
      .dsp-persona { min-height:220px; font-size:12px; line-height:19px; }
      .dsp-radios { display:flex; gap:8px; flex-wrap:wrap; }
      .dsp-radio { display:flex; gap:7px; align-items:flex-start; border:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.4)); border-radius:10px; padding:8px 10px; flex:1; min-width:220px; cursor:pointer; }
      .dsp-radio:has(input:checked) { border-color:var(--dsw-alias-border-selected, #4b8df8); background:var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08)); }
      .dsp-radio strong { display:block; font-size:12px; }
      .dsp-radio span { display:block; font-size:11px; color:var(--dsw-alias-label-tertiary); line-height:17px; }
      .dsp-checks { display:grid; grid-template-columns:1fr 1fr; gap:7px; }
      .dsp-check { display:flex; gap:7px; align-items:flex-start; font-size:12px; padding:7px 9px; border-radius:8px; background:var(--dsw-alias-bg-layer-2, rgba(127,127,127,.08)); cursor:pointer; }
      .dsp-check small { display:block; color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:17px; }
      .dsp-errorText { color:var(--dsw-alias-state-error-primary, #d65a5a); font-size:12px; margin-right:auto; }
      @media (max-width:560px) { .dsp-checks { grid-template-columns:1fr; } .dsp-modalBackdrop { padding:10px; } .dsp-modal { width:calc(100vw - 20px); max-height:calc(100vh - 20px); } }
    `

    const TASK_CSS = `
      .dsp-task { display:flex; flex-direction:column; gap:12px; min-width:0; color:var(--dsw-alias-label-primary); font-size:12px; line-height:18px; }
      .dsp-task * { box-sizing:border-box; }
      .dsp-taskGroup { display:flex; flex-direction:column; gap:6px; min-width:0; }
      .dsp-taskGroup + .dsp-taskGroup { border-top:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.3)); padding-top:11px; }
      .dsp-taskGroupHead { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
      .dsp-taskGroupTitle { margin:0; font-size:13px; line-height:20px; font-weight:600; }
      .dsp-taskCount { flex:none; color:var(--dsw-alias-label-tertiary); font-size:11px; font-variant-numeric:tabular-nums; white-space:nowrap; }
      .dsp-taskTrack { width:100%; height:6px; overflow:hidden; border-radius:999px; background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.16)); }
      .dsp-taskFill { height:100%; border-radius:inherit; background:var(--dsw-alias-state-business-primary, #356fd4); }
      .dsp-taskStats { display:flex; flex-wrap:wrap; gap:2px 10px; color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:17px; font-variant-numeric:tabular-nums; }
      .dsp-taskStat { white-space:nowrap; }
      .dsp-taskStat[data-status='completed'] { color:var(--dsw-alias-state-success-primary, #2f9d72); }
      .dsp-taskStat[data-status='in_progress'] { color:var(--dsw-alias-state-business-primary, #356fd4); }
      .dsp-taskStat[data-status='blocked'] { color:var(--dsw-alias-state-warning-primary, #d79a21); }
      .dsp-taskList { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:6px; min-width:0; }
      .dsp-taskItem { display:flex; align-items:flex-start; gap:7px; min-width:0; }
      .dsp-taskDot { flex:none; width:8px; height:8px; margin-top:5px; border-radius:50%; background:var(--dsw-alias-label-tertiary, #999); }
      .dsp-taskDot[data-status='completed'] { background:var(--dsw-alias-state-success-primary, #2f9d72); }
      .dsp-taskDot[data-status='in_progress'] { background:var(--dsw-alias-state-business-primary, #356fd4); }
      .dsp-taskDot[data-status='blocked'] { background:var(--dsw-alias-state-warning-primary, #d79a21); }
      .dsp-taskDot[data-status='pending'] { background:transparent; box-shadow:inset 0 0 0 1px var(--dsw-alias-label-tertiary, #999); }
      .dsp-taskDot[data-status='missing'] { background:var(--dsw-alias-state-error-primary, #d65a5a); }
      .dsp-taskBody { display:flex; flex-direction:column; gap:1px; min-width:0; flex:1; }
      .dsp-taskSubject { color:var(--dsw-alias-label-primary); overflow-wrap:anywhere; }
      .dsp-taskItem[data-status='completed'] .dsp-taskSubject { color:var(--dsw-alias-label-tertiary); }
      .dsp-taskMeta { display:flex; flex-wrap:wrap; gap:0 6px; color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:16px; overflow-wrap:anywhere; }
      .dsp-taskStatus[data-status='completed'] { color:var(--dsw-alias-state-success-primary, #2f9d72); }
      .dsp-taskStatus[data-status='in_progress'] { color:var(--dsw-alias-state-business-primary, #356fd4); }
      .dsp-taskStatus[data-status='blocked'] { color:var(--dsw-alias-state-warning-primary, #d79a21); }
      .dsp-taskStatus[data-status='missing'] { color:var(--dsw-alias-state-error-primary, #d65a5a); }
      .dsp-taskEmptyHint { color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:17px; overflow-wrap:anywhere; }
      .dsp-taskAlert { padding:5px 7px; border-radius:6px; color:var(--dsw-alias-state-error-primary, #d65a5a); background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); font-size:11px; line-height:17px; overflow-wrap:anywhere; }
      .dsp-taskOverview { display:flex; flex-direction:column; gap:6px; min-width:0; }
      .dsp-taskTree { display:flex; flex-direction:column; gap:8px; min-width:0; }
      .dsp-taskTreeNode { display:flex; flex-direction:column; gap:6px; min-width:0; }
      .dsp-taskBranch { appearance:none; display:flex; align-items:flex-start; gap:4px; width:100%; margin:0; padding:2px 0; border:0; border-radius:4px; background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:12px; font-weight:600; line-height:18px; text-align:left; cursor:pointer; }
      .dsp-taskBranch:hover { color:var(--dsw-alias-state-business-primary, #356fd4); }
      .dsp-taskBranch:focus-visible { outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4b8df8)); outline-offset:1px; }
      .dsp-taskChevron { flex:none; width:12px; color:var(--dsw-alias-label-tertiary); font-size:11px; line-height:18px; text-align:center; }
      .dsp-taskBranchTitle { flex:1; min-width:0; overflow-wrap:anywhere; }
      .dsp-taskBranchCount { flex:none; color:var(--dsw-alias-label-tertiary); font-size:11px; font-weight:400; font-variant-numeric:tabular-nums; white-space:nowrap; }
      .dsp-taskChildren { display:flex; flex-direction:column; gap:6px; min-width:0; margin-left:4px; padding-left:10px; border-left:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.3)); }
      .dsp-taskTree + .dsp-taskGroup, .dsp-taskAlert + .dsp-taskGroup { border-top:0.5px solid var(--dsw-alias-settings-card-stroke, rgba(127,127,127,.3)); padding-top:11px; }
    `

    function clone(value) { return JSON.parse(JSON.stringify(value)) }
    function trimString(value) { return typeof value === 'string' ? value.trim() : '' }
    function validId(value) { return /^[a-z0-9][a-z0-9-]*$/.test(value) }
    function allPresets(templates) { return templates.flatMap(template => template.presets || []) }
    function nextPresetId(templates, kind) {
      const stem = kind === 'lead' ? 'custom-lead-' : 'custom-role-'
      const used = new Set(allPresets(templates).map(item => item.id))
      let n = 1
      while (used.has(stem + n)) n += 1
      return stem + n
    }
    function copyPresetId(templates, base) {
      const used = new Set(allPresets(templates).map(item => item.id))
      let candidate = base + '-copy'
      let n = 2
      while (used.has(candidate)) { candidate = base + '-copy-' + n; n += 1 }
      return candidate
    }
    function nextTemplateId(templates) {
      const used = new Set(templates.map(item => item.id))
      let n = 1
      while (used.has('custom-template-' + n)) n += 1
      return 'custom-template-' + n
    }
    function copyTemplateId(templates, base) {
      const used = new Set(templates.map(item => item.id))
      let candidate = base + '-copy'
      let n = 2
      while (used.has(candidate)) { candidate = base + '-copy-' + n; n += 1 }
      return candidate
    }
    function cleanPreset(item) {
      const id = trimString(item.id)
      const cleaned = {
        id,
        kind: item.kind,
        name: trimString(item.name),
        description: trimString(item.description),
        persona: trimString(item.persona),
        capabilities: item.kind === 'role' ? [...new Set(item.capabilities || [])] : [],
      }
      if (item.kind === 'role') cleaned.budgetClass = item.budgetClass || DEFAULT_BUDGET_BY_ROLE[id] || 'build'
      return cleaned
    }
    function cleanPresets(presets) { return presets.map(cleanPreset) }
    function cleanTemplates(templates) {
      return templates.map(template => ({
        id: trimString(template.id),
        name: trimString(template.name),
        description: trimString(template.description),
        presets: cleanPresets(template.presets),
      }))
    }
    function validateTemplates(templates) {
      if (!Array.isArray(templates) || templates.length === 0) return '至少需要保留一个模板。'
      const templateIds = new Set()
      const ids = new Set()
      for (const template of templates) {
        if (!validId(template.id)) return '模板 id 不合法：' + (template.id || '（空）') + '。只能使用小写字母、数字和连字符，且需以字母或数字开头。'
        if (templateIds.has(template.id)) return '模板 id「' + template.id + '」重复，请修改。'
        templateIds.add(template.id)
        if (!trimString(template.name)) return '模板「' + (template.name || template.id) + '」需要填写显示名称。'
        if (!Array.isArray(template.presets) || template.presets.length === 0) return '模板「' + template.name + '」至少需要一个主代理预设。'
        let leads = 0
        for (const item of template.presets) {
          if (!validId(item.id)) return '预设 id 不合法：' + (item.id || '（空）') + '。只能使用小写字母、数字和连字符，且需以字母或数字开头。'
          if (RESERVED.has(item.id)) return '预设 id「' + item.id + '」是 DSH 保留 id，请换一个。'
          if (ids.has(item.id)) return '预设 id「' + item.id + '」跨模板重复，请修改。'
          ids.add(item.id)
          if (item.kind !== 'lead' && item.kind !== 'role') return '预设「' + item.id + '」的类型不合法。'
          if (!trimString(item.name)) return '预设「' + item.id + '」需要填写显示名称。'
          if (!trimString(item.persona)) return '预设「' + item.id + '」需要填写人设/persona。'
          if (item.kind === 'lead') leads += 1
          if (item.kind === 'role') {
            const bad = (item.capabilities || []).find(key => !CAPABILITIES.some(cap => cap.key === key))
            if (bad) return '预设「' + item.id + '」包含未知能力：' + bad
            if (item.budgetClass !== undefined && !BUDGET_CLASSES.some(itemClass => itemClass.key === item.budgetClass)) return '预设「' + item.id + '」的默认预算类别不合法。'
          }
        }
        if (leads === 0) return '模板「' + template.name + '」至少需要保留一个主代理预设；不需要该模板时请删除整个模板。'
      }
      return null
    }

    function taskStatusRank(status) {
      if (status === 'in_progress') return 0
      if (status === 'pending') return 1
      if (status === 'blocked') return 2
      if (status === 'completed') return 3
      return 4
    }

    function taskSummary(rows) {
      const summary = { total: rows.length, completed: 0, inProgress: 0, pending: 0, blocked: 0 }
      for (const row of rows) {
        if (row.status === 'completed') summary.completed += 1
        else if (row.status === 'in_progress') summary.inProgress += 1
        else {
          summary.pending += 1
          if (row.status === 'blocked') summary.blocked += 1
        }
      }
      summary.percent = summary.total === 0 ? 0 : Math.round(summary.completed / summary.total * 100)
      return summary
    }

    function buildTeamOverview(team) {
      const tasks = team && Array.isArray(team.tasks) ? team.tasks.filter(task => task && task.status !== 'deleted') : []
      const byId = new Map(tasks.map(task => [task.id, task]))
      const rows = tasks.map((task, index) => {
        const deps = Array.isArray(task.blockedBy) ? task.blockedBy : []
        const blocked = task.status === 'pending' && (task.ready === false || (task.ready === undefined && deps.length > 0))
        return {
          key: String(task.id),
          subject: String(task.subject || '(未命名任务)'),
          status: task.status === 'completed' ? 'completed' : task.status === 'in_progress' ? 'in_progress' : blocked ? 'blocked' : 'pending',
          owner: task.ownerName || task.ownerId || '未分配',
          blockedBy: deps.map(id => (byId.get(id) && byId.get(id).subject) || String(id)),
          index,
        }
      })
      rows.sort((left, right) => taskStatusRank(left.status) - taskStatusRank(right.status) || left.index - right.index)
      return {
        ...taskSummary(rows),
        rows,
        enabled: Boolean(team && team.enabled),
        failure: team && typeof team.failure === 'string' ? team.failure : null,
      }
    }

    function leadPresetIdsFromSnapshot(snap) {
      const templates = snap && snap.status === 'ready' && snap.value && Array.isArray(snap.value.templates) ? snap.value.templates : []
      return new Set(templates.flatMap(template => (template.presets || []).filter(preset => preset && preset.kind === 'lead').map(preset => preset.id)))
    }

    function buildTaskTreeView(tree, teamRows) {
      if (!tree || !Array.isArray(tree.nodes) || tree.nodes.length === 0) return null
      const rowsById = new Map(teamRows.map(row => [row.key, row]))
      const nodes = tree.nodes.filter(node => node && typeof node.id === 'string')
      const children = new Map(nodes.map(node => [node.id, []]))
      const roots = []
      for (const node of nodes) {
        if (typeof node.parentId === 'string' && children.has(node.parentId)) children.get(node.parentId).push(node)
        else if (node.parentId === null || node.parentId === undefined) roots.push(node)
      }
      const used = new Set()
      const missing = []
      const visited = new Set()
      function build(node) {
        if (visited.has(node.id)) return null
        visited.add(node.id)
        if (typeof node.taskId === 'string' && node.taskId.length > 0) {
          const row = rowsById.get(node.taskId)
          if (row) used.add(row.key)
          else missing.push(node.taskId)
          return { kind: 'task', id: node.id, taskId: node.taskId, fallbackTitle: node.title || '', row: row || null }
        }
        const kids = (children.get(node.id) || []).map(build).filter(Boolean)
        const leafRows = kids.flatMap(child => child.kind === 'task' ? (child.row ? [child.row] : []) : child.leafRows)
        return {
          kind: 'group', id: node.id, title: node.title || node.id,
          children: kids, leafRows, summary: taskSummary(leafRows),
        }
      }
      const builtRoots = roots.map(build).filter(Boolean)
      if (builtRoots.length === 0) return null
      return { roots: builtRoots, ungrouped: teamRows.filter(row => !used.has(row.key)), missing: [...new Set(missing)] }
    }

    const TASK_STATUS_LABELS = { pending: '待处理', in_progress: '进行中', completed: '已完成', blocked: '阻塞' }

    function TaskLeaf({ task, fallbackTitle, taskId }) {
      if (!task) {
        return h('div', { className: 'dsp-taskItem', 'data-task-status': 'missing' },
          h('span', { className: 'dsp-taskDot', 'data-status': 'missing', 'aria-hidden': 'true' }),
          h('div', { className: 'dsp-taskBody' },
            h('span', { className: 'dsp-taskSubject' }, fallbackTitle || taskId || '未关联任务'),
            h('span', { className: 'dsp-taskMeta' }, h('span', { className: 'dsp-taskStatus', 'data-status': 'missing' }, '未找到共享任务 ' + (taskId || '')))))
      }
      return h('div', { className: 'dsp-taskItem', 'data-task-status': task.status, 'data-task-id': task.key },
        h('span', { className: 'dsp-taskDot', 'data-status': task.status, 'aria-hidden': 'true' }),
        h('div', { className: 'dsp-taskBody' },
          h('span', { className: 'dsp-taskSubject' }, task.subject),
          h('span', { className: 'dsp-taskMeta' },
            h('span', { className: 'dsp-taskStatus', 'data-status': task.status }, TASK_STATUS_LABELS[task.status]),
            task.owner ? h('span', {}, '负责人：' + task.owner) : null,
            task.blockedBy.length > 0 ? h('span', {}, '等待：' + task.blockedBy.join('、')) : null)))
    }

    function TaskProgress({ title, overview, showBlocked, ariaLabel }) {
      return h(React.Fragment, null,
        h('div', { className: 'dsp-taskGroupHead' },
          h('h3', { className: 'dsp-taskGroupTitle' }, title),
          h('span', { className: 'dsp-taskCount' }, overview.total === 0 ? '暂无任务' : overview.completed + '/' + overview.total + ' · ' + overview.percent + '%')),
        h('div', {
          className: 'dsp-taskTrack', role: 'progressbar',
          'aria-label': ariaLabel || title + '完成进度', 'aria-valuemin': 0, 'aria-valuemax': Math.max(1, overview.total),
          'aria-valuenow': overview.total === 0 ? 0 : overview.completed,
          'aria-valuetext': overview.total === 0 ? '暂无任务' : '已完成 ' + overview.completed + ' / ' + overview.total + '，' + overview.percent + '%',
        }, h('div', { className: 'dsp-taskFill', style: { width: overview.percent + '%' } })),
        h('div', { className: 'dsp-taskStats' },
          h('span', { className: 'dsp-taskStat', 'data-status': 'completed' }, '已完成 ' + overview.completed),
          h('span', { className: 'dsp-taskStat', 'data-status': 'in_progress' }, '进行中 ' + overview.inProgress),
          h('span', { className: 'dsp-taskStat', 'data-status': 'pending' }, '待处理 ' + overview.pending),
          showBlocked ? h('span', { className: 'dsp-taskStat', 'data-status': 'blocked' }, '阻塞 ' + overview.blocked) : null))
    }

    function TaskGroup({ kind, title, overview, emptyText, showBlocked }) {
      return h('div', { className: 'dsp-taskGroup', 'data-task-group': kind },
        h(TaskProgress, { title, overview, showBlocked }),
        overview.failure ? h('div', { className: 'dsp-taskAlert', role: 'status' }, '团队任务板异常：' + overview.failure) : null,
        overview.rows.length === 0
          ? h('div', { className: 'dsp-taskEmptyHint' }, emptyText)
          : h('ul', { className: 'dsp-taskList' }, overview.rows.map(task => h('li', { key: task.key }, h(TaskLeaf, { task })))))
    }

    function TaskTreeNode({ node, expanded, onToggle }) {
      if (node.kind === 'task') return h(TaskLeaf, { task: node.row, fallbackTitle: node.fallbackTitle, taskId: node.taskId })
      const open = expanded.has(node.id)
      return h('div', { className: 'dsp-taskTreeNode', 'data-task-tree-node': node.id, 'data-node-kind': 'group' },
        h('button', {
          type: 'button', className: 'dsp-taskBranch', 'aria-expanded': open,
          'aria-label': (open ? '收起' : '展开') + ' ' + node.title, title: open ? '收起子任务' : '展开子任务',
          onClick: () => onToggle(node.id),
        },
          h('span', { className: 'dsp-taskChevron', 'aria-hidden': 'true' }, open ? '▾' : '▸'),
          h('span', { className: 'dsp-taskBranchTitle' }, node.title),
          h('span', { className: 'dsp-taskBranchCount' }, node.summary.completed + '/' + node.summary.total + ' · ' + node.summary.percent + '%')),
        open ? h('div', { className: 'dsp-taskChildren', role: 'group', 'aria-label': node.title + '的子任务' },
          node.children.map(child => h(TaskTreeNode, { key: child.id, node: child, expanded, onToggle }))) : null)
    }

    function TaskTree({ roots }) {
      const [expanded, setExpanded] = useState(() => new Set())
      function toggle(id) {
        setExpanded(previous => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id); else next.add(id)
          return next
        })
      }
      return h('div', { className: 'dsp-taskTree', role: 'tree', 'aria-label': '需求拆解树' },
        roots.map(root => h(TaskTreeNode, { key: root.id, node: root, expanded, onToggle: toggle })))
    }

    function Field(props) {
      return h('label', { className: 'dsp-formRow' },
        h('span', { className: 'dsp-label' }, props.label),
        props.children,
        props.hint ? h('span', { className: 'dsp-hint' }, props.hint) : null)
    }

    function useModalLifecycle(nameRef, onClose) {
      useEffect(() => { if (nameRef.current) nameRef.current.focus() }, [])
      useEffect(() => {
        function onKey(event) {
          if (event.key === 'Escape') {
            event.preventDefault(); event.stopPropagation(); onClose()
          }
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [onClose])
    }

    function TemplateModal({ editor, templates, onClose, onCommit }) {
      const value = editor.value
      const [error, setError] = useState(null)
      const nameRef = useRef(null)
      function update(patch) { editor.setValue(Object.assign({}, value, patch)) }
      useModalLifecycle(nameRef, onClose)
      function submit() {
        const proposed = { id: trimString(value.id), name: trimString(value.name), description: trimString(value.description) }
        if (!validId(proposed.id)) { setError('模板 id 只能使用小写字母、数字和连字符，且需以字母或数字开头。'); return }
        if (templates.some(item => item.id === proposed.id && item.id !== editor.originalId)) { setError('模板 id「' + proposed.id + '」重复，请换一个。'); return }
        if (!proposed.name) { setError('请填写模板显示名称。'); return }
        onCommit(proposed)
      }
      return h('div', { className: 'dsp-modalBackdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget) onClose() } },
        h('div', { className: 'dsp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': editor.mode === 'new' ? '新增模板' : '编辑模板', style: { width: 'min(560px, calc(100vw - 44px))' } },
          h('div', { className: 'dsp-modalHead' },
            h('h3', { className: 'dsp-modalTitle' }, editor.mode === 'new' ? '新增预设模板（写入草稿）' : '编辑预设模板（写入草稿）'),
            h('button', { type: 'button', className: 'dsp-btn dsp-btnGhost', onClick: onClose, 'aria-label': '关闭模板编辑' }, '关闭')),
          h('div', { className: 'dsp-modalBody' },
            h(Field, { label: '模板显示名称' },
              h('input', { ref: nameRef, className: 'dsp-input', value: value.name, onChange: event => update({ name: event.target.value }), placeholder: '例如：数据分析' })),
            h(Field, { label: '模板稳定 id（创建后不可改）', hint: '只允许小写字母、数字、连字符；用于保存与区分模板，不会作为新会话模式名称。' },
              h('input', { className: 'dsp-input', value: value.id, readOnly: editor.mode === 'edit', disabled: editor.mode === 'edit', onChange: event => update({ id: event.target.value.toLowerCase() }), placeholder: 'custom-template-1' })),
            h(Field, { label: '模板说明' },
              h('textarea', { className: 'dsp-textarea', rows: 3, value: value.description, onChange: event => update({ description: event.target.value }), placeholder: '说明这个模板适合哪些任务' })),
            editor.mode === 'new' ? h('div', { className: 'dsp-note dsp-noteInfo' }, '新模板会自动带一个可编辑的空白主代理预设；加入草稿后可在模板内新增或复制更多主代理与子代理角色，最后点击「保存更改」才会生效。') : null,
            error ? h('div', { className: 'dsp-note dsp-noteError', role: 'alert' }, error) : null),
          h('div', { className: 'dsp-modalFoot' },
            h('button', { type: 'button', className: 'dsp-btn', onClick: onClose }, '取消'),
            h('button', { type: 'button', className: 'dsp-btn dsp-btnPrimary', onClick: submit }, editor.mode === 'new' ? '加入草稿' : '更新草稿'))))
    }

    function EditorModal({ editor, template, allPresetIds, onClose, onCommit }) {
      const value = editor.value
      const [error, setError] = useState(null)
      const nameRef = useRef(null)
      function update(patch) { editor.setValue(Object.assign({}, value, patch)) }
      useModalLifecycle(nameRef, onClose)
      function submit() {
        const proposed = cleanPreset(value)
        if (allPresetIds.some(id => id === proposed.id && id !== editor.originalId)) {
          setError('预设 id「' + proposed.id + '」已被本插件其他模板或预设占用，请换一个。'); return
        }
        const nextPresets = editor.mode === 'new'
          ? [...template.presets, proposed]
          : template.presets.map(item => item.id === editor.originalId ? proposed : item)
        const problem = validateTemplates([{ ...template, presets: nextPresets }])
        if (problem) { setError(problem); return }
        onCommit(proposed)
      }
      const isRole = value.kind === 'role'
      function toggleCap(key, checked) {
        const current = new Set(value.capabilities || [])
        if (checked) current.add(key); else current.delete(key)
        update({ capabilities: [...current] })
      }
      return h('div', { className: 'dsp-modalBackdrop', role: 'presentation', onMouseDown: event => { if (event.target === event.currentTarget) onClose() } },
        h('div', { className: 'dsp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': editor.mode === 'new' ? '新增预设' : '编辑预设' },
          h('div', { className: 'dsp-modalHead' },
            h('h3', { className: 'dsp-modalTitle' }, (editor.mode === 'new' ? '新增预设' : '编辑预设') + ' · 模板：' + template.name),
            h('button', { type: 'button', className: 'dsp-btn dsp-btnGhost', onClick: onClose, 'aria-label': '关闭编辑' }, '关闭')),
          h('div', { className: 'dsp-modalBody' },
            h('div', { className: 'dsp-formRow' },
              h('span', { className: 'dsp-label' }, '预设类型'),
              h('div', { className: 'dsp-radios', role: 'radiogroup', 'aria-label': '预设类型' },
                h('label', { className: 'dsp-radio' },
                  h('input', { type: 'radio', name: 'dsp-kind', value: 'lead', checked: value.kind === 'lead', onChange: () => update({ kind: 'lead' }) }),
                  h('span', {}, h('strong', {}, '主代理预设'), h('span', {}, '固定标准工具组合，会出现在新会话的模式选择器里；只可委派本模板角色。'))),
                h('label', { className: 'dsp-radio' },
                  h('input', { type: 'radio', name: 'dsp-kind', value: 'role', checked: isRole, onChange: () => update({ kind: 'role' }) }),
                  h('span', {}, h('strong', {}, '子代理角色预设'), h('span', {}, '仅后台供本模板主代理的 subagent 选择，不进入新会话模式选择器。'))))),
            h(Field, { label: '显示名称' },
              h('input', { ref: nameRef, className: 'dsp-input', value: value.name, onChange: event => update({ name: event.target.value }), placeholder: '例如：WEB UI设计 · 可用性评审' })),
            h(Field, { label: '稳定 id（创建后不可再改）', hint: '只允许小写字母、数字、连字符；必须在本插件全部模板与预设中唯一，且不能与 DSH 内置 id 重复。' },
              h('input', { className: 'dsp-input', value: value.id, readOnly: editor.mode === 'edit', disabled: editor.mode === 'edit', onChange: event => update({ id: event.target.value.toLowerCase() }), placeholder: 'custom-role-1' })),
            isRole ? h(Field, { label: '默认预算类别', hint: 'Lead 创建工单时按此类别填写预算上限：核实/调研 ≤150、验收 ≤100、分析/实现 ≤250 次模型调用；可在工单写明理由调整。' },
              h('select', { className: 'dsp-input', value: budgetOf(value).key, onChange: event => update({ budgetClass: event.target.value }), 'aria-label': '默认预算类别' }, BUDGET_CLASSES.map(itemClass => h('option', { key: itemClass.key, value: itemClass.key }, itemClass.label + '（默认 ≤' + itemClass.limit + ' 次模型调用）')))) : null,
            h(Field, { label: '描述' },
              h('textarea', { className: 'dsp-textarea', rows: 2, value: value.description, onChange: event => update({ description: event.target.value }), placeholder: '一句话说明这个预设的用途' })),
            h(Field, { label: isRole ? '角色指令 / persona' : '主代理 persona', hint: isRole ? '保存时由本插件自动追加固定公共家规（任务板、交接、预算、审批和工具边界）；这里编辑角色自身的职责与行为即可。' : '会替换该主代理的完整人设；请保留你的协作流程、审批与角色边界。' },
              h('textarea', { className: 'dsp-textarea dsp-persona', value: value.persona, onChange: event => update({ persona: event.target.value }), spellCheck: false })),
            isRole ? h('div', { className: 'dsp-formRow' },
              h('span', { className: 'dsp-label' }, '工具能力'),
              h('span', { className: 'dsp-hint' }, '固定基础：只读 fs、搜索、通信、Team 任务板、上下文压缩。勾选会开启对应工具行，并自动同步运行时白名单；bash 是高权限可写终端，不是只读沙箱。'),
              h('div', { className: 'dsp-checks' }, CAPABILITIES.map(cap =>
                h('label', { className: 'dsp-check', key: cap.key },
                  h('input', { type: 'checkbox', checked: (value.capabilities || []).includes(cap.key), onChange: event => toggleCap(cap.key, event.target.checked) }),
                  h('span', {}, cap.label, h('small', {}, cap.hint)))))) : h('div', { className: 'dsp-note dsp-noteInfo' }, '主代理的工具组合由插件固定保留：标准文件/搜索/bash/web/规划/goal/压缩/技能 + subagent 委派 + workflow。不同模板靠人设和子代理角色分工。'),
            error ? h('div', { className: 'dsp-note dsp-noteError', role: 'alert' }, error) : null),
          h('div', { className: 'dsp-modalFoot' },
            h('button', { type: 'button', className: 'dsp-btn', onClick: onClose }, '取消'),
            h('button', { type: 'button', className: 'dsp-btn dsp-btnPrimary', onClick: submit }, editor.mode === 'new' ? '加入草稿' : '更新草稿'))))
    }

    function MigrationModal({ pending, busy, error, onChoose }) {
      const firstRef = useRef(null)
      useEffect(() => { if (firstRef.current) firstRef.current.focus() }, [])
      const choices = [
        { key: 'apply-new', label: '1. 直接应用新的内置模板', hint: '用新版整体替换这些模板；你修改过的旧模板会另存为备份。' },
        { key: 'keep-old', label: '2. 保留我修改过的旧模板', hint: '不改模板和预设；记录本次选择，同一个新版不会反复提示。' },
        { key: 'merge', label: '3. 尝试在新版和我的修改之间合并', hint: '以你的版本为基础尝试合入新版优化；冲突处保留你的写法，并在下方列出。' },
      ]
      return h('div', { className: 'dsp-modalBackdrop', role: 'presentation' },
        h('div', { className: 'dsp-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '内置模板更新需要决策', 'data-migration-modal': 'v1', style: { width: 'min(760px, calc(100vw - 44px))' } },
          h('div', { className: 'dsp-modalHead' }, h('h3', { className: 'dsp-modalTitle' }, '内置模板有更新，需要你决定')),
          h('div', { className: 'dsp-modalBody' },
            h('div', { className: 'dsp-note dsp-noteInfo' }, '检测到以下内置模板被本地修改过，因此没有自动覆盖。你新增的模板不受影响；未修改过的旧内置模板已经自动升级。'),
            h('div', { className: 'dsp-migOptions' }, pending.map(item => h('div', { className: 'dsp-migItem', key: item.id, 'data-migration-template': item.id },
              h('strong', {}, item.name + '（' + item.id + '）'),
              h('span', {}, '基线 ' + item.fromVersion + ' → 新版 ' + item.toVersion + ' · 可合入 ' + item.changes.length + ' 项' + (item.conflicts.length > 0 ? ' · 冲突 ' + item.conflicts.length + ' 处，合并时保留你的版本' : ' · 未发现冲突') + '。')))),
            pending.some(item => item.conflicts.length > 0) ? h('details', {},
              h('summary', { style: { cursor: 'pointer', fontSize: '12px' } }, '查看合并冲突位置'),
              pending.flatMap(item => item.conflicts.map((conflict, index) => h('div', { key: item.id + '-' + index, className: 'dsp-hint' }, item.id + ' / ' + conflict)))) : null,
            h('div', { className: 'dsp-migOptions', role: 'group', 'aria-label': '迁移决策' }, choices.map((choice, index) => h('button', {
              key: choice.key, ref: index === 0 ? firstRef : undefined, type: 'button', className: 'dsp-migOption', disabled: busy,
              'data-migration-choice': choice.key, onClick: () => onChoose(choice.key),
            }, h('strong', {}, choice.label), h('span', {}, choice.hint)))),
            error ? h('div', { className: 'dsp-note dsp-noteError', role: 'alert' }, error) : null),
          busy ? h('div', { className: 'dsp-modalFoot' }, h('span', { className: 'dsp-hint' }, '正在保存迁移决策…')) : null))
    }

    function Card({ preset, leadCount, onEdit, onCopy, onDelete }) {
      const isLead = preset.kind === 'lead'
      const canDelete = !isLead || leadCount > 1
      const caps = preset.capabilities || []
      return h('article', { className: 'dsp-card', 'data-preset-id': preset.id, 'data-preset-kind': preset.kind, 'data-budget-class': isLead ? undefined : budgetOf(preset).key },
        h('div', { className: 'dsp-cardTop' },
          h('div', {}, h('span', { className: 'dsp-cardName' }, preset.name || preset.id), h('code', { className: 'dsp-id' }, preset.id)),
          h('span', { className: 'dsp-badge ' + (isLead ? 'dsp-badgeLead' : 'dsp-badgeRole') }, isLead ? '主代理 · 新会话可见' : '子代理')),
        h('p', { className: 'dsp-desc' }, preset.description || '（无描述）'),
        h('div', { className: 'dsp-meta' },
          isLead
            ? ['标准工具组合', 'subagent 调度', 'workflow'].map(text => h('span', { className: 'dsp-chip', key: text }, text))
            : ['只读 fs', '搜索', '通信', 'Team 任务板', '预算：' + budgetOf(preset).label].concat(caps.map(key => (CAPABILITIES.find(cap => cap.key === key) || { label: key }).label)).map(text => h('span', { className: 'dsp-chip', key: text }, text))),
        h('div', { className: 'dsp-cardFoot' },
          h('button', { type: 'button', className: 'dsp-btn', onClick: () => onEdit(preset), 'aria-label': '编辑 ' + preset.name }, '编辑'),
          h('button', { type: 'button', className: 'dsp-btn', onClick: () => onCopy(preset), 'aria-label': '复制 ' + preset.name }, '复制'),
          h('span', { className: 'dsp-spacer' }),
          h('button', { type: 'button', className: 'dsp-btn dsp-btnDanger', disabled: !canDelete, title: canDelete ? '从草稿删除' : '本模板至少保留一个主代理预设', onClick: () => onDelete(preset), 'aria-label': '删除 ' + preset.name }, '删除')))
    }

    const api = {
      inject: ['slots', 'configForms'],
      apply(ctx) {
        const form = ctx.configForms.get(NS)
        function TaskProgressSection({ useProjection, sessionId }) {
          const [snap, setSnap] = useState(() => form.getSnapshot())
          useEffect(() => form.subscribe(() => setSnap(form.getSnapshot())), [])
          const appliedPreset = useProjection('agentPreset')
          const team = useProjection('agentTeam')
          const taskTree = useProjection('multiAgentTaskTree')
          if (!leadPresetIdsFromSnapshot(snap).has(appliedPreset)) return null
          const teamOverview = buildTeamOverview(team)
          const treeView = buildTaskTreeView(taskTree, teamOverview.rows)
          if (!treeView) {
            return h('div', { className: 'dsp-task', 'data-multi-agent-task-progress': 'v2', 'data-task-preset': appliedPreset, 'data-task-session': sessionId },
              h('style', null, TASK_CSS),
              h(TaskGroup, {
                kind: 'shared',
                title: '共享任务',
                overview: teamOverview,
                showBlocked: true,
                emptyText: teamOverview.enabled ? '尚未记录需求拆解树；共享任务板暂无任务。' : '尚未开启智能体团队协作；开启并由主代理记录需求拆解树后显示层级任务。',
              }))
          }
          const children = [
            h('style', { key: 'style' }, TASK_CSS),
            h('div', { key: 'overview', className: 'dsp-taskOverview', 'data-task-overview': '' },
              h(TaskProgress, { title: '任务总进度', overview: teamOverview, showBlocked: true, ariaLabel: '全部任务完成进度' })),
            teamOverview.failure ? h('div', { key: 'failure', className: 'dsp-taskAlert', role: 'status' }, '团队任务板异常：' + teamOverview.failure) : null,
            h(TaskTree, { key: 'tree', roots: treeView.roots }),
          ]
          if (treeView.missing.length > 0) {
            const shown = treeView.missing.slice(0, 5).join('、') + (treeView.missing.length > 5 ? ' 等' : '')
            children.push(h('div', { key: 'missing', className: 'dsp-taskAlert', role: 'status' }, '拆解树中有 ' + treeView.missing.length + ' 个叶子未关联到共享任务：' + shown))
          }
          if (treeView.ungrouped.length > 0) {
            children.push(h(TaskGroup, {
              key: 'ungrouped',
              kind: 'ungrouped',
              title: '未归类任务',
              overview: { ...taskSummary(treeView.ungrouped), rows: treeView.ungrouped },
              showBlocked: true,
              emptyText: '',
            }))
          }
          return h('div', { className: 'dsp-task', 'data-multi-agent-task-progress': 'v2', 'data-task-preset': appliedPreset, 'data-task-session': sessionId }, ...children)
        }
        function MultiAgentPresetPanel() {
          const [snap, setSnap] = useState(() => form.getSnapshot())
          const [draft, setDraft] = useState([])
          const [selectedId, setSelectedId] = useState(null)
          const [dirty, setDirty] = useState(false)
          const [saving, setSaving] = useState(false)
          const [editor, setEditorState] = useState(null)
          const [templateEditor, setTemplateEditorState] = useState(null)
          const [deleteTarget, setDeleteTarget] = useState(null)
          const [templateDeleteTarget, setTemplateDeleteTarget] = useState(null)
          const [message, setMessage] = useState(null)
          const [error, setError] = useState(null)
          const [migrationBusy, setMigrationBusy] = useState(false)
          const [migrationError, setMigrationError] = useState(null)
          useEffect(() => form.subscribe(() => setSnap(form.getSnapshot())), [])
          const snapTemplates = snap.status === 'ready' && snap.value && Array.isArray(snap.value.templates) ? snap.value.templates : []
          const migrationPending = snap.status === 'ready' && snap.value && snap.value.templateMigration && Array.isArray(snap.value.templateMigration.pending)
            ? snap.value.templateMigration.pending
            : []
          useEffect(() => {
            if (!dirty && snap.status === 'ready' && snap.value && Array.isArray(snap.value.templates)) {
              const next = clone(snap.value.templates)
              setDraft(next)
              setSelectedId(current => current && next.some(item => item.id === current) ? current : (next[0] ? next[0].id : null))
            }
          }, [snap, dirty])
          function setEditor(next) {
            if (next === null) { setEditorState(null); return }
            setEditorState(Object.assign({}, next, { setValue: v => setEditorState(prev => prev === null ? null : Object.assign({}, prev, { value: v })) }))
          }
          function setTemplateEditor(next) {
            if (next === null) { setTemplateEditorState(null); return }
            setTemplateEditorState(Object.assign({}, next, { setValue: v => setTemplateEditorState(prev => prev === null ? null : Object.assign({}, prev, { value: v })) }))
          }
          function changeDraft(next) { setDraft(next); setDirty(true); setMessage(null); setError(null) }
          const active = draft.find(item => item.id === selectedId) || draft[0] || null
          const all = allPresets(draft)
          const totalLeads = all.filter(item => item.kind === 'lead').length
          const totalRoles = all.filter(item => item.kind === 'role').length
          const leads = active ? active.presets.filter(item => item.kind === 'lead') : []
          const roles = active ? active.presets.filter(item => item.kind === 'role') : []
          function changeActive(nextPresets) {
            changeDraft(draft.map(item => item.id === active.id ? Object.assign({}, item, { presets: nextPresets }) : item))
          }
          function addNew(kind) {
            const base = kind === 'lead'
              ? { id: nextPresetId(draft, 'lead'), kind: 'lead', name: '未命名主代理', description: '', persona: leads[0] ? leads[0].persona : NEW_LEAD_PERSONA, capabilities: [] }
              : { id: nextPresetId(draft, 'role'), kind: 'role', name: '新子代理角色', description: '', persona: NEW_ROLE_PERSONA, capabilities: [] }
            setEditor({ mode: 'new', originalId: null, value: base })
          }
          function editPreset(preset) { setEditor({ mode: 'edit', originalId: preset.id, value: clone(preset) }) }
          function copyPreset(preset) {
            const copied = clone(preset)
            copied.id = copyPresetId(draft, preset.id)
            copied.name = preset.name + '（副本）'
            setEditor({ mode: 'new', originalId: null, value: copied })
          }
          function commitEditor(proposed) {
            if (!editor) return
            changeActive(editor.mode === 'new' ? [...active.presets, proposed] : active.presets.map(item => item.id === editor.originalId ? proposed : item))
            setEditor(null)
          }
          function confirmDelete() {
            if (!deleteTarget) return
            changeActive(active.presets.filter(item => item.id !== deleteTarget.id))
            setDeleteTarget(null)
          }
          function openTemplateEditor(mode) {
            if (mode === 'new') {
              setTemplateEditor({ mode: 'new', originalId: null, value: { id: nextTemplateId(draft), name: '新模板', description: '' } })
            } else {
              setTemplateEditor({ mode: 'edit', originalId: active.id, value: { id: active.id, name: active.name, description: active.description || '' } })
            }
          }
          function commitTemplate(meta) {
            if (!templateEditor) return
            if (templateEditor.mode === 'new') {
              const leadId = nextPresetId(draft, 'lead')
              const created = {
                ...meta,
                presets: [{ id: leadId, kind: 'lead', name: meta.name + ' · 主代理', description: '', persona: NEW_LEAD_PERSONA, capabilities: [] }],
              }
              changeDraft([...draft, created])
              setSelectedId(created.id)
            } else {
              changeDraft(draft.map(item => item.id === templateEditor.originalId ? Object.assign({}, item, meta, { presets: item.presets }) : item))
            }
            setTemplateEditor(null)
          }
          function copyTemplate() {
            const copy = clone(active)
            copy.id = copyTemplateId(draft, active.id)
            copy.name = active.name + '（副本）'
            const used = new Set(all.map(item => item.id))
            copy.presets = copy.presets.map(item => {
              let candidate = item.id + '-copy'
              let n = 2
              while (used.has(candidate)) { candidate = item.id + '-copy-' + n; n += 1 }
              used.add(candidate)
              return Object.assign({}, item, { id: candidate })
            })
            changeDraft([...draft, copy])
            setSelectedId(copy.id)
          }
          function confirmTemplateDelete() {
            if (!templateDeleteTarget) return
            const remaining = draft.filter(item => item.id !== templateDeleteTarget.id)
            if (remaining.length === 0) return
            changeDraft(remaining)
            if (active && active.id === templateDeleteTarget.id) setSelectedId(remaining[0].id)
            setTemplateDeleteTarget(null)
          }
          function resetDraft() {
            const next = clone(snapTemplates)
            setDraft(next); setDirty(false); setEditor(null); setTemplateEditor(null); setDeleteTarget(null); setTemplateDeleteTarget(null)
            setSelectedId(next[0] ? next[0].id : null); setMessage(null); setError(null)
          }
          async function saveDraft() {
            const cleaned = cleanTemplates(draft)
            const problem = validateTemplates(cleaned)
            if (problem) { setError(problem); return }
            setSaving(true); setMessage(null); setError(null)
            try {
              const ok = await form.set('templates', cleaned)
              if (ok) {
                setDraft(clone(cleaned)); setDirty(false)
                setMessage('已保存。共 ' + cleaned.length + ' 个模板、' + allPresets(cleaned).length + ' 个预设；新会话和之后启动的新子代理将使用新配置，已有会话保留创建时的装配。')
              } else {
                setError('保存被 DSH 配置服务拒绝。请检查字段或刷新页面后重试。')
              }
            } catch (reason) {
              setError('保存失败：' + (reason && reason.message ? reason.message : String(reason)))
            } finally { setSaving(false) }
          }
          async function decideMigration(choice) {
            const live = form.getSnapshot()
            const current = live.value && live.value.templateMigration
            const pending = current && Array.isArray(current.pending) ? current.pending : []
            if (pending.length === 0 || migrationBusy) return
            setMigrationBusy(true)
            setMigrationError(null)
            try {
              const nextTemplates = clone(live.value.templates)
              const nextState = clone(current)
              nextState.handled = nextState.handled && typeof nextState.handled === 'object' ? nextState.handled : {}
              nextState.backups = Array.isArray(nextState.backups) ? nextState.backups : []
              const now = new Date().toISOString()
              const stamp = Date.now().toString(36)
              pending.forEach((item, index) => {
                if (choice === 'apply-new' || choice === 'merge') {
                  const at = nextTemplates.findIndex(template => template.id === item.id)
                  if (at < 0) throw new Error('待迁移模板「' + item.id + '」已不存在，请重新打开设置页。')
                  nextState.backups.push({
                    id: 'bkp-' + item.id + '-' + stamp + '-' + index,
                    templateId: item.id,
                    templateName: item.name,
                    createdAt: now,
                    reason: choice === 'apply-new' ? 'apply-new' : 'merge',
                    fromVersion: item.fromVersion,
                    toVersion: item.toVersion,
                    sourceDigest: item.savedDigest,
                    template: clone(nextTemplates[at]),
                  })
                  nextTemplates[at] = clone(choice === 'apply-new' ? item.newTemplate : item.mergedTemplate)
                }
                nextState.handled[item.id] = { decision: choice, targetDigest: item.targetDigest, at: now }
              })
              nextState.pending = []
              const ops = [
                { op: 'set', path: ['templates'], value: nextTemplates },
                { op: 'set', path: ['templateMigration'], value: nextState },
              ]
              let ok
              if (typeof form.mutate === 'function') ok = await form.mutate(ops, live.revision)
              else {
                ok = await form.set('templates', nextTemplates)
                if (ok) ok = await form.set('templateMigration', nextState)
              }
              if (!ok) {
                setMigrationError('迁移决策被 DSH 配置服务拒绝，请刷新后重试。')
                return
              }
              setDraft(clone(nextTemplates))
              setDirty(false)
              setError(null)
              if (choice === 'keep-old') setMessage('已保留你修改过的旧模板；同一新版不再重复提示。')
              else if (choice === 'apply-new') setMessage('已应用新的内置模板，你修改过的旧模板已备份保存。')
              else setMessage('已尝试合入新版优化；冲突处保留你的版本，旧模板已备份保存。')
            } catch (reason) {
              setMigrationError('处理迁移决策失败：' + (reason && reason.message ? reason.message : String(reason)))
            } finally { setMigrationBusy(false) }
          }
          if (snap.status !== 'ready' || !snap.value || !Array.isArray(snap.value.templates) || active === null) {
            return h('div', { className: 'dsp-root' }, h('style', null, CSS),
              h('h2', { className: 'dsp-title' }, '多智能体编排预设管理'),
              h('div', { className: 'dsp-note dsp-noteInfo' }, snap.status === 'unavailable' ? 'Host 未提供多智能体预设管理配置；请确认本插件已启用。' : '正在读取模板化预设库…'))
          }
          const allPresetIds = all.map(item => item.id)
          return h('div', { className: 'dsp-root', 'data-multi-agent-preset-panel': 'v2' },
            h('style', null, CSS),
            h('div', { className: 'dsp-head' },
              h('div', {},
                h('h2', { className: 'dsp-title' }, '多智能体编排预设管理'),
                h('p', { className: 'dsp-intro' }, '这里是本插件专属的预设模板库，不列出系统其它 Agent 预设。每个模板包含主代理与子代理角色；所有模板的主代理都会进入新会话模式选择器，子代理角色只在后台供 subagent 按 agent_preset 使用。')),
              h('div', { className: 'dsp-toolbar' },
                h('button', { type: 'button', className: 'dsp-btn', disabled: saving || !dirty, onClick: resetDraft }, '撤销未保存'),
                h('button', { type: 'button', className: 'dsp-btn dsp-btnPrimary', disabled: saving || !dirty, onClick: saveDraft }, saving ? '保存中…' : '保存更改'))),
            h('div', { className: 'dsp-templateBar', role: 'tablist', 'aria-label': '预设模板' },
              draft.map(template => {
                const countLeads = template.presets.filter(item => item.kind === 'lead').length
                const countRoles = template.presets.filter(item => item.kind === 'role').length
                return h('button', {
                  type: 'button', role: 'tab', className: 'dsp-templateTab', key: template.id,
                  'aria-selected': active && template.id === active.id, 'data-template-id': template.id,
                  onClick: () => setSelectedId(template.id),
                }, template.name, h('span', { className: 'dsp-templateTabCount' }, countLeads + ' 主代理 · ' + countRoles + ' 子角色'))
              }),
              h('button', { type: 'button', className: 'dsp-templateTab dsp-templateBarAdd', onClick: () => openTemplateEditor('new') }, '＋ 新增模板')),
            h('div', { className: 'dsp-templateHead' },
              h('div', {},
                h('h3', { className: 'dsp-templateName' }, '模板：' + active.name),
                h('p', { className: 'dsp-templateDesc' }, active.description || '（无模板说明）')),
              h('div', { className: 'dsp-toolbar' },
                h('button', { type: 'button', className: 'dsp-btn', onClick: () => openTemplateEditor('edit') }, '编辑模板'),
                h('button', { type: 'button', className: 'dsp-btn', onClick: copyTemplate }, '复制模板'),
                h('button', { type: 'button', className: 'dsp-btn dsp-btnDanger', disabled: draft.length <= 1, title: draft.length <= 1 ? '至少保留一个模板' : '从草稿删除整个模板', onClick: () => setTemplateDeleteTarget(active) }, '删除模板'))),
            h('div', { className: 'dsp-summary' },
              h('span', { className: 'dsp-pill' }, '模板 ' + draft.length + ' 个'),
              h('span', { className: 'dsp-pill dsp-pillLead' }, '主代理 ' + totalLeads + ' 个 · 新会话可选'),
              h('span', { className: 'dsp-pill' }, '子代理角色 ' + totalRoles + ' 个'),
              dirty ? h('span', { className: 'dsp-pill dsp-pillDirty' }, '有未保存更改') : h('span', { className: 'dsp-pill' }, '已与配置同步')),
            h('div', { className: 'dsp-toolbar' },
              h('button', { type: 'button', className: 'dsp-btn', onClick: () => addNew('lead') }, '＋ 新增主代理预设'),
              h('button', { type: 'button', className: 'dsp-btn', onClick: () => addNew('role') }, '＋ 新增子代理角色'),
              h('span', { className: 'dsp-sectionHint' }, '当前模板：' + active.name + ' · 共 ' + active.presets.length + ' 个预设')),
            !dirty ? null : h('div', { className: 'dsp-note dsp-noteInfo', role: 'status' }, '下面的模板与预设编辑只改当前草稿；点击「保存更改」后才会写入并重建预设注册。'),
            message ? h('div', { className: 'dsp-note dsp-noteSuccess', role: 'status' }, message) : null,
            error ? h('div', { className: 'dsp-note dsp-noteError', role: 'alert' }, error) : null,
            h('section', { className: 'dsp-leadPanel', 'aria-label': '主代理预设' },
              h('div', { className: 'dsp-sectionHead' },
                h('h3', { className: 'dsp-sectionTitle' }, '主代理预设', h('span', { className: 'dsp-pill dsp-pillLead' }, '显示在新会话模式选择')),
                h('span', { className: 'dsp-sectionHint' }, '可新增多个；每个主代理都会出现在模式选择器')),
              leads.length === 0 ? h('div', { className: 'dsp-empty' }, '还没有主代理预设。至少需要保留一个。') : h('div', { className: 'dsp-cards' }, leads.map(preset => h(Card, { key: preset.id, preset, leadCount: leads.length, onEdit: editPreset, onCopy: copyPreset, onDelete: setDeleteTarget })))),
            h('section', { className: 'dsp-rolePanel', 'aria-label': '子代理角色预设' },
              h('div', { className: 'dsp-sectionHead' },
                h('h3', { className: 'dsp-sectionTitle' }, '子代理角色预设', h('span', { className: 'dsp-pill' }, '仅本模板主代理可委派 · 不进入模式选择')),
                h('span', { className: 'dsp-sectionHint' }, '数量不设上限；每个主代理的 agent_preset 枚举只列本模板角色，guard 白名单自动同步')),
              roles.length === 0 ? h('div', { className: 'dsp-empty' }, '还没有子代理角色。主代理的 subagent 委派工具会暂时卸载，新增一个角色并保存后恢复。') : h('div', { className: 'dsp-cards' }, roles.map(preset => h(Card, { key: preset.id, preset, leadCount: leads.length, onEdit: editPreset, onCopy: copyPreset, onDelete: setDeleteTarget })))),
            h('div', { className: 'dsp-note dsp-noteInfo' }, '模板与预设保存在当前 Profile 的插件配置中，重启后保留；保存后新定义用于之后新建的会话和子代理，已经运行中的 Agent 保留旧装配。模板内子代理的工具权限由专用 guard 按能力开关自动生成。'),
            templateEditor ? h(TemplateModal, { editor: templateEditor, templates: draft, onClose: () => setTemplateEditor(null), onCommit: commitTemplate }) : null,
            editor ? h(EditorModal, { editor, template: active, allPresetIds, onClose: () => setEditor(null), onCommit: commitEditor }) : null,
            deleteTarget ? h('div', { className: 'dsp-modalBackdrop', role: 'presentation' },
              h('div', { className: 'dsp-modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': '确认删除预设', style: { width: 'min(440px, calc(100vw - 44px))' } },
                h('div', { className: 'dsp-modalHead' }, h('h3', { className: 'dsp-modalTitle' }, '删除预设？')),
                h('div', { className: 'dsp-modalBody' }, h('p', { style: { margin: 0 } }, '将从当前草稿删除「' + deleteTarget.name + '」（' + deleteTarget.id + '）。保存更改后才会从 DSH 注册表移除；已存在的会话不受影响。')),
                h('div', { className: 'dsp-modalFoot' },
                  h('button', { type: 'button', className: 'dsp-btn', onClick: () => setDeleteTarget(null) }, '取消'),
                  h('button', { type: 'button', className: 'dsp-btn dsp-btnDanger', onClick: confirmDelete }, '确认删除')))) : null,
            templateDeleteTarget ? h('div', { className: 'dsp-modalBackdrop', role: 'presentation' },
              h('div', { className: 'dsp-modal', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': '确认删除模板', style: { width: 'min(460px, calc(100vw - 44px))' } },
                h('div', { className: 'dsp-modalHead' }, h('h3', { className: 'dsp-modalTitle' }, '删除预设模板？')),
                h('div', { className: 'dsp-modalBody' }, h('p', { style: { margin: 0 } }, '将从当前草稿删除模板「' + templateDeleteTarget.name + '」及其 ' + templateDeleteTarget.presets.length + ' 个预设。其他模板不受影响；保存更改后才会从 DSH 注册表移除。')),
                h('div', { className: 'dsp-modalFoot' },
                  h('button', { type: 'button', className: 'dsp-btn', onClick: () => setTemplateDeleteTarget(null) }, '取消'),
                  h('button', { type: 'button', className: 'dsp-btn dsp-btnDanger', onClick: confirmTemplateDelete }, '确认删除模板')))) : null,
            migrationPending.length > 0 ? h(MigrationModal, { pending: migrationPending, busy: migrationBusy, error: migrationError, onChoose: decideMigration }) : null)
        }
        ctx.slots.inject('settings.section', () => {
          const dispose = ctx.slots.register({
            name: 'settings.section',
            id: 'multi-agent-presets',
            order: 15,
            label: () => '多智能体预设',
          }, MultiAgentPresetPanel)
          // The renderer stamps every entry with its Loader module. The Plugins
          // page treats that stamp as "show this settings section on the bundle
          // detail page" (dsh-client-ui-plugin-manager config ledger). Detach
          // only that attribution so this dedicated Settings tab is not
          // duplicated inside the plugin page; its global registration stays.
          for (const entry of ctx.slots.entries('settings.section')) {
            if (entry.options.id === 'multi-agent-presets') entry.module = undefined
          }
          return dispose
        })
        ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
          name: 'conversation.session.panel.section',
          id: 'multi-agent-task-progress',
          order: 180,
          label: () => '任务进度',
        }, TaskProgressSection))
      },
    }
    Object.defineProperty(api, '__taskProgressTest', { value: { buildTeamOverview, buildTaskTreeView, leadPresetIdsFromSnapshot } })
    return api
  },
})
