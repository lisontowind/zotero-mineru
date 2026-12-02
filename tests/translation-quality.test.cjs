const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const script = fs.readFileSync(path.join(__dirname, '../mineru.js'), 'utf8');
const settings = { apiBaseURL: 'https://llm.example/v1', apiKey: 'TEST', model: 'test' };

function harness(respond, locale = 'en-US') {
  const requests = [];
  const context = {
    URL, AbortController, setTimeout, clearTimeout,
    Zotero: { locale, debug() {}, logError() {}, Promise: { delay: async () => {} } },
    fetch: async (_url, options) => {
      const payload = JSON.parse(options.body);
      const request = JSON.parse(payload.messages[1].content);
      requests.push({ request, payload });
      const result = await respond(request, options.signal);
      const content = typeof result === 'string' ? result : JSON.stringify(result);
      return { ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'stop', message: { content } }] }) };
    }
  };
  vm.createContext(context);
  vm.runInContext(script, context);
  return { requests, m: context.ZoteroMineru };
}

test('one request translates prose while restoring formulas, citations, links, code, images and both table formats', async () => {
  const displayMath = String.raw`$$
p = \frac{1}{2}

\tag{12}
$$
\[
q = 4

+ 3
\]`;
  const fence = '~~~text\n![Code example](missing.png)\n\nconst sample = "raw";\n~~~';
  const markup = [
    '# Results', '',
    String.raw`Results use $p<0.05$, \(x + y\), −1.25e-3, 12.5% and [2, 4–7]. See [paper](docs/paper_(final).md) or doi:10.1000/182.`,
    '',
    '1. **Results** use ``a|b`` and 20mg.',
    '',
    '| Results | Signal |',
    '| :--- | ---: |',
    '| Results \\| signal | ``a|b`` with $x\\mid y$ |',
    '',
    '<table><caption>Results</caption><tbody><tr>',
    '<td colspan="2">Results &amp; signal $x<y$ <code>a|b</code></td>',
    '',
    '</tr></tbody></table>',
    '',
    displayMath, '',
    fence, '',
    '![Image](zotero-mineru-image://img-1)'
  ].join('\n');
  const translate = text => text.replaceAll('Results', '结果').replaceAll('Signal', '信号');
  const { m, requests } = harness(({ segments }) => ({
    segments: segments.map(({ id, text }) => ({ id, text: translate(text) })).reverse()
  }));
  const translation = await m.callLLMForTranslation(markup, '中文', settings, 1, 1);
  assert.equal(translation, translate(markup));
  assert.equal(requests.length, 1);
  const sent = JSON.stringify(requests[0].request);
  for (const literal of ['0.05', 'x + y', '-3', '12.5', '4–7', 'paper_(final)', '10.1000', '20mg', 'a|b', 'colspan', 'missing.png', 'img-1', 'frac']) {
    assert(!sent.includes(literal), literal);
  }
  assert(sent.includes('⟦M0:'));
  const blocks = Array.from(m.splitTranslationBlocks(markup));
  assert(blocks.some(block => block.includes('<table>') && block.includes('</table>')));
  assert(blocks.some(block => block.includes('p = ') && block.includes('tag{12}')));
  assert(blocks.some(block => block.includes('q = 4\n\n+ 3')));
  assert(blocks.includes(fence));
});

test('inline placeholders can move within a segment and local content needs no requests', async () => {
  const { m, requests } = harness(({ segments }) => ({
    segments: [{ id: segments[0].id, text: segments[0].text.match(/⟦M\d+:\d+⟧/)[0] + ' 时成立' }]
  }));
  assert.equal(await m.callLLMForTranslation('Valid when $x=1$.', '中文', settings, 1, 1), '$x=1$ 时成立');
  const literal = '~~~js\nconst x = "![Example](missing.png)";\n~~~\n\n$$x=1$$\n\n![Image](https://image.example/image.png)\n\n42%';
  assert.equal(await m.callLLMForTranslation(literal, '中文', { ...settings, translateSemanticReview: true }, 1, 1), literal);
  assert.equal(requests.length, 1);
});

