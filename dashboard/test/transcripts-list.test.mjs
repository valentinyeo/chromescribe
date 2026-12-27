import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import worker from '../src/index.ts';

function makeEnv(count = 7) {
  const raw = new DatabaseSync(':memory:');
  raw.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const files = new Map();
  const insert = raw.prepare('INSERT INTO transcripts(id, video_id, title, channel, duration, srt_path, word_count, category, tags, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (let id = 1; id <= count; id++) {
    const day = String(id % 28 + 1).padStart(2, '0');
    const month = String(Math.floor(id / 28) % 12 + 1).padStart(2, '0');
    insert.run(id, 'vid' + String(id).padStart(8, '0'), id === 1 ? 'Needle in the haystack' : 'Fixture video ' + id,
      id % 2 ? 'Odd Channel' : 'Even Channel', 60 * id, `fixtures/${id}.srt`, 100 + id,
      id % 2 ? 'Health' : 'AI', JSON.stringify(['tag' + id]), `2025-${month}-${day} 10:00:00`);
    files.set(`fixtures/${id}.srt`, `1\n00:00:00,000 --> 00:00:01,000\nFixture words ${id}\n`);
  }
  const DB = {
    raw,
    prepare(sql) {
      let params = [];
      return {
        bind(...args) { params = args; return this; },
        async first() { return raw.prepare(sql).get(...params) || null; },
        async all() { return { results: raw.prepare(sql).all(...params).map(row => ({ ...row })) }; },
        async run() { return { meta: { changes: raw.prepare(sql).run(...params).changes } }; },
      };
    },
  };
  const TRANSCRIPTS = {
    files,
    async get(key) { return files.has(key) ? { body: files.get(key), text: async () => files.get(key) } : null; },
    async delete(key) { files.delete(key); },
  };
  return { DB, TRANSCRIPTS };
}

function call(env, path, init = {}) {
  return worker.fetch(new Request('https://test.example/api/' + path, init), env);
}

async function list(env, query = '') {
  const response = await call(env, 'transcripts' + query);
  assert.equal(response.status, 200);
  return response.json();
}

const ids = body => body.data.map(row => row.id);

test('limit and offset page the list newest first and report the total', async () => {
  const env = makeEnv();
  const newest = ids(await list(env)).slice(0, 7);
  const first = await list(env, '?limit=3');
  assert.equal(first.success, true);
  assert.deepEqual(ids(first), newest.slice(0, 3));
  assert.equal(first.total, 7);
  assert.deepEqual(ids(await list(env, '?limit=3&offset=3')), newest.slice(3, 6));
  assert.deepEqual(ids(await list(env, '?limit=3&offset=6')), newest.slice(6));
  assert.deepEqual(ids(await list(env, '?limit=3&offset=50')), []);
  assert.deepEqual(ids(await list(env, '?offset=5')), newest.slice(5));
});

test('paged rows carry what the cards show and leave out storage paths', async () => {
  const env = makeEnv();
  const [row] = (await list(env, '?limit=1')).data;
  for (const key of ['id', 'video_id', 'title', 'channel', 'duration_formatted', 'word_count', 'created_at_formatted', 'category', 'tags']) {
    assert.ok(key in row, key);
  }
  assert.equal('srt_path' in row, false);
});

test('limit is clamped between 1 and 500 and bad numbers fall back to defaults', async () => {
  const env = makeEnv(520);
  assert.equal((await list(env, '?limit=0')).data.length, 1);
  assert.equal((await list(env, '?limit=-4')).data.length, 1);
  assert.equal((await list(env, '?limit=100000')).data.length, 500);
  assert.equal((await list(env, '?limit=abc')).data.length, 500);
  assert.deepEqual(ids(await list(env, '?limit=2&offset=-9')), ids(await list(env, '?limit=2')));
});

test('paging has no gaps or repeats when rows share a timestamp', async () => {
  const env = makeEnv(30);
  env.DB.raw.exec("UPDATE transcripts SET created_at = '2025-05-05 05:05:05'");
  const seen = [];
  for (let offset = 0; offset < 30; offset += 7) seen.push(...ids(await list(env, `?limit=7&offset=${offset}`)));
  assert.equal(new Set(seen).size, 30);
});

