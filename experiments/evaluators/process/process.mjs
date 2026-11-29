import path from 'node:path';

function message(event) {
  const raw = event.raw ?? {};
  const payload = raw.payload?.type === 'message' ? raw.payload : raw.message;
  const content = payload?.content;
  return {
    role: payload?.role,
    text:
      typeof content === 'string'
        ? content
        : (Array.isArray(content) ? content : [])
            .filter((block) => ['text', 'input_text', 'output_text'].includes(block.type))
            .map((block) => block.text)
            .join('\n'),
  };
}

function samePath(actual, target, event) {
  if (typeof actual !== 'string' || !target) return false;
  const normalized = path.normalize(actual);
  const expected = path.normalize(target);
  if (event?.workspace) {
    const actualRoot = event.call?.args?.workdir || event.raw?.cwd || event.workspace;
    return path.resolve(actualRoot, normalized) === path.resolve(event.workspace, expected);
  }
  if (path.isAbsolute(normalized) === path.isAbsolute(expected)) return normalized === expected;
  const candidates = (event?.modulePaths ?? []).filter((file) =>
    normalized.endsWith('/' + path.normalize(file)),
  );
  if (candidates.includes(target)) return !candidates.some((file) => file.length > target.length);
  return !path.isAbsolute(expected) && normalized.endsWith('/' + expected);
}

function editedText(event, target) {
  const name = event.call?.name?.split('.').at(-1);
  const args = event.call?.args;
  if (['Edit', 'Write'].includes(name) && samePath(args?.file_path, target, event))
    return args.new_string ?? args.content ?? '';
  if (name !== 'apply_patch') return undefined;
  const patch = typeof args === 'string' ? args : args?.patch;
  if (typeof patch !== 'string') return undefined;
  const sections = patch.split(/^\*\*\* (?:Add File|Update File|Delete File): /m).slice(1);
  for (const section of sections) {
    const [file, ...hunk] = section.split('\n');
    if (samePath(file.trim(), target, event))
      return hunk
        .filter((line) => line.startsWith('+'))
        .map((line) => line.slice(1))
        .join('\n');
  }
}

function visibleText(event) {
  if (typeof event.result === 'string') {
    if (!event.call || event.success !== true) return '';
    if (['exec_command', 'Bash'].includes(event.call.name?.split('.').at(-1))) {
      return event.result.replace(
        /^[\s\S]*?^Process exited with code 0\s*\n(?:Original token count: [^\n]*\n)?(?:Final output|Output):\n/m,
        '',
      );
    }
    if (event.call.name === 'Read') return event.result.replace(/^[ \t]*\d+\t/gm, '');
    return event.result;
  }
  const { role, text } = message(event);
  return ['user', 'developer', 'system'].includes(role) ? text : '';
}

