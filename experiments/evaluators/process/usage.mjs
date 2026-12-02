function responseRows(events, gaps) {
  const responses = new Map();
  const contexts = new Map();
  for (const event of events) {
    const { raw, actor } = event;
    if (raw.type === 'turn_context' && raw.payload.turn_id)
      contexts.set(JSON.stringify([actor, raw.payload.turn_id]), event);
    const claude = raw.type === 'assistant';
    const record = claude ? raw.message : raw.payload;
    if (!claude && raw.type !== 'token_usage_record' && record?.type !== 'token_usage_record')
      continue;
    if (event.baseline) continue;
    if (record?.thread_id && record.thread_id !== actor) {
      gaps.push('计数记录属于另一线程 ' + record.thread_id + '（' + event.ref + '）。');
      continue;
    }
    const id = claude ? record?.id : record?.response_id;
    if (!id) {
      gaps.push('缺少响应标识，无法逐笔计数（' + event.ref + '）。');
      continue;
    }
    const key = JSON.stringify([actor, id]);
    const row = responses.get(key) ?? { event, id, claude, blocks: [], refs: new Set() };
    row.refs.add(event.ref);
    const context = contexts.get(JSON.stringify([actor, record.turn_id]));
    if (context) {
      row.config = context.raw.payload.model;
      row.refs.add(context.ref);
    }
    if (claude && typeof raw.requestedModel === 'string') row.config = raw.requestedModel;
    row.model = record.model ?? row.model;
    if (Array.isArray(record.content)) row.blocks.push(...record.content);
    const usage = record.usage ?? {};
    const priorTotal = counts(row).at(-1);
    const total = counts({ usage, claude }).at(-1);
    // Claude can emit partial content blocks and replay them after the final block.
    if (!count(priorTotal) || (count(total) && total >= priorTotal)) row.usage = usage;
    responses.set(key, row);
  }
  for (const { raw, actor, ref } of events) {
    const p = raw.payload;
    if (!p?.response_id) continue;
    const row = responses.get(JSON.stringify([actor, p.response_id]));
    if (!row) continue;
    if (p.type === 'auto_approval') row.auxiliary = true;
    else if (['function_call', 'custom_tool_call'].includes(p.type))
      row.blocks.push({ type: 'tool_use', name: p.name, input: p.arguments });
    else if (p.type === 'message' && p.role === 'assistant' && Array.isArray(p.content)) {
      row.blocks.push(
        ...p.content
          .filter((block) => block.type === 'output_text')
          .map((block) => ({ type: 'text', text: block.text })),
      );
    } else continue;
    row.refs.add(ref);
  }
  return [...responses.values()];
}

const count = (n) => Number.isSafeInteger(n) && n >= 0;
const sum = (values) => (values.every(count) ? values.reduce((a, b) => a + b, 0) : undefined);

function counts({ usage = {}, claude }) {
  if (claude) {
    const {
      input_tokens: input,
      output_tokens: output,
      cache_read_input_tokens: read,
      cache_creation_input_tokens: write,
    } = usage;
    return [
      input,
      output,
      read,
      write,
      usage.output_tokens_details?.thinking_tokens,
      sum([input, output, read, write]),
    ];
  }
  return [
    usage.input_tokens,
    usage.output_tokens,
    usage.cached_input_tokens ?? usage.input_tokens_details?.cached_tokens,
    usage.cache_write_input_tokens,
    usage.reasoning_output_tokens ?? usage.output_tokens_details?.reasoning_tokens,
    usage.total_tokens ?? sum([usage.input_tokens, usage.output_tokens]),
  ];
}

function tableRow(values) {
  return (
    '| ' +
    values
      .map((value) =>
        String(value ?? '未知')
          .replaceAll('|', '\\|')
          .replaceAll('\n', ' '),
      )
      .join(' | ') +
    ' |'
  );
}