test('the unpaged call returns every row in the same shape as before', async () => {
  const env = makeEnv(520);
  const all = await list(env);
  assert.equal(all.success, true);
  assert.equal(all.data.length, 520);
  assert.equal('total' in all, false);
  assert.equal(all.data[0].srt_path.endsWith('.srt'), true);
  assert.ok(all.data[0].duration_formatted && all.data[0].created_at_formatted);
  const byVideo = await list(env, '?video_id=vid00000003');
  assert.deepEqual(ids(byVideo), [3]);
});

test('the list answers 304 when the browser already holds the same page and changes when a row changes', async () => {
  const env = makeEnv();
  const first = await call(env, 'transcripts?limit=3');
  const etag = first.headers.get('ETag');
  assert.match(etag, /^"[0-9a-f]{64}"$/);
  assert.match(first.headers.get('Cache-Control'), /private/);
  const again = await call(env, 'transcripts?limit=3', { headers: { 'If-None-Match': 'W/' + etag } });
  assert.equal(again.status, 304);
  assert.equal(await again.text(), '');
  env.DB.raw.exec("UPDATE transcripts SET title = 'Renamed' WHERE id = 7");
  const changed = await call(env, 'transcripts?limit=3', { headers: { 'If-None-Match': etag } });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.get('ETag'), etag);
});

test('search finds a row that is outside the first page', async () => {
  const env = makeEnv(100);
  const firstPage = await list(env, '?limit=10');
  assert.equal(ids(firstPage).includes(1), false);
  const response = await call(env, 'search?q=Needle');
  assert.equal(response.status, 200);
  assert.deepEqual(ids(await response.json()), [1]);
  assert.equal((await call(env, 'search')).status, 400);
});

test('categories list counts that match filtering the full list by category', async () => {
  const env = makeEnv(40);
  const { data: categories } = await (await call(env, 'categories')).json();
  assert.deepEqual(categories.map(c => c.category).sort(), ['AI', 'Health']);
  const everything = (await list(env)).data;
  for (const { category, count } of categories) {
    assert.equal(everything.filter(row => row.category === category).length, count);
    assert.equal(count, 20);
  }
});

test('opening a transcript returns its metadata and its content', async () => {
  const env = makeEnv();
  const meta = await (await call(env, 'transcripts/4')).json();
  assert.equal(meta.data.title, 'Fixture video 4');
  const content = await call(env, 'transcript/4/content');
  assert.equal(content.status, 200);
  assert.match(await content.text(), /Fixture words 4/);
  assert.equal((await call(env, 'transcript/99/content')).status, 404);
  assert.equal((await call(env, 'transcripts/99')).status, 404);
});

