import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemo, parseDemoOutput, DEMO_SCHEMA, TEXT_MAX } from '../src/features/chat/demo.mjs';
import { AiError, createGeminiClient } from '../src/features/chat/ai.mjs';
import { createCapturingLog } from './support/fake-google.mjs';

const answer = { customer: 'Sam, Oak Cafe', neededBy: 'Friday', lines: [{ item: 'large gloves', quantity: 4 }] };
const google = (value, seen) => async (url, init) => {
  seen?.push(JSON.parse(init.body));
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] }), { status: 200 });
};

test('demo: sends its own schema and prompt, and returns the lines', async () => {
  const seen = [];
  const client = createGeminiClient({ apiKey: 'k'.repeat(30), fetchImpl: google(answer, seen) });
  const read = createDemo({ getAi: () => client, log: createCapturingLog() });
  assert.deepEqual(await read({ text: '4 large gloves please' }), answer);
  assert.deepEqual(seen[0].generationConfig.responseSchema, JSON.parse(JSON.stringify(DEMO_SCHEMA)));
  assert.equal(seen[0].generationConfig.temperature, 0);
});

test('demo: 503 without a key, after the daily limit, and when the AI fails; the text is never logged', async () => {
  await assert.rejects(createDemo({ getAi: () => null, log: null })({ text: 'x' }), { status: 503, code: 'demo_ai_off' });
  let t = 0;
  const read = createDemo({ getAi: () => ({ reply: async () => answer }), log: null, now: () => t, dailyMax: 1 });
  await read({ text: 'a' });
  await assert.rejects(read({ text: 'a' }), { status: 503 });
  t = 86_400_000;
  await read({ text: 'a' });
  const lines = [];
  const log = { warn: (m) => lines.push(m) };
  await assert.rejects(createDemo({ getAi: () => ({ reply: async () => { throw new AiError('ai_timeout', 'x'); } }), log })({ text: 'secret words' }), { status: 503 });
  assert.deepEqual(lines, ['Demo AI failed: ai_timeout']);
});

test('demo: rejects empty and long text before calling the AI', async () => {
  const read = createDemo({ getAi: () => assert.fail('called'), log: null });
  for (const text of [undefined, ' ', 5, 'x'.repeat(TEXT_MAX + 1)]) await assert.rejects(read({ text }), { status: 400 });
});

test('demo: bounds what the model returns', () => {
  const out = parseDemoOutput(JSON.stringify({ customer: 1, neededBy: 'x'.repeat(500), lines: [{ item: 'a\nb', quantity: -3 }, { item: '', quantity: 1 }, null, ...Array(40).fill({ item: 'c', quantity: 2 })] }));
  assert.equal(out.customer, '');
  assert.equal(out.neededBy.length, 80);
  assert.deepEqual(out.lines[0], { item: 'a b', quantity: 0 });
  assert.ok(out.lines.length <= 20);
  assert.throws(() => parseDemoOutput('no'), { code: 'ai_bad_output' });
  assert.throws(() => parseDemoOutput('{}'), { code: 'ai_bad_output' });
});
