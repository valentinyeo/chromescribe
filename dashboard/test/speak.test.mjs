import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.ts';

const sentences = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} carries enough words to fill the spoken summary nicely.`);

function makeEnv() {
  const stored = new Map([['a.md', `${sentences.join(' ')}\n\n## Full Transcript\n\nNever spoken.`]]);
  return {
    stored,
    DEEPGRAM_API_KEY: 'test',
    DB: { prepare: () => ({ bind() { return this; }, async first() { return { srt_path: 'a.md' }; } }) },
    TRANSCRIPTS: {
      async get(key) {
        if (!stored.has(key)) return null;
        const value = stored.get(key);
        return { text: async () => value, arrayBuffer: async () => value.buffer };
      },
      async put(key, value) { stored.set(key, value); },
    },
  };
}

async function speak(env, provider) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = provider;
  try {
    return await worker.fetch(new Request('https://test.example/api/speak/1'), env);
  } finally { globalThis.fetch = realFetch; }
}

test('a long summary is voiced in parallel within the provider limit and joined in reading order', async () => {
  let active = 0;
  let peak = 0;
  let calls = 0;
  const response = await speak(makeEnv(), async (_, init) => {
    const { text } = JSON.parse(init.body);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, calls++ % 2 ? 1 : 15));
    active -= 1;
    return new Response(`${text} `);
  });
  assert.equal(response.status, 200);
  assert.equal((await response.text()).trim(), sentences.join(' '));
  assert.ok(peak > 1, 'chunks must not wait for each other');
  assert.ok(peak <= 15, `Deepgram allows 15 requests at once, saw ${peak}`);
});

test('one failed piece fails the whole reading and nothing broken is cached', async () => {
  const env = makeEnv();
  let calls = 0;
  const response = await speak(env, async () => ++calls === 3 ? new Response('busy', { status: 429 }) : new Response('audio'));
  assert.equal(response.status, 502);
  assert.deepEqual([...env.stored.keys()], ['a.md']);
});
