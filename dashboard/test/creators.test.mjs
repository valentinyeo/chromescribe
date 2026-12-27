import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.ts';

const UC = 'UCaaaaaaaaaaaaaaaaaaaaaa';

function setup() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`CREATE TABLE transcripts (id INTEGER PRIMARY KEY, video_id TEXT, channel TEXT, srt_path TEXT);
    INSERT INTO transcripts VALUES
      (1, 'AAAAAAAAAAA', 'Known Tube', 'a'), (2, 'BBBBBBBBBBB', 'New Tube', 'b'),
      (3, 'tiktok:7701802698407939329', 'TikTok', 'c'), (4, 'article:1', 'example.com', 'd'), (5, 'x:1', 'Poster', 'e');
    CREATE TABLE channels (id TEXT PRIMARY KEY, platform TEXT, handle TEXT, name TEXT, paused INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO channels (id, platform, handle, name) VALUES ('${UC}', 'youtube', '@known', 'known tube')`);
  const DB = { prepare(sql) {
    let params = [];
    return {
      bind(...args) { params = args; return this; },
      async all() { return { results: raw.prepare(sql).all(...params) }; },
      async first() { return raw.prepare(sql).get(...params) || null; },
      async run() { return { meta: { changes: raw.prepare(sql).run(...params).changes } }; },
    };
  } };
  const files = { c: '# T\n\n**Source:** https://www.tiktok.com/@Dan.Jordn/video/7701802698407939329\n' };
  const TRANSCRIPTS = { get: async key => files[key] ? { text: async () => files[key] } : null };
  const call = async (path, method = 'GET') => {
    const response = await worker.fetch(new Request(`https://test.example/api/${path}`, { method }), { DB, TRANSCRIPTS });
    return { status: response.status, ...(await response.json()) };
  };
  const creator = async id => (await call(`creators?ids=${id}`)).data[0];
  return { raw, call, creator };
}

function stubFetch(t, routes) {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  globalThis.fetch = async url => {
    const hit = Object.entries(routes).find(([part]) => String(url).includes(part));
    if (!hit) throw new Error(`unexpected fetch ${url}`);
    return hit[1];
  };
}

test('every YouTube and TikTok video reports its creator; articles and X posts do not', async () => {
  const { call } = setup();
  const { data } = await call('creators?ids=1,2,3,4,5');
  assert.deepEqual(data.map(row => [row.transcript_id, row.subscribed, row.channel_id]), [[1, true, UC], [2, false, null], [3, false, null]]);
  assert.equal(data[2].name, '@dan.jordn', 'a TikTok saved under a generic name still shows its creator');
});

test('a paused creator offers Subscribe, and subscribing resumes it without a second row', async t => {
  const { raw, call, creator } = setup();
  raw.exec('UPDATE channels SET paused = 1');
  assert.equal((await creator(1)).subscribed, false);
  stubFetch(t, { '/oembed': Response.json({ author_url: 'https://www.youtube.com/@Known' }) });
  assert.equal((await call('transcripts/1/subscribe', 'POST')).status, 200);
  assert.equal((await creator(1)).subscribed, true);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM channels').get().n, 1);
});

test('subscribing from a new YouTube video stays subscribed after a reload, even if the creator was renamed', async t => {
  const { call, creator } = setup();
  const id = 'UCbbbbbbbbbbbbbbbbbbbbbb';
  stubFetch(t, {
    '/oembed': Response.json({ author_url: 'https://www.youtube.com/@newtube' }),
    '/@newtube': new Response(`"externalId":"${id}" <meta property="og:title" content="Renamed Tube">`),
  });
  const result = await call('transcripts/2/subscribe', 'POST');
  assert.equal(result.data.id, id);
  const after = await creator(2);
  assert.equal(after.subscribed, true);
  assert.equal(after.channel_id, id);
});

test('TikTok subscribe and unsubscribe round trip keeps the transcript', async () => {
  const { raw, call, creator } = setup();
  await call('transcripts/3/subscribe', 'POST');
  const { channel_id, subscribed } = await creator(3);
  assert.equal(subscribed, true);
  assert.equal(channel_id, 'tiktok:@dan.jordn');
  await call(`channels/${encodeURIComponent(channel_id)}`, 'DELETE');
  assert.equal((await creator(3)).subscribed, false);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM transcripts').get().n, 5);
});

test('refusals say why and add nothing', async t => {
  const { raw, call } = setup();
  stubFetch(t, { '/oembed': new Response('Not Found', { status: 404 }) });
  assert.equal((await call('transcripts/4/subscribe', 'POST')).status, 400);
  assert.equal((await call('transcripts/99/subscribe', 'POST')).status, 404);
  const deleted = await call('transcripts/2/subscribe', 'POST');
  assert.equal(deleted.status, 502);
  assert.match(deleted.error, /private or deleted/);
  for (const ids of ['', 'abc', '1,', Array(61).fill(1).join(',')]) assert.equal((await call(`creators?ids=${ids}`)).status, 400);
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM channels').get().n, 1);
});