test('ordinal digits are protected while their endings are available for translation', async () => {
  const { m, requests } = harness(({ segments }) => {
    const { id, text } = segments[0];
    const pattern = /⟦M\d+:\d+⟧/g;
    const tokens = text.match(pattern);
    assert.equal(text.replace(pattern, 'NUMBER'), 'Results in the NUMBERst, NUMBERnd, and NUMBERrd to NUMBERth columns.');
    return { segments: [{ id, text: `第${tokens[0]}、第${tokens[1]}和第${tokens[2]}至第${tokens[3]}列中的结果。` }] };
  });
  assert.equal(await m.callLLMForTranslation('Results in the 1st, 22nd, and 4rd to 6th columns.', '中文', settings, 1, 1),
    '第1、第22和第4至第6列中的结果。');
  assert.equal(requests.length, 1);
});

test('protects numbers joined to engineering units and translates the unit name separately', async () => {
  const { m } = harness(({ segments }) => {
    const [{ id, text }] = segments;
    const tokens = text.match(/⟦M\d+:\d+⟧/g);
    assert.equal(text.replace(/⟦M\d+:\d+⟧/g, 'NUMBER'), 'Loads are NUMBERkN and NUMBERN·m at NUMBERGPa.');
    return { segments: [{ id, text: `在 ${tokens[2]} 吉帕下，载荷分别为 ${tokens[0]} 千牛和 ${tokens[1]} 牛·米。` }] };
  });
  assert.equal(await m.callLLMForTranslation('Loads are 250kN and 5N·m at 30GPa.', '中文', settings, 1, 1),
    '在 30 吉帕下，载荷分别为 250 千牛和 5 牛·米。');
});

test('accepts digits in translated prose and still requires the source number placeholder', async () => {
  const source = 'We tested three samples at 500 rpm.';
  const { m } = harness(({ segments }) => {
    const [{ id, text }] = segments;
    const token = text.match(/⟦M\d+:\d+⟧/)[0];
    assert.equal(text.replace(token, 'NUMBER'), 'We tested three samples at NUMBER rpm.');
    return { segments: [{ id, text: `在 ${token} 转/分下测试了 3 个样本。` }] };
  });
  assert.equal(await m.callLLMForTranslation(source, '中文', settings, 1, 1), '在 500 转/分下测试了 3 个样本。');

  const prepared = m.prepareTranslationText(source);
  assert.throws(() => m.validateTranslationSegments(
    JSON.stringify({ segments: [{ id: 's1', text: '在 450 转/分下测试了 3 个样本。' }] }), prepared
  ), { code: 'TRANSLATION_PROTECTED', message: /Missing placeholder/ });
});

test('placeholder width, colons and horizontal spaces are normalized before review and restoration', async () => {
  const { m } = harness(({ segments }) => {
    const [segment] = segments;
    if (segment.source) {
      assert.equal(segment.translation, '当 ⟦M0:2⟧ 成立时，使用 ⟦M0:1⟧。');
      return { ok: true };
    }
    return { segments: [{ id: segment.id, text: '当 ⟦Ｍ０　：\t２⟧ 成立时，使用 ⟦M0 : 1⟧。' }] };
  });
  assert.equal(await m.callLLMForTranslation('Use `a` when $x=1$.', '中文',
    { ...settings, translateSemanticReview: true }, 1, 1), '当 $x=1$ 成立时，使用 `a`。');
});

test('a complete record array is accepted in ID order after trimming spaces around IDs', async () => {
  const source = 'First condition $x=1$.\n\nSecond condition.';
  const { m } = harness(({ segments }) => {
    const [first, second] = segments;
    return '```json\n' + JSON.stringify([
      { id: ` ${second.id}\t`, text: '第二个条件。' },
      { id: ` ${first.id} `, text: '第一个条件是 ' + first.text.match(/⟦M[^⟧]+⟧/)[0] + '。' }
    ]) + '\n```';
  });
  assert.equal(await m.callLLMForTranslation(source, '中文', settings, 1, 1), '第一个条件是 $x=1$。\n\n第二个条件。');
  const prepared = m.prepareTranslationText(source);
  const draft = '[{"id":" s1 ","text":"草稿 ⟦Ｍ０：１⟧"}]';
  assert.equal(m.getRejectedTranslationDraft(draft, prepared), '草稿 $x=1$');
  assert.throws(() => m.validateTranslationSegments('["第一段","第二段"]', prepared), { code: 'TRANSLATION_FORMAT' });
});