function counterRows(events, responses, gaps) {
  // Work in counter coordinates. File order alone cannot show whether a response
  // was already included in a snapshot (the two records may arrive in either order).
  const spans = new Map();
  for (const row of responses) {
    const list = spans.get(row.event.actor) ?? [];
    const end = row.event.raw.payload?.thread_token_usage?.total_tokens;
    const total = counts(row).at(-1);
    list.push({
      end,
      start: count(end) && count(total) ? end - total : undefined,
      ref: row.event.ref,
    });
    spans.set(row.event.actor, list);
  }
  const ambiguous = new Set();
  const readings = new Map();
  for (const { actor, raw } of events) {
    const end = raw.payload?.info?.total_token_usage?.total_tokens;
    if (raw.payload?.type !== 'token_count' || !count(end)) continue;
    if (readings.has(actor) && end < readings.get(actor)) ambiguous.add(actor);
    readings.set(actor, end);
  }
  const intervalContexts = new Map();
  const previous = new Map();
  const rows = [];
  for (const event of events) {
    const record = event.raw.payload;
    const contexts = intervalContexts.get(event.actor) ?? [];
    if (event.raw.type === 'turn_context' && record?.model) {
      contexts.push(event);
      intervalContexts.set(event.actor, contexts);
    }
    if (record?.type !== 'token_count') continue;
    const reading = record.info?.total_token_usage;
    if (!count(reading?.total_tokens)) continue;
    const actorSpans = spans.get(event.actor) ?? [];
    if (contexts.length) intervalContexts.set(event.actor, contexts.slice(-1));
    const prior = previous.get(event.actor);
    previous.set(event.actor, { event, reading });
    if (event.baseline) continue;
    if (!prior) {
      if (!actorSpans.length)
        gaps.push('缺少起点读数，之前区间用量未知（' + event.actor + '，' + event.ref + '）。');
      continue;
    }
    const usage = {};
    for (const [field, value] of Object.entries(reading)) {
      if (count(value) && count(prior.reading[field])) usage[field] = value - prior.reading[field];
    }
    if (Object.values(usage).some((value) => value < 0)) {
      gaps.push('计数器重置，区间用量未知（' + prior.event.ref + ' → ' + event.ref + '）。');
      continue;
    }
    const config = [...new Set(contexts.map((e) => e.raw.payload.model))].join(' → ') || undefined;
    const refs = new Set([prior.event.ref, event.ref, ...contexts.map((e) => e.ref)]);
    if (!actorSpans.length) {
      rows.push({ event, usage, from: prior.event, config, refs });
      continue;
    }
    const start = prior.reading.total_tokens;
    const end = reading.total_tokens;
    const overlapping = actorSpans.filter((span) => !(span.end <= start || span.start >= end));
    const ordered = overlapping.sort((a, b) => a.start - b.start);
    if (
      ambiguous.has(event.actor) ||
      actorSpans.some((span) => !count(span.start) || !count(span.end)) ||
      ordered.some(
        (span, i) =>
          span.start < start || span.end > end || (i > 0 && span.start < ordered[i - 1].end),
      )
    ) {
      gaps.push(
        '累计区间与响应的对应关系未知，仅保留逐笔用量（' +
          prior.event.ref +
          ' → ' +
          event.ref +
          '）。',
      );
      continue;
    }
    const recorded = ordered.reduce((total, span) => total + span.end - span.start, 0);
    if (recorded < usage.total_tokens) {
      for (const span of ordered) refs.add(span.ref);
      rows.push({
        event,
        from: prior.event,
        config,
        refs,
        usage: { total_tokens: usage.total_tokens - recorded },
      });
    }
  }
  return rows;
}

function accountInclusiveCounters(rows, manifest, gaps) {
  for (const rule of manifest.inclusiveCounters ?? []) {
    if (!rule.ref || !Array.isArray(rule.includes)) continue;
    for (const parent of rows.filter((row) => row.from && row.event.actor === rule.actor)) {
      const start = Date.parse(parent.from.time),
        end = Date.parse(parent.event.time);
      let remainder = parent.usage.total_tokens;
      for (const child of rows.filter((row) => rule.includes.includes(row.event.actor))) {
        const to = Date.parse(child.event.time),
          from = Date.parse(child.from?.time ?? child.event.time);
        if (to <= start || from > end || (child.from && from === end)) continue;
        const tokens = counts(child).at(-1);
        if (
          ![start, end, to, from].every(Number.isFinite) ||
          from < start ||
          to > end ||
          !count(tokens)
        ) {
          const childRefs = [child.from?.ref, child.event.ref].filter(Boolean).join(' → ');
          gaps.push(
            '子项 ' + childRefs + ' 无法映射到完整父区间，余额未知（' + parent.event.ref + '）。',
          );
          remainder = undefined;
          break;
        }
        remainder -= tokens;
      }
      parent.usage = count(remainder) ? { total_tokens: remainder } : {};
      parent.refs.add(rule.ref);
      gaps.push(
        '累计区间已含子会话，只列扣除已知子项后的余额；无法拆分时余额未知（' +
          rule.ref +
          '，' +
          parent.event.ref +
          '）。',
      );
    }
  }
}

