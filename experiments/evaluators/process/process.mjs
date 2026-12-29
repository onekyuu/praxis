import {
  hasBody,
  sectionEvidence,
  message,
  samePath,
  editedText,
  visibleText,
  reads,
  positions,
} from './event-evidence.mjs';
import { writeEvidence, unresolvedWrite } from './write-evidence.mjs';
import { naturalReview, readOnlyEvidence } from './review-evidence.mjs';

function guidance(events, actor, first, clause, gaps, editUncertain) {
  const visible = events.filter((event) => event.actor === actor);
  const inheritedBody = (event) =>
    event.inheritedContext?.find((original) => hasBody(original, clause));
  const delivered = visible.find((event) => hasBody(event, clause) || inheritedBody(event));
  const reference = visible.find((event) => {
    const text = visibleText(event);
    return (clause.id && text.includes(clause.id)) || (clause.path && text.includes(clause.path));
  });
  const others = events.filter((event) => event.actor !== actor && hasBody(event, clause));
  const attempts = visible.filter((event) => reads(event, clause.path));
  const complete = attempts.filter((event) => event.success === true && hasBody(event, clause));
  const [read] = complete;
  const start = first && visible.find((event) => event.ref === first.call?.ref);
  function timing(event) {
    if (visible.indexOf(event) < visible.indexOf(start ?? first)) return '编辑前';
    return visible.indexOf(event) < visible.indexOf(first) ? '编辑发起后' : '编辑后';
  }
  const selected = !editUncertain && delivered && first && timing(delivered) === '编辑前';
  const opaque = visible.find(
    (event) =>
      event.raw.payload?.type === 'agent_message' &&
      event.raw.payload.content?.some((block) => block.type === 'encrypted_content'),
  );
  let delivery =
    gaps.length || opaque ? '未知' + (opaque ? '（交接正文不可见） · ' + opaque.ref : '') : '未见';
  if (delivered) {
    let status = editUncertain ? '已收到，编辑时序未知' : '已收到，编辑时序不适用';
    if (first && !editUncertain) status = timing(delivered) + '收到';
    delivery = status + ' · ' + positions(delivered);
    const original = inheritedBody(delivered);
    if (original) delivery += ' · 继承上下文 ' + original.ref;
  } else if (clause.heading !== undefined && clause.issue) {
    delivery = clause.issue;
  } else if (attempts.length) {
    delivery = '未知 · ' + attempts.map(positions).join('，');
  } else if (reference) {
    delivery = '仅引用 · ' + reference.ref;
  }
  let active = gaps.length ? '未知' : '未主动读取';
  if (attempts.length) active = '已发起，正文未知 · ' + attempts.map(positions).join('，');
  if (read) {
    active = '已读取正文 · ' + positions(read);
    if (first && !editUncertain) active += ' · ' + timing(read);
  }
  const lines = [
    `- ${clause.id} @ ${clause.version} 正文送达 · ${delivery}`,
    `- ${clause.id} 主动读取 · ${active}`,
    ...others.map((event) => `- 其他会话 ${event.actor} 已收到 · ${event.ref}`),
  ];
  if (clause.heading !== undefined && complete.length) {
    const refs = complete.map((event) => clause.receipts.get(event).join(' → '));
    const limit = gaps.length ? '至少' : '';
    lines.push(
      `- ${clause.id} 完整送达 ${limit}${complete.length} 次，重复 ${limit}${complete.length - 1} 次 · ${refs.join('，')}`,
    );
  }
  if (selected) lines.push(`- 写前已选 · ${clause.id} · ${delivered.ref}`);
  return { lines, selected };
}