test('delete removes the row and its content and the list shrinks', async () => {
  const env = makeEnv();
  const response = await call(env, 'transcripts/3', { method: 'DELETE' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.deleted, true);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM transcripts WHERE id = 3').get().n, 0);
  assert.equal(env.TRANSCRIPTS.files.has('fixtures/3.srt'), false);
  assert.equal(env.TRANSCRIPTS.files.has('fixtures/4.srt'), true);
  const after = await list(env, '?limit=50');
  assert.equal(after.total, 6);
  assert.equal(ids(after).includes(3), false);
  assert.equal((await call(env, 'transcripts/3', { method: 'DELETE' })).status, 404);
});

test('the around call answers with only the two neighbours and the position', async () => {
  const env = makeEnv(10);
  const order = ids(await list(env, '?limit=20'));
  const middle = (await (await call(env, 'transcripts?around=5')).json()).data;
  const at = order.indexOf(5);
  assert.deepEqual(Object.keys(middle).sort(), ['index', 'next', 'prev', 'total']);
  assert.equal(middle.prev, order[at - 1]);
  assert.equal(middle.next, order[at + 1]);
  assert.equal(middle.index, at);
  assert.equal(middle.total, 10);
  const newest = (await (await call(env, 'transcripts?around=' + order[0])).json()).data;
  assert.equal(newest.prev, null);
  assert.equal(newest.next, order[1]);
  assert.equal(newest.index, 0);
  const oldest = (await (await call(env, 'transcripts?around=' + order.at(-1))).json()).data;
  assert.equal(oldest.next, null);
  assert.equal(oldest.prev, order.at(-2));
  assert.equal(oldest.index, 9);
  assert.equal((await call(env, 'transcripts?around=99')).status, 404);
});

test('the around call keeps its neighbour order when rows share a timestamp', async () => {
  const env = makeEnv(6);
  env.DB.raw.exec("UPDATE transcripts SET created_at = '2025-05-05 05:05:05'");
  const order = ids(await list(env, '?limit=10'));
  for (let at = 0; at < order.length; at++) {
    const nav = (await (await call(env, 'transcripts?around=' + order[at])).json()).data;
    assert.equal(nav.prev, order[at - 1] ?? null);
    assert.equal(nav.next, order[at + 1] ?? null);
    assert.equal(nav.index, at);
  }
});

test('TikToks and Shorts are flagged and counted, ordinary short videos are not', async () => {
  const env = makeEnv(4);
  env.DB.raw.exec("UPDATE transcripts SET video_id = 'tiktok:123' WHERE id = 2; UPDATE transcripts SET is_short = 1 WHERE id = 3");
  const body = await list(env, '?limit=10');
  assert.deepEqual(body.data.filter(row => row.is_short).map(row => row.id).sort(), [2, 3]);
  assert.equal(body.total, 4);
  assert.equal(body.shorts, 2);
});

test('an upload from a /shorts/ link is saved as a Short and a watch link is not', async () => {
  const env = makeEnv(1);
  env.TRANSCRIPTS.put = async (key, value) => { env.TRANSCRIPTS.files.set(key, value); };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 404 });
  try {
    for (const url of ['https://www.youtube.com/shorts/abcdefghijk', 'https://www.youtube.com/watch?v=lmnopqrstuv']) {
      const response = await call(env, 'transcribe', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, title: 'Clip', markdown_content: '# Clip\n\nwords' }),
      });
      assert.equal(response.status, 201);
    }
  } finally { globalThis.fetch = realFetch; }
  const flag = id => env.DB.raw.prepare('SELECT is_short FROM transcripts WHERE video_id = ?').get(id).is_short;
  assert.equal(flag('abcdefghijk'), 1);
  assert.equal(flag('lmnopqrstuv'), 0);
});

test('a database from before the Shorts column gains it once and keeps its rows', async () => {
  const env = makeEnv(3);
  env.DB.raw.exec("ALTER TABLE transcripts DROP COLUMN is_short; UPDATE transcripts SET video_id = 'PcFQbfpZGo4' WHERE id = 2");
  const [first, second] = await Promise.all([list(env, '?limit=10'), list(env, '?limit=10')]);
  assert.equal(first.total, 3);
  assert.deepEqual(first.data.filter(row => row.is_short).map(row => row.id), [2]);
  assert.deepEqual(second, first);
});

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const pageCode = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
const tick = () => new Promise(resolve => setImmediate(resolve));