function reviewBlock(block) {
  if (block.type === 'tool_use')
    return (
      block.name === 'Skill' &&
      ['source-review', 'praxis:source-review'].includes(block.input?.skill)
    );
  if (block.type !== 'text' || typeof block.text !== 'string') return false;
  try {
    const doc = JSON.parse(block.text);
    return Boolean(
      doc?.path &&
      doc.version &&
      ((doc.type === 'review' && Array.isArray(doc.findings)) ||
        (doc.type === 'recheck' && doc.finding && doc.outcome)),
    );
  } catch {
    if (
      /^#{1,6}\s+(?:源码审查报告|(?:source|code) review)\b/im.test(block.text) ||
      /^#{1,6}\s+源码审查报告/m.test(block.text)
    )
      return /(?:\S+:\d+|无发现|未发现问题|no findings)/i.test(block.text);
    return /^(?:review|审查(?:结论)?)[：:]\s*.+(?:satisfies|passes|fails|findings?|violates|通过|符合|违反|发现)/im.test(
      block.text,
    );
  }
}

function roleOf(row) {
  if (row.auxiliary) return '辅助';
  const blocks = row.blocks ?? [];
  const writer = blocks.some(
    (block) =>
      block.type === 'tool_use' &&
      ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'apply_patch'].includes(block.name),
  );
  const reviewer = blocks.some(reviewBlock);
  if (writer && reviewer) return '写入与审查混合';
  if (writer) return '写入者';
  if (reviewer) return '审查者';
  return '角色未知';
}

function validatePricing(pricing) {
  if (
    typeof pricing?.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(pricing.currency) ||
    typeof pricing.ref !== 'string' ||
    !pricing.ref.trim() ||
    !pricing.models ||
    typeof pricing.models !== 'object' ||
    Array.isArray(pricing.models) ||
    !Object.keys(pricing.models).length
  ) {
    throw new Error('pricing 需要币种 currency、价表来源 ref 和按实际模型填写的费率 models。');
  }
  for (const [model, rate] of Object.entries(pricing.models)) {
    const fields = ['input', 'cacheRead', 'output'];
    if (rate && Object.hasOwn(rate, 'cacheWrite')) fields.push('cacheWrite');
    if (!rate || fields.some((field) => !Number.isFinite(rate[field]) || rate[field] < 0))
      throw new Error(model + ' 的每百万 token 费率必须为非负有限数。');
  }
  if (
    pricing.referenceModel !== undefined &&
    (typeof pricing.referenceModel !== 'string' ||
      !Object.hasOwn(pricing.models, pricing.referenceModel))
  )
    throw new Error('pricing.referenceModel 必须对应 models 中的参考模型费率。');
}

function priceRow(pricing, model, claude, [input, output, read, write, , total]) {
  if (model === '未知') return { reason: '实际模型未知' };
  if (!Object.hasOwn(pricing.models, model)) return { reason: '缺少模型费率' };
  const rate = pricing.models[model];
  if (![input, output, read, total].every(count)) return { reason: '用量拆分不足' };

  let ordinary = input;
  let separateWrites = 0;
  if (claude) {
    if (!count(write) || input + output + read + write !== total)
      return { reason: '用量拆分不足或与合计不符' };
    if (write > 0 && rate.cacheWrite === undefined) return { reason: '缺少缓存写入费率' };
    separateWrites = write;
  } else {
    ordinary -= read;
    if (rate.cacheWrite !== undefined) {
      if (!count(write)) return { reason: '用量拆分不足，缺少缓存写入数' };
      ordinary -= write;
      separateWrites = write;
    }
    if (ordinary < 0 || input + output !== total) return { reason: '缓存或总量与输入输出不符' };
  }
  const amount =
    (ordinary * rate.input +
      read * rate.cacheRead +
      separateWrites * (rate.cacheWrite ?? 0) +
      output * rate.output) /
    1_000_000;
  if (!Number.isFinite(amount)) return { reason: '金额超出计算范围' };
  return { ordinary, amount };
}

const formatAmount = (amount) => Number(amount.toPrecision(12)).toString();

