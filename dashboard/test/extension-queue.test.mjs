import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(new URL('../../extension/background.js', import.meta.url), 'utf8');
const VIDEO = 'https://www.youtube.com/watch?v=abcdefghijk';
const QUEUE_PAGE = 'https://chromescribe.yeoux.net/queue.html';
const reply = (status, body) => ({ status, ok: status < 300, json: async () => body });

function load({ queue, transcripts = [] }) {
  const opened = [];
  const posts = [];
  const badges = [];
  const titles = [];
  const on = {};
  const listener = name => ({ addListener: fn => { on[name] = fn; } });
  vm.runInNewContext(src, {
    importScripts() {}, console: { warn() {} }, URL,
    chrome: {
      action: { onClicked: listener('click'), setBadgeText: o => badges.push(o.text), setTitle: o => titles.push(o.title) },
      runtime: { onInstalled: listener('installed'), onMessage: listener('message') },
      contextMenus: { create() {}, onClicked: listener('menu') },
      storage: { local: { get: async fallback => fallback, set: async () => {} } },
      tabs: { create: o => opened.push(o.url) },
    },
    fetch: async (url, options = {}) => {
      if (options.method !== 'POST') return reply(200, { data: url.endsWith('/api/transcripts') ? transcripts : [] });
      posts.push({ url, options });
      if (queue instanceof Error) throw queue;
      return queue;
    },
  });
  return {
    opened, posts, badges, titles,
    click: url => on.click({ id: 1, url, title: 'Page' }),
    menu: (info, tab) => on.menu(info, tab),
    button: url => new Promise(resolve => on.message({ action: 'process', tab: { url } }, {}, resolve)),
  };
}

const queued = reply(200, { success: true, data: { queued: true, id: 7, platform: 'youtube' } });

test('toolbar click queues the page with the browser login and shows the queue', async () => {
  const ext = load({ queue: queued });
  await ext.click(VIDEO);
  assert.equal(ext.posts.length, 1);
  const { url, options } = ext.posts[0];
  assert.equal(url, 'https://chromescribe.yeoux.net/api/queue');
  assert.deepEqual(JSON.parse(options.body), { url: VIDEO });
  assert.equal(options.credentials, 'include');
  assert.deepEqual(Object.keys(options.headers), ['Content-Type']);
  assert.deepEqual(ext.opened, [QUEUE_PAGE]);
  assert.deepEqual(ext.badges, ['']);
});

test('context menu queues the clicked link, not the page around it', async () => {
  const ext = load({ queue: queued });
  await ext.menu({ linkUrl: 'https://example.com/post', pageUrl: VIDEO }, { id: 1, url: VIDEO });
  assert.deepEqual(JSON.parse(ext.posts[0].options.body), { url: 'https://example.com/post' });
});

test('a YouTube button queues without leaving the page', async () => {
  const ext = load({ queue: queued });
  const response = await ext.button(VIDEO);
  assert.equal(response.success, true);
  assert.equal(response.alreadyExists, false);
  assert.deepEqual(ext.opened, []);
});

test('a video already in the library opens and is not queued again', async () => {
  const ext = load({ queue: queued, transcripts: [{ id: 42, video_id: 'abcdefghijk', title: 'Known' }] });
  await ext.click(VIDEO);
  assert.equal(ext.posts.length, 0);
  assert.deepEqual(ext.opened, ['https://chromescribe.yeoux.net/transcript.html?id=42']);
});

test('an article already transcribed opens its transcript', async () => {
  const ext = load({ queue: reply(200, { success: true, data: { queued: false, transcript_id: 9, platform: 'article' } }) });
  await ext.click('https://example.com/post');
  assert.deepEqual(ext.opened, ['https://chromescribe.yeoux.net/transcript.html?id=9']);
});

for (const response of [{ type: 'opaqueredirect', status: 0, ok: false }, { status: 401, ok: false }, { status: 403, ok: false }]) {
  test(`signed out (${response.type || response.status}) opens ChromeScribe to sign in and reports failure`, async () => {
    const ext = load({ queue: response });
    const result = await ext.button(VIDEO);
    assert.equal(result.success, false);
    assert.match(result.error, /Sign in/);
    assert.deepEqual(ext.opened, [QUEUE_PAGE]);
  });
}

for (const [name, queue, message] of [
  ['refused link', reply(400, { success: false, error: 'Unsupported URL' }), /Unsupported URL/],
  ['network failure', new Error('Failed to fetch'), /Failed to fetch/],
]) {
  test(`${name} shows the reason on the toolbar icon`, async () => {
    const ext = load({ queue });
    await ext.click('https://www.youtube.com/');
    assert.deepEqual(ext.badges, ['!']);
    assert.match(ext.titles[0], message);
    assert.deepEqual(ext.opened, []);
  });
}