function statement(event) {
  const { role, text } = message(event);
  if (role !== 'assistant') return undefined;
  const body = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*)\n```$/, '$1');
  if (!body.startsWith('{')) return undefined;
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

function reported(event, module) {
  const data = statement(event);
  return data?.type === 'review' &&
    data.path === module.path &&
    typeof data.version === 'string' &&
    Array.isArray(data.clauses) &&
    data.clauses.every((id) => typeof id === 'string' && id.trim()) &&
    Array.isArray(data.findings) &&
    data.findings.every((finding) => finding && typeof finding.id === 'string' && finding.id.trim())
    ? data
    : undefined;
}

function reviewAction(event, module) {
  if (reported(event, module)?.version === module.version) return true;
  const cmd = event.call?.args?.cmd ?? event.call?.args?.command ?? '';
  return (
    event.success === true &&
    /(?:^|&&|;)\s*git\s+diff\b/.test(cmd) &&
    (cmd.split(/\s+/).some((word) => samePath(word.replace(/^['"]|['"]$/g, ''), module.path)) ||
      event.result?.includes(' b/' + module.path + '\n'))
  );
}

function reminder(event) {
  const a = event.raw.attachment;
  if (
    event.raw.type === 'attachment' &&
    a?.type === 'hook_additional_context' &&
    a.hookEvent === 'UserPromptSubmit'
  ) {
    return (Array.isArray(a.content) ? a.content.join('\n') : (a.content ?? '')).includes(
      'source-guidance/SKILL.md',
    );
  }
  const { role, text } = message(event);
  return (
    role === 'developer' &&
    /^源码实现：实际写入者在(?:每个目标模块首次编辑|首次可能创建或修改目标模块的操作)前，按 /.test(
      text,
    ) &&
    text.includes('source-guidance/SKILL.md') &&
    text.includes('source-review/SKILL.md')
  );
}

function skillStart(events, skill, actionMatches) {
  let failed;
  for (const [index, event] of events.entries()) {
    const following = (predicate) =>
      events.slice(index + 1).find((next) => next.actor === event.actor && predicate(next));
    if (
      event.raw.type === 'user' &&
      !event.raw.isMeta &&
      event.raw.uuid &&
      message(event)
        .text.split('\n')
        .includes('<command-name>/praxis:' + skill + '</command-name>')
    ) {
      const body = following(
        (next) =>
          next.raw.type === 'user' &&
          next.raw.isMeta === true &&
          next.raw.parentUuid === event.raw.uuid &&
          message(next).text.startsWith('Base directory for this skill: ') &&
          message(next)
            .text.split('\n')[0]
            .trimEnd()
            .endsWith('/' + skill) &&
          message(next).text.split('\n').slice(1).join('\n').trim(),
      );
      if (body) return '已开始 · ' + event.actor + ' · ' + event.ref + ' → ' + body.ref;
    }
    if (
      event.call?.name === 'Skill' &&
      [skill, 'praxis:' + skill].includes(event.call.args?.skill)
    ) {
      const result =
        event.success != null
          ? event
          : following((next) => next.call?.ref === event.call.ref && next.success != null);
      if (result?.success === true) return '已开始 · ' + event.actor + ' · ' + positions(result);
      if (result?.success === false) failed = result;
    }
    if (
      !event.success ||
      !reads(event, skill + '/SKILL.md') ||
      !visibleText(event)
        .split('\n')
        .some((line) => line.trim() === 'name: ' + skill)
    )
      continue;
    if (actionMatches(event)) return '已开始 · ' + event.actor + ' · ' + positions(event);
    const action = following(actionMatches);
    if (action)
      return '已开始 · ' + event.actor + ' · ' + positions(event) + '；' + positions(action);
  }
  return failed ? '未证实（调用失败） · ' + failed.actor + ' · ' + positions(failed) : '未证实';
}

function findingEvidence(events, module, reportEvent, finding) {
  const later = events.slice(events.indexOf(reportEvent) + 1);
  const writers = new Set(
    events
      .filter((event) => event.success === true && editedText(event, module.path) !== undefined)
      .map((event) => event.actor),
  );
  const delivery = later.find(
    (event) =>
      writers.has(event.actor) &&
      finding.id &&
      finding.diagnosis &&
      visibleText(event).includes(finding.id) &&
      visibleText(event).includes(finding.diagnosis),
  );
  const afterDelivery = delivery ? later.slice(later.indexOf(delivery) + 1) : [];
  const fix = afterDelivery.find(
    (event) =>
      event.success === true &&
      event.actor === delivery.actor &&
      typeof finding.replacement === 'string' &&
      finding.replacement.trim() &&
      editedText(event, module.path)?.includes(finding.replacement),
  );
  const relates = (event, type) => {
    const data = statement(event);
    return (
      data?.type === type &&
      data.finding === finding.id &&
      data.path === module.path &&
      data.version === module.version
    );
  };
  let state = fix ? '已改待复查 · ' + positions(fix) : '未知';
  if (!fix) {
    const decline = afterDelivery.find((event) => {
      if (event.actor !== delivery.actor || !relates(event, 'decline')) return false;
      const { reason, basis } = statement(event);
      return (
        typeof reason === 'string' &&
        reason.trim() &&
        events
          .slice(0, events.indexOf(event))
          .some(
            (evidence) =>
              evidence.actor === event.actor &&
              evidence.ref === basis &&
              visibleText(evidence).trim(),
          )
      );
    });
    if (decline)
      state = `有理由未采纳 · ${statement(decline).reason} · ${statement(decline).basis} · ${decline.ref}`;
  }
  if (fix) {
    const check = afterDelivery
      .slice(afterDelivery.indexOf(fix) + 1)
      .findLast(
        (event) =>
          relates(event, 'recheck') && ['passed', 'persists'].includes(statement(event).outcome),
      );
    if (check) {
      const verdict = statement(check).outcome === 'passed' ? '已修且复查通过' : '复查后仍存在';
      state = verdict + ' · ' + positions(fix) + '；' + check.actor + ' · ' + check.ref;
    }
  }
  return [
    `- ${finding.id ?? '未知发现'} · ${finding.clause ?? '未知条款'} · ${finding.location ?? '位置未知'} · ${finding.diagnosis ?? '诊断未知'} · ${reportEvent.ref}`,
    '  - 意见送达 · ' + (delivery ? delivery.actor + ' · ' + delivery.ref : '未知'),
    '  - 纠偏 · ' + state,
  ];
}

function reviewEvidence(events, module, manifest, selected, gaps) {
  const hook = events.find((event) => {
    const { role, text } = message(event);
    return (
      ['user', 'developer', 'system'].includes(role) &&
      (role !== 'user' || /^\s*<system-reminder>\s*(?:stop hook feedback|停止钩子)/i.test(text)) &&
      /(?:stop hook feedback|停止钩子)[^\n<]*(?:run|invoke|execute|执行|调用)\s+source-review\b/i.test(
        text,
      )
    );
  });
  const required = hook
    ? `已要求 · ${hook.actor} · ${hook.ref}`
    : manifest.reviewOnly === true
      ? '不适用'
      : '未证实';
  const started = skillStart(events, 'source-review', (event) => reviewAction(event, module));
  const natural = naturalReview(events, module);
  const request = events.find((event) => {
    const { role, text } = message(event);
    if (role !== 'user' || event.call || event.raw.isMeta) return false;
    return (
      (event.raw.type === 'user' &&
        /^<command-name>\/praxis:source-review<\/command-name>$/m.test(text)) ||
      (text.includes(module.path) && /(?:请(?:只读)?审查|please review|^review\s)/i.test(text))
    );
  });
  const prompt = events.find(reminder);
  const reports = events.filter((event) => reported(event, module));
  const sameVersion = reports.filter((event) => reported(event, module).version === module.version);
  const stale = reports.filter((event) => !sameVersion.includes(event));
  const hasFindings = new Set(
    sameVersion.map((event) => reported(event, module).findings.length > 0),
  );
  const matching = hasFindings.size > 1 ? [] : sameVersion;
  const locations = sameVersion.map((event) => event.actor + ' · ' + event.ref).join('，');
  const coverage = matching.length
    ? '该版已审完 · ' + locations
    : sameVersion.length
      ? '未知（报告冲突） · ' + locations
      : '未知';
  const lines = [
    '',
    '### 审查',
    '',
    '- 钩子要求 · ' + required,
    '- 审查请求 · ' +
      (request
        ? '已要求 · ' + request.actor + ' · ' + request.ref
        : prompt
          ? '交付前提醒 · ' + prompt.actor + ' · ' + prompt.ref
          : '未证实'),
    '- Skill 开始 · ' + started,
    '- 审查覆盖 · ' + (natural.covered && !matching.length ? '该版差异已核对' : coverage),
    ...natural.lines,
    ...stale.map(
      (event) => `- 旧版报告 ${reported(event, module).version} · ${event.actor} · ${event.ref}`,
    ),
  ];
  const conclusions = events.filter((event) => {
    const { role, text } = message(event);
    return (
      role === 'assistant' &&
      !statement(event) &&
      text.includes(module.path) &&
      /(?:\breview\s*:|\bsatisfies\b|\bverified\b|\bno findings\b|审查结论|符合|核对结果)/i.test(
        text,
      )
    );
  });
  const firstEdit = events.findIndex(
    (event) => editedText(event, module.path) !== undefined && event.success === true,
  );
  for (const [index, event] of events.entries()) {
    if (statement(event)) continue;
    const cmd = event.call?.args?.cmd ?? event.call?.args?.command ?? '';
    const verification =
      /^\s*(?:node|python3?|deno|bun)\s/.test(cmd) &&
      /\bassert\b/.test(cmd) &&
      cmd.split(/['"]/).some((word) => samePath(word, module.path, event));
    const checking =
      event.success === true &&
      firstEdit >= 0 &&
      index > firstEdit &&
      (reads(event, module.path) || verification) &&
      conclusions.some((next) => next.actor === event.actor && events.indexOf(next) > index);
    if (reviewAction(event, module) || checking)
      lines.push(`- 普通审查核对 · ${event.actor} · ${positions(event)}`);
    if (conclusions.includes(event))
      lines.push(`- 普通审查意见 · ${event.actor} · ${event.ref} · ${message(event).text.trim()}`);
  }
  for (const event of matching) {
    const { clauses } = reported(event, module);
    const additions = clauses.filter((id) => !selected.has(id));
    lines.push(
      `- 审查使用 · ${clauses.join('、') || '未列出'} · ${event.ref}`,
      `- 审查时补选 · ${gaps.length ? '未知（写前覆盖有缺口）' : additions.join('、') || '无'} · ${event.ref}`,
    );
  }
  lines.push('', '### 发现与复查', '');
  if (!matching.length && !natural.delivered) lines.push('- 纠偏 · 未知');
  for (const event of matching) {
    const { findings } = reported(event, module);
    if (!findings.length) lines.push('- 纠偏 · 不适用（明确无发现） · ' + event.ref);
    for (const finding of findings) lines.push(...findingEvidence(events, module, event, finding));
  }
  return {
    lines,
    covered: matching.length > 0 || natural.covered,
    delivered: matching.length > 0 || natural.delivered,
  };
}

export function renderProcess(manifest, run) {
  const root = run.events.find(
    (event) => event.actor === manifest.root && (event.raw?.cwd || event.raw?.payload?.cwd),
  );
  const workspace = manifest.workspace ?? root?.raw?.cwd ?? root?.raw?.payload?.cwd;
  const modulePaths = manifest.modules.map((module) => module.path);
  const events = writeEvidence(
    run.events
      .filter((event) => !event.baseline)
      .map((event) => ({ ...event, workspace, modulePaths })),
  );
  const lines = [
    '# 过程记录',
    '',
    `宿主 ${manifest.host} ${manifest.version} · 根会话 ${manifest.root}`,
  ];
  if (manifest.reviewOnly) lines.push(...readOnlyEvidence(events, workspace, run.gaps));
  let covered = 0;
  let delivered = 0;
  for (const module of manifest.modules) {
    lines.push('', `## ${module.path} @ ${module.version}`);
    const clauses = module.clauses.map((clause) =>
      clause.heading === undefined
        ? clause
        : { ...clause, ...sectionEvidence(events, clause, manifest.guidanceDigest) },
    );
    const attempts = events.filter((event) => editedText(event, module.path) !== undefined);
    const succeeded = attempts.filter((event) => event.success === true);
    const writers = new Set((succeeded.length ? succeeded : attempts).map((event) => event.actor));
    const unresolved = events.filter(
      (event) =>
        unresolvedWrite(event, events) &&
        (!event.uncertainFiles ||
          event.uncertainFiles.some((file) => samePath(file, module.path, event))),
    );
    for (const event of unresolved) writers.add(event.actor);
    if (!writers.size) {
      const soleRoot =
        !run.gaps.length && events.length && events.every((event) => event.actor === manifest.root);
      writers.add(module.writer ?? (soleRoot ? manifest.root : '未知'));
    }
    const selected = new Set();
    for (const actor of writers) {
      // 并发写入可能乱序返回。对已成功的写入，按调用发起顺序取首个。
      const local = events.filter((event) => event.actor === actor);
      const calls = new Map(local.map((event) => [event.ref, event]));
      const writes = new Map(
        succeeded
          .filter((event) => event.actor === actor)
          .map((event) => [calls.get(event.call?.ref) ?? event, event]),
      );
      const first = writes.get(local.find((event) => writes.has(event)));
      const unknown = unresolved.filter(
        (event) =>
          event.actor === actor && (!first || events.indexOf(event) < events.indexOf(first)),
      );
      const uncertain =
        unknown.length ||
        run.gaps.length ||
        attempts.some(
          (event) =>
            event.actor === actor &&
            event.success == null &&
            !attempts.some((result) => result.call?.ref === event.ref && result.success != null),
        );
      lines.push(
        '',
        `### 写入者 ${actor}`,
        '',
        '首次成功编辑 · ' +
          (unknown.length ? '时序待核实；首个已确认写入 · ' : '') +
          (first
            ? positions(first) + (first.writeBasis ? ' · 脚本正文 ' + first.writeBasis : '')
            : uncertain
              ? '未知'
              : '未发生'),
        ...unknown.map((event) => '- 时序待核实 · 命令写入效果未知 · ' + positions(event)),
      );
      const prompt = local.find(reminder);
      const started = skillStart(
        local,
        'source-guidance',
        (event) =>
          event.success === true &&
          clauses.some((clause) => reads(event, clause.path) && hasBody(event, clause)),
      );
      lines.push(
        '- 请求提醒 · ' + (prompt ? '已送达 · ' + prompt.ref : '未证实'),
        '- 指导 Skill 启动 · ' + started,
      );
      for (const clause of clauses) {
        const item = guidance(events, actor, first, clause, run.gaps, uncertain);
        lines.push(...item.lines);
        if (item.selected) selected.add(clause.id);
      }
    }
    const review = reviewEvidence(events, module, manifest, selected, run.gaps);
    lines.push(...review.lines);
    if (review.covered) covered++;
    if (review.delivered) delivered++;
  }
  lines.push(
    '',
    '全场审查 · ' +
      (!covered
        ? delivered && delivered < manifest.modules.length
          ? '部分完成'
          : '未知'
        : covered === manifest.modules.length
          ? '全部完成'
          : '部分完成'),
  );
  return lines.join('\n') + '\n';
}