export function renderUsage(manifest, run) {
  const { pricing } = manifest;
  if (pricing !== undefined) validatePricing(pricing);
  const gaps = [...run.gaps];
  const rows = responseRows(run.events, gaps);
  rows.push(...counterRows(run.events, rows, gaps));
  accountInclusiveCounters(rows, manifest, gaps);
  const groups = new Map();
  let subtotal;
  let estimated = 0;
  let pricedRows = 0;
  const lines = [
    '# 用量账',
    '',
    manifest.host + ' ' + manifest.version + ' · 根会话 ' + manifest.root,
    '',
    '计量单位为 token。Codex 缓存与推理列为已包含明细，Claude 缓存读取与写入单独计入合计。',
    '',
    tableRow([
      '会话',
      '响应或区间',
      '角色',
      '客户端配置',
      '响应模型',
      '实际模型',
      '输入',
      '输出',
      '缓存读取',
      '缓存写入',
      '推理',
      '合计',
      ...(pricing ? ['普通输入（计价）', '估算金额（' + pricing.currency + '）'] : []),
      '证据',
    ]),
    tableRow(Array(pricing ? 15 : 13).fill('---')),
  ];
  for (const row of rows) {
    const values = counts(row);
    const role = roleOf(row);
    const refs = row.refs ? [...row.refs] : [row.from.ref, row.event.ref];
    const routes = (manifest.routes ?? []).filter(
      (entry) =>
        entry.ref &&
        entry.model &&
        (entry.scope === 'run' || (row.id && entry.responseId === row.id)) &&
        (!entry.actor || entry.actor === row.event.actor),
    );
    const models = new Set(routes.map((entry) => entry.model));
    const model = models.size === 1 ? routes[0].model : '未知';
    refs.push(...routes.map((entry) => entry.ref));
    if (models.size > 1)
      gaps.push(
        '实际模型未知，路由无法逐笔核实（' +
          routes.map((entry) => entry.model + ' ' + entry.ref).join('、') +
          '）。',
      );
    const key = JSON.stringify([role, model]);
    const group = groups.get(key) ?? { role, model };
    if (count(values.at(-1))) group.tokens = (group.tokens ?? 0) + values.at(-1);
    groups.set(key, group);
    const priceCells = [];
    if (pricing) {
      const price = priceRow(pricing, pricing.referenceModel ?? model, row.claude, values);
      if (price.reason) {
        priceCells.push(undefined, '未知（' + price.reason + '）');
      } else {
        estimated += price.amount;
        pricedRows++;
        priceCells.push(price.ordinary, formatAmount(price.amount));
      }
    }
    lines.push(
      tableRow([
        row.event.actor,
        row.id ?? '累计差额',
        role,
        row.config ?? manifest.configuredModel,
        row.model,
        model,
        ...values,
        ...priceCells,
        refs.join('、'),
      ]),
    );
    if (count(values.at(-1))) subtotal = (subtotal ?? 0) + values.at(-1);
  }
  lines.push(
    '',
    '## 角色 × 实际模型小计',
    '',
    '| 角色 | 实际模型 | token |',
    '| --- | --- | --- |',
  );
  for (const { role, model, tokens } of groups.values())
    lines.push(tableRow([role, model, tokens]));
  lines.push('', '已知小计：' + (subtotal ?? '未知'));
  const meter = manifest.total;
  if (meter?.complete && count(meter.tokens) && meter.ref) {
    lines.push('整场总量：' + meter.tokens + '（' + meter.ref + '）');
    if (meter.basis !== 'input+output+independent-cache') {
      lines.push(
        '对账失败，整场口径 ' +
          (meter.basis ?? '未知') +
          ' 与逐笔输入、输出及独立缓存的合计无法比较。',
      );
    } else if (count(subtotal)) {
      const difference = meter.tokens - subtotal;
      if (difference < 0)
        lines.push(
          '对账失败，差额 ' +
            difference +
            '。小计来源见逐笔记录，自 ' +
            rows[0].event.ref +
            ' 起。',
        );
      else lines.push('未归属：' + difference);
    }
  } else {
    lines.push('整场总量：未知（缺少完整且可回查的本场总量来源）。');
  }
  if (pricing) {
    const money = pricing.currency + ' ' + formatAmount(estimated);
    const complete =
      pricedRows > 0 &&
      pricedRows === rows.length &&
      !gaps.length &&
      meter?.complete &&
      meter.ref &&
      meter.basis === 'input+output+independent-cache' &&
      meter.tokens === subtotal;
    const basis = pricing.referenceModel
      ? '统一参考模型 ' + pricing.referenceModel
      : '按已核实的实际模型';
    lines.push(
      '',
      '## 费用估算',
      '',
      '换算口径：' + basis,
      '每百万 token 价表来源：' + pricing.ref,
      '已估记录：' + pricedRows + '/' + rows.length,
      '已估小计：' + (pricedRows ? money : '未知'),
      '整场估算：' + (complete ? money : '未知（见逐笔估算及本场对账）。'),
    );
  }
  if (gaps.length)
    lines.push('', '## 证据缺口', '', ...[...new Set(gaps)].map((gap) => '- ' + gap));
  return lines.join('\n') + '\n';
}