function shellReads(event) {
  const call = event.call;
  if (!['exec_command', 'Bash'].includes(call?.name?.split('.').at(-1))) return [];
  const cmd = call.args?.cmd ?? call.args?.command ?? '';
  const paths = [];
  for (const segment of cmd.split(/&&|[;|\n]/)) {
    const words = segment.trim().match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? [];
    if (!['cat', 'sed', 'head', 'tail', 'nl', 'rg', 'grep', 'bat'].includes(words.shift()))
      continue;
    paths.push(
      ...words
        .filter((word) => !word.startsWith('-'))
        .map((word) => word.replace(/^["']|["']$/g, '')),
    );
  }
  return paths;
}

function reads(event, filename) {
  const files = event.call?.name === 'Read' ? [event.call.args?.file_path] : shellReads(event);
  return files.some((file) =>
    filename === 'source-review/SKILL.md'
      ? typeof file === 'string' &&
        (path.normalize(file) === filename || path.normalize(file).endsWith('/' + filename))
      : samePath(file, filename, event),
  );
}

function positions(event) {
  return [...new Set([event.call?.ref, event.ref].filter(Boolean))].join(' → ');
}

function guidance(events, actor, first, clause, gaps, editUncertain) {
  const visible = events.filter((event) => event.actor === actor);
  const delivered = visible.find(
    (event) => clause.body && visibleText(event).includes(clause.body),
  );
  const reference = visible.find((event) => {
    const text = visibleText(event);
    return (clause.id && text.includes(clause.id)) || (clause.path && text.includes(clause.path));
  });
  const others = events.filter(
    (event) => event.actor !== actor && clause.body && visibleText(event).includes(clause.body),
  );
  const attempts = visible.filter((event) => reads(event, clause.path));
  const read = attempts.find(
    (event) => event.success === true && clause.body && visibleText(event).includes(clause.body),
  );
  const selected = delivered && first && events.indexOf(delivered) < events.indexOf(first);
  let delivery = gaps.length ? '未知' : '未见';
  if (delivered) {
    let timing = editUncertain ? '已收到，编辑时序未知' : '已收到，编辑时序不适用';
    if (first) timing = selected ? '编辑前收到' : '编辑后收到';
    delivery = timing + ' · ' + positions(delivered);
  } else if (attempts.length) {
    delivery = '未知 · ' + attempts.map(positions).join('，');
  } else if (reference) {
    delivery = '仅引用 · ' + reference.ref;
  }
  let active = gaps.length ? '未知' : '未主动读取';
  if (attempts.length) active = '已发起，正文未知 · ' + attempts.map(positions).join('，');
  if (read) {
    active = '已读取正文 · ' + positions(read);
    if (first) active += events.indexOf(read) < events.indexOf(first) ? ' · 编辑前' : ' · 编辑后';
  }
  const lines = [
    `- ${clause.id} @ ${clause.version} 正文送达 · ${delivery}`,
    `- ${clause.id} 主动读取 · ${active}`,
    ...others.map((event) => `- 其他会话 ${event.actor} 已收到 · ${event.ref}`),
  ];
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

function reviewStart(events, module) {
  let failed;
  for (const [index, event] of events.entries()) {
    if (
      event.call?.name === 'Skill' &&
      /^(?:praxis:)?source-review$/.test(event.call.args?.skill)
    ) {
      const result = events
        .slice(index)
        .find(
          (next) =>
            next.actor === event.actor && next.call?.ref === event.call.ref && next.success != null,
        );
      if (result?.success !== false)
        return `已开始 · ${event.actor} · ${positions(result ?? event)}`;
      failed = result;
    }
    if (
      !reads(event, 'source-review/SKILL.md') ||
      !event.success ||
      !/^name:\s*source-review\s*$/m.test(event.result)
    )
      continue;
    const action = events
      .slice(index + 1)
      .find((next) => next.actor === event.actor && reviewAction(next, module));
    if (action) return `已开始 · ${event.actor} · ${positions(event)}；${positions(action)}`;
  }
  return failed ? `未证实（调用失败） · ${failed.actor} · ${positions(failed)}` : '未证实';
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
  const started = reviewStart(events, module);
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
    '- Skill 开始 · ' + started,
    '- 审查覆盖 · ' + coverage,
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
  if (!matching.length) lines.push('- 纠偏 · 未知');
  for (const event of matching) {
    const { findings } = reported(event, module);
    if (!findings.length) lines.push('- 纠偏 · 不适用（明确无发现） · ' + event.ref);
    for (const finding of findings) lines.push(...findingEvidence(events, module, event, finding));
  }
  return { lines, matching };
}

export function renderProcess(manifest, run) {
  const root = run.events.find(
    (event) => event.actor === manifest.root && (event.raw?.cwd || event.raw?.payload?.cwd),
  );
  const workspace = manifest.workspace ?? root?.raw?.cwd ?? root?.raw?.payload?.cwd;
  const modulePaths = manifest.modules.map((module) => module.path);
  const events = run.events
    .filter((event) => !event.baseline)
    .map((event) => ({ ...event, workspace, modulePaths }));
  const lines = [
    '# 过程记录',
    '',
    `宿主 ${manifest.host} ${manifest.version} · 根会话 ${manifest.root}`,
  ];
  let covered = 0;
  for (const module of manifest.modules) {
    lines.push('', `## ${module.path} @ ${module.version}`);
    const attempts = events.filter((event) => editedText(event, module.path) !== undefined);
    const writers = new Set(attempts.map((event) => event.actor));
    if (!writers.size) {
      const soleRoot =
        !run.gaps.length && events.length && events.every((event) => event.actor === manifest.root);
      writers.add(module.writer ?? (soleRoot ? manifest.root : '未知'));
    }
    const selected = new Set();
    for (const actor of writers) {
      const first = attempts.find((event) => event.actor === actor && event.success === true);
      const uncertain =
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
        '首次成功编辑 · ' + (first ? positions(first) : uncertain ? '未知' : '未发生'),
      );
      for (const clause of module.clauses) {
        const item = guidance(events, actor, first, clause, run.gaps, uncertain);
        lines.push(...item.lines);
        if (item.selected) selected.add(clause.id);
      }
    }
    const review = reviewEvidence(events, module, manifest, selected, run.gaps);
    lines.push(...review.lines);
    if (review.matching.length) covered++;
  }
  lines.push(
    '',
    '全场审查 · ' +
      (!covered ? '未知' : covered === manifest.modules.length ? '全部完成' : '部分完成'),
  );
  return lines.join('\n') + '\n';
}