test('normalizes model-added bold and soft wraps while keeping source emphasis and line structure', async () => {
  const source = '# Applied loading\n\n- Axial tension\n\nThe **load** increased.';
  const { m } = harness(({ segments }) => {
    const tokens = segments[2].text.match(/⟦M\d+:\d+⟧/g);
    return { segments: [
      { id: segments[0].id, text: '施加的\r\n载荷条件' },
      { id: segments[1].id, text: '轴向\n拉力' },
      { id: segments[2].id, text: `在 **测试后**\r\n${tokens[0]}载荷${tokens[1]}增大。` }
    ] };
  });
  assert.equal(await m.callLLMForTranslation(source, '中文', settings, 1, 1),
    '# 施加的 载荷条件\n\n- 轴向 拉力\n\n在 测试后\n**载荷**增大。');

  for (const text of ['载荷条件\r\n\r\n额外段落', '载荷条件\n# 新标题', '载荷条件\n- 新列表', '载荷条件\n1. 新列表']) {
    const prepared = m.prepareTranslationText('# Loading condition');
    assert.throws(() => m.validateTranslationSegments(JSON.stringify({ segments: [{ id: 's1', text }] }), prepared),
      { code: 'TRANSLATION_PROTECTED', message: /document structure/ });
  }
});

test('invalid sections, missing or misplaced placeholders, and extra table separators are rejected', async () => {
  const source = 'Condition $x=1$\n\nCondition $y=2$';
  for (const [code, message, change] of [
    ['TRANSLATION_FORMAT', /Segment s2.*Missing translation segment/, entries => entries.slice(0, 1)],
    ['TRANSLATION_FORMAT', /Segment s1.*Duplicate segment ID/, entries => [entries[0], { ...entries[0], id: ' s1 ' }]],
    ['TRANSLATION_FORMAT', /invalid or unknown segment ID/, entries => [entries[0], { id: 's3', text: entries[1].text }]],
    ['TRANSLATION_FORMAT', /Segment s1.*empty or invalid/, entries => [{ ...entries[0], text: ' ' }, entries[1]]],
    ['TRANSLATION_PROTECTED', /Segment s1.*Missing placeholder/, entries => [{ ...entries[0], text: 'Missing formula' }, entries[1]]],
    ['TRANSLATION_PROTECTED', /Segment s1.*another segment/, entries => entries.map((entry, index) =>
      ({ ...entry, text: entries[1 - index].text.replace(':', '：') }))],
    ['TRANSLATION_PROTECTED', /Segment s1.*Duplicate placeholder/, entries => [{ ...entries[0], text: entries[0].text + ' ⟦Ｍ０ ： １⟧' }, entries[1]]],
    ['TRANSLATION_PROTECTED', /Segment s1.*Invalid placeholder/, entries => [{ ...entries[0], text: 'Condition ⟦M0:\n1⟧' }, entries[1]]],
    ['TRANSLATION_PROTECTED', /Segment s1.*extra content/, entries => [{ ...entries[0], text: entries[0].text + ' or $x=99$' }, entries[1]]],
    ['TRANSLATION_PROTECTED', /Segment s1.*extra content/, entries => [{ ...entries[0], text: entries[0].text + ' [99]' }, entries[1]]]
  ]) {
    const { m, requests } = harness(({ segments }) => ({ segments: change(segments) }));
    await assert.rejects(m.callLLMForTranslation(source, '中文', { ...settings, translateSemanticReview: true }, 1, 1), { code, message });
    assert.equal(requests.length, 1, 'local rejection skips review');
  }
  for (const extra of [' | extra', '\nSecond line']) {
    const { m } = harness(({ segments }) => ({
      segments: segments.map(entry => ({ ...entry, text: entry.text + extra }))
    }));
    await assert.rejects(m.callLLMForTranslation('| Result | Effect |\n| --- | --- |', '中文', settings, 1, 1),
      { code: 'TRANSLATION_PROTECTED' });
  }
});