function clientSetup(count = 150) {
  const rows = Array.from({ length: count }, (_, index) => {
    const id = count - index;
    return {
      id, video_id: 'vid' + id, title: id === 1 ? 'Needle in the haystack' : 'Fixture video ' + id,
      channel: 'Channel ' + (id % 4), duration: 60, duration_formatted: '1:00', word_count: 10,
      created_at: new Date(Date.UTC(2025, 0, 1) + id * 3600000).toISOString(), created_at_formatted: 'Jan 1, 2025',
      category: id % 3 === 0 ? 'Health' : 'AI', tags: '[]',
    };
  });
  const calls = [];
  const observers = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const elements = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map(([, id]) => [id, {
    innerHTML: '', textContent: '', value: id === 'sortSelect' ? 'newest' : '',
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {}, setAttribute() {},
    insertAdjacentHTML(_, markup) { this.innerHTML += markup; },
  }]));
  const context = vm.createContext({
    URL, URLSearchParams, setTimeout() {},
    location: new URL('https://chromescribe.yeoux.net/'),
    document: {
      getElementById(id) { assert.ok(elements[id], `Missing element: ${id}`); return elements[id]; },
      querySelector: () => ({ closest: () => ({ remove() {} }) }),
      addEventListener() {},
    },
    csTheme: { icon: () => '', label: () => '' },
    addEventListener() {}, scrollTo() {}, requestAnimationFrame: callback => callback(),
    localStorage: { getItem: () => null }, sessionStorage: { getItem: () => null },
    history: { replaceState() {} },
    confirm: () => true,
    IntersectionObserver: class {
      constructor(callback) { this.callback = callback; observers.push(this); }
      observe() {}
      unobserve() {}
    },
    fetch: async (url, options) => {
      calls.push(url);
      if (options?.method === 'DELETE') return { ok: true, json: async () => ({}) };
      const parsed = new URL(url, 'https://chromescribe.yeoux.net');
      if (parsed.pathname === '/api/transcripts') {
        const limit = Number(parsed.searchParams.get('limit'));
        const offset = Number(parsed.searchParams.get('offset') || 0);
        if (offset > 0) await gate;
        return { json: async () => ({ data: rows.slice(offset, offset + limit), total: rows.length }) };
      }
      return { json: async () => ({ data: [] }) };
    },
  });
  context.window = context;
  vm.runInContext(pageCode, context);
  context.escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
  const cards = () => (elements.videoGrid.innerHTML.match(/class="card"/g) || []).length;
  const scrollToEnd = () => observers[0].callback([{ isIntersecting: true }]);
  return { context, elements, calls, release, cards, scrollToEnd, rows };
}

test('the dashboard shows the first 60 cards from a limit=60 call before the rest has loaded', async () => {
  const { context, elements, calls, cards, release } = clientSetup();
  const loading = context.loadTranscripts();
  await tick();
  assert.equal(calls[0], '/api/transcripts?limit=60');
  assert.equal(cards(), 60);
  assert.equal(elements.stats.textContent, '150 videos');
  release();
  await loading;
  assert.ok(calls.includes('/api/transcripts?limit=500&offset=60'));
  assert.equal(vm.runInContext('transcripts.length', context), 150);
});

test('cards render in batches as the user scrolls and the grid is not rebuilt when the rest arrives', async () => {
  const { context, elements, cards, release, scrollToEnd } = clientSetup();
  const loading = context.loadTranscripts();
  await tick();
  const firstView = elements.videoGrid.innerHTML;
  release();
  await loading;
  assert.equal(elements.videoGrid.innerHTML, firstView);
  scrollToEnd();
  assert.equal(cards(), 120);
  scrollToEnd();
  assert.equal(cards(), 150);
  scrollToEnd();
  assert.equal(cards(), 150);
});

test('search finds a video outside the first page, waiting for the rest to arrive', async () => {
  const { context, elements, cards, release } = clientSetup();
  const loading = context.loadTranscripts();
  await tick();
  context.handleSearch('Needle');
  assert.equal(cards(), 0);
  release();
  await loading;
  assert.equal(cards(), 1);
  assert.match(elements.videoGrid.innerHTML, /Needle in the haystack/);
  context.handleSearch('');
  assert.equal(cards(), 60);
});

test('category filter covers every loaded row, not only the first page', async () => {
  const { context, elements, cards, release, scrollToEnd } = clientSetup();
  const loading = context.loadTranscripts();
  release();
  await loading;
  context.setCategory('Health');
  assert.equal(cards(), 50);
  assert.equal(elements.stats.textContent, '50 of 150 videos');
  context.setCategory('AI');
  assert.equal(cards(), 60);
  scrollToEnd();
  assert.equal(cards(), 100);
  assert.equal(elements.stats.textContent, '100 of 150 videos');
});