test('retry summary distinguishes invalid JSON from a protected-content failure and identifies the affected segment', async () => {
  const { m } = harness(({ segments }) => segments[0].text === 'First section'
    ? '{"segments":['
    : { segments: [{ id: 's1', text: '缺少公式的译文' }] }, 'zh-CN');
  const result = await m.translateChunksWithConcurrency({
    chunks: ['First section', 'Condition $x=1$'], concurrency: 2, autoRetryCount: 1,
    translateChunk: (source, index, total) => m.callLLMForTranslation(source, '中文', settings, index + 1, total)
  });
  assert.match(m.buildFailedChunkSummary(result.failures),
    /第 1\/2 段（已尝试 2 次）.*译文 JSON 无效.*\n第 2\/2 段（已尝试 2 次）.*分片 s1.*缺少占位符/);
});

test('semantic review is opt-in and a rejected negation triggers a fresh translation', async () => {
  let drafts = 0;
  const input = 'Treatment did not improve survival.';
  const { m, requests } = harness(({ segments }) => {
    if (segments[0].source) return segments[0].translation.includes('没有')
      ? { ok: true }
      : { ok: false, issues: [{ id: 's1', kind: 'meaning' }] };
    return { segments: [{ id: 's1', text: ++drafts > 2 ? '治疗没有改善生存率。' : '治疗改善了生存率。' }] };
  });
  assert.equal(await m.callLLMForTranslation(input, '中文', settings, 1, 1), '治疗改善了生存率。');
  assert.equal(requests.length, 1);
  const reviewSettings = { ...settings, translateSemanticReview: true, translateRequestParams: { stream: true } };
  const result = await m.translateChunkWithRetry({
    chunkText: input, chunkIndex: 0, totalChunks: 1, autoRetryCount: 1,
    translateChunk: text => m.callLLMForTranslation(text, '中文', reviewSettings, 1, 1)
  });
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.equal(result.translated, '治疗没有改善生存率。');
  assert.equal(requests.length, 5);
  assert.deepEqual(requests[2].request.segments[0], { id: 's1', source: input, translation: '治疗改善了生存率。' });
  assert.equal(requests[2].payload.stream, true);
});

test('malformed or timed-out reviews reject the draft and retain its text for partial output', async () => {
  for (const verdict of ['Uncertain', { ok: false, issues: [{ id: 'nonexistent', kind: 'meaning' }] }, null]) {
    const { m } = harness(({ segments }, signal) => {
      if (!segments[0].source) return { segments: [{ id: 's1', text: '译文' }] };
      if (verdict !== null) return verdict;
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    });
    const requestTimeout = m.withRequestTimeout;
    if (verdict === null) m.withRequestTimeout = (run, _ms, label) => requestTimeout.call(m, run, 20, label);
    const drafts = [];
    await assert.rejects(m.callLLMForTranslation('Source', '中文', { ...settings, translateSemanticReview: true }, 1, 1,
      draft => drafts.push(draft)),
      verdict === null ? error => m.isTimeoutError(error) : { code: 'TRANSLATION_REVIEW' });
    assert.deepEqual(drafts, ['译文']);
  }
});

test('rejected drafts preserve text from locally invalid replies without exposing protocol wrappers', async () => {
  const source = 'Condition $x=1$\n\nOther condition';
  const { m } = harness(({ segments }) => ({ segments: [{ ...segments[0], text: '草稿 ' + segments[0].text.match(/⟦M[^⟧]+⟧/)[0].replace(':', ' ： ') }] }));
  const drafts = [];
  await assert.rejects(m.callLLMForTranslation(source, '中文', settings, 1, 1, draft => drafts.push(draft)),
    { code: 'TRANSLATION_FORMAT' });
  assert.deepEqual(drafts, ['草稿 $x=1$']);
  const prepared = m.prepareTranslationText(source);
  assert.equal(m.getRejectedTranslationDraft('可读的纯文本译文 [1]', prepared), '可读的纯文本译文 [1]');
  assert.equal(m.getRejectedTranslationDraft('{"segments":[{"id":"s1","text":"草稿"}', prepared), '');
});