test('deleting a card drops it from the list without reloading the list', async () => {
  const { context, elements, calls, release } = clientSetup();
  const loading = context.loadTranscripts();
  release();
  await loading;
  const listCalls = () => calls.filter(url => url.startsWith('/api/transcripts?')).length;
  const before = listCalls();
  await context.deleteTranscript(150, 'Fixture video 150');
  assert.ok(calls.includes('/api/transcripts/150'));
  assert.equal(listCalls(), before);
  assert.equal(vm.runInContext('transcripts.length', context), 149);
  assert.equal(vm.runInContext('transcripts.some(t => t.id === 150)', context), false);
  assert.equal(elements.stats.textContent, '149 videos');
});

test('Shorts and TikToks stay out of the Videos tab and have their own', async () => {
  const { context, elements, release, cards, rows } = clientSetup(70);
  for (const row of rows.slice(0, 5)) { row.is_short = true; row.category = 'Comedy'; }
  const loading = context.loadTranscripts();
  release();
  await loading;
  assert.equal(elements.stats.textContent, '65 videos');
  assert.equal(elements.tabVideosCount.textContent, '65');
  assert.equal(elements.tabShortsCount.textContent, '5');
  assert.doesNotMatch(elements.videoGrid.innerHTML, /Fixture video 70</);
  context.setTab('shorts');
  assert.equal(cards(), 5);
  assert.match(elements.videoGrid.innerHTML, /Fixture video 70</);
  context.setTab('videos');
  assert.equal(cards(), 60);
});

test('a search that only matches the other tab shows that tab, then returns when cleared', async () => {
  const { context, elements, release, cards, rows } = clientSetup(70);
  rows.at(-1).is_short = true;
  const loading = context.loadTranscripts();
  release();
  await loading;
  context.handleSearch('Needle');
  assert.equal(cards(), 1);
  assert.equal(elements.tabVideosCount.textContent, '0');
  assert.equal(elements.tabShortsCount.textContent, '1');
  context.handleSearch('');
  assert.equal(elements.stats.textContent, '69 videos');
});

const videoPage = readFileSync(new URL('../public/transcript.html', import.meta.url), 'utf8');
const navCode = 'let navPrev = null; let navNext = null; let navIndex = -1; let navTotal = 0;\n' + videoPage.slice(videoPage.indexOf('async function loadNav'), videoPage.indexOf('const COMMANDS'));

function navSetup(nav) {
  const calls = [];
  const buttons = { prev: { disabled: false }, next: { disabled: false } };
  const counter = { textContent: '' };
  const location = { search: '' };
  const context = vm.createContext({
    API: '/api',
    fetch: async url => {
      calls.push(url);
      return { ok: true, json: async () => ({ data: nav }) };
    },
    document: {
      querySelectorAll: selector => selector === '.nav-prev' ? [buttons.prev] : [buttons.next],
      getElementById: id => id === 'navCounter' ? counter : null,
    },
    window: { location },
  });
  vm.runInContext(navCode, context);
  return { context, calls, buttons, counter, location };
}

test('the transcript page asks only for the two neighbours, not the full list', async () => {
  const { context, calls, buttons, counter, location } = navSetup({ prev: 12, next: 10, index: 4, total: 3610 });
  await context.loadNav('11');
  assert.deepEqual(calls, ['/api/transcripts?around=11']);
  assert.equal(videoPage.includes("fetch(API + '/transcripts')"), false);
  assert.equal(buttons.prev.disabled, false);
  assert.equal(buttons.next.disabled, false);
  assert.equal(counter.textContent, '5 / 3610');
  context.goPrev();
  assert.equal(location.search, '?id=12');
  context.goNext();
  assert.equal(location.search, '?id=10');
});

test('the first video disables previous and the last disables next', async () => {
  const first = navSetup({ prev: null, next: 9, index: 0, total: 10 });
  await first.context.loadNav('10');
  assert.equal(first.buttons.prev.disabled, true);
  assert.equal(first.buttons.next.disabled, false);
  assert.equal(first.counter.textContent, '1 / 10');
  first.context.goPrev();
  assert.equal(first.location.search, '');
  const only = navSetup({ prev: null, next: null, index: 0, total: 1 });
  await only.context.loadNav('7');
  assert.equal(only.buttons.prev.disabled, true);
  assert.equal(only.buttons.next.disabled, true);
});
