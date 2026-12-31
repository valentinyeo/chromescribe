import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, copyFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const STAMP = Date.now().toString(36);
const ROOT = join(new URL('.', import.meta.url).pathname, '..', '..', '..', '..');

const json = async (j, path, options = {}) => {
  const result = await j.api(path, options);
  if (result.status !== 200 && result.status !== 201) {
    throw new Error(`${options.method || 'GET'} ${path} returned HTTP ${result.status}: ${result.text.slice(0, 300)}`);
  }
  return result.json?.data;
};

const youtubeId = suffix => ('J' + STAMP + suffix).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 11).padEnd(11, '0');

const markdown = (title, extra = '') => `# ${title}

**Source:** https://example.com/${encodeURIComponent(title)}
**Date:** 2026-01-01
**Type:** Article

---

## TL;DR
${extra || `Seed lead line for ${title}.`}

## Summary
**Bottom line:** A short article used by the verification journey.

---

## Full Article

${'The journey drives a real user path and checks the written result. '.repeat(20)}
`;

const rawMarkdown = title => `# ${title}

**Source:** https://example.com/${encodeURIComponent(title)}
**Date:** 2026-01-01
**Type:** Article

---

## Full Article

${'The journey stores this body without a summary so the repair job can fill it in. '.repeat(20)}
`;

async function createArticle(j, title) {
  return json(j, '/api/transcribe', {
    method: 'POST',
    body: { url: `https://example.com/${encodeURIComponent(title)}-${STAMP}`, markdown_content: markdown(title) },
  });
}

async function removeTranscript(j, id) {
  if (!id) return;
  await j.api(`/api/transcripts/${id}`, { method: 'DELETE' });
}

function stub(j, name) {
  const dir = join(j.proofDir, 'stub', name);
  mkdirSync(join(dir, 'bin'), { recursive: true });
  return dir;
}

function writeStub(dir, name, body) {
  const path = join(dir, 'bin', name);
  writeFileSync(path, body);
  chmodSync(path, 0o755);
  return path;
}

function curlStub(dir, log, cases) {
  return writeStub(dir, 'curl', `#!/bin/bash
args="$*"
out=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2;;
    -H|-F|-b|-c|-X|-d|-w|--max-time|--proto|--data-urlencode|--form-string|--retry|--connect-timeout) shift 2;;
    *) shift;;
  esac
done
printf '%s\\n' "$args" >> ${JSON.stringify(log)}
body=$(case "$args" in
${cases}
  *) printf '%s' '{"success":true,"data":{}}';;
esac
)
if [ -n "$out" ]; then printf '%s' "$body" > "$out"; printf '200'; else printf '%s' "$body"; fi
`);
}

const REAL_CURL = (() => {
  try {
    return execFileSync('sh', ['-c', 'command -v curl'], { encoding: 'utf8' }).trim() || '/usr/bin/curl';
  } catch {
    return '/usr/bin/curl';
  }
})();

const YT_DLP_STUB = `#!/bin/bash
file=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) file="$2"; shift 2;;
    --print-to-file) printf 'Journey pipeline video\\n' > "$3"; shift 3;;
    *) shift;;
  esac
done
ffmpeg -hide_banner -loglevel error -f lavfi -i sine=frequency=440:duration=10 -c:a aac -b:a 64k -f mp4 -y "\${file//%(ext)s/m4a}"
`;

function jinaBody(title, extra = '') {
  return `Title: ${title}\n\nMarkdown Content:\n# ${title}\n\n**Author:** Journey\n\n${extra}${'The pipeline drives the real scripts against the local app and checks the written result. '.repeat(6)}\n`;
}

function outsideCurl(dir, log, jinaFile) {
  return writeStub(dir, 'curl', `#!/bin/bash
argv=("$@")
target=""
for arg in "$@"; do
  case "$arg" in
    http://*|https://*) target="$arg";;
  esac
done
printf '%s\\n' "$target" >> ${JSON.stringify(log)}
out=""
code=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2;;
    -w) code="$2"; shift 2;;
    -H|-F|-b|-c|-X|-d|-u|-A|-e|--max-time|--proto|--data-urlencode|--form-string|--retry|--connect-timeout) shift 2;;
    *) shift;;
  esac
done
reply() {
  if [ -n "$out" ]; then cp "$1" "$out"; else cat "$1"; fi
  if [ -n "$code" ]; then printf '200'; fi
}
case "$target" in
  *r.jina.ai*) reply ${JSON.stringify(jinaFile)}; exit 0;;
  *api.fxtwitter.com*) printf '%s' '{"tweet":{"text":"Journey post"}}'; exit 0;;
  *youtube.com/oembed*) printf '%s' '{"title":"Journey pipeline video"}'; exit 0;;
  *api.telegram.org*) printf '%s' '{"ok":true}'; exit 0;;
esac
exec ${JSON.stringify(REAL_CURL)} "\${argv[@]}"
`);
}

function pipelineTools(j, name, scripts) {
  const dir = stub(j, name);
  const bin = join(dir, 'bin');
  mkdirSync(join(dir, 'lib'), { recursive: true });
  mkdirSync(join(dir, 'home'), { recursive: true });
  for (const file of ['cf_access.sh', 'analyze.sh']) copyFileSync(join(ROOT, 'lib', file), join(dir, 'lib', file));
  copyFileSync(join(ROOT, 'fxtwitter_article.py'), join(dir, 'fxtwitter_article.py'));
  copyFileSync(join(ROOT, 'upload_article.py'), join(dir, 'upload_article.py'));
  copyFileSync(join(ROOT, 'cf_access.py'), join(dir, 'cf_access.py'));
  for (const script of scripts) copyFileSync(join(ROOT, script), join(dir, script));
  writeStub(dir, 'yt-dlp', YT_DLP_STUB);
  const log = join(dir, 'curl.log');
  const jinaFile = join(dir, 'jina.body');
  writeFileSync(log, '');
  outsideCurl(dir, log, jinaFile);
  return {
    dir,
    log,
    jina: (title, extra = '') => writeFileSync(jinaFile, jinaBody(title, extra)),
    env: {
      PATH: bin + ':' + process.env.PATH,
      HOME: join(dir, 'home'),
      CHROMESCRIBE_API: j.base,
      CF_ACCESS_CLIENT_ID: 'verify-id',
      CF_ACCESS_CLIENT_SECRET: 'verify-secret',
      CHROMESCRIBE_ENV_FILE: join(dir, 'missing.env'),
      CHROMESCRIBE_NO_OPEN: '1',
    },
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) : []),
  };
}

const devLogMark = j => (existsSync(join(j.stateDir, 'dev.log')) ? readFileSync(join(j.stateDir, 'dev.log'), 'utf8').length : 0);

const devLogSince = (j, mark) => {
  const path = join(j.stateDir, 'dev.log');
  return existsSync(path) ? readFileSync(path, 'utf8').slice(mark) : '';
};

function outsideOnly(j, urls) {
  return urls.every(url => url.startsWith(j.base) || /r\.jina\.ai|api\.fxtwitter\.com|youtube\.com\/oembed/.test(url));
}

function cliEnv(j, extra = {}) {
  return {
    CHROMESCRIBE_API: j.base,
    CF_ACCESS_CLIENT_ID: 'verify-id',
    CF_ACCESS_CLIENT_SECRET: 'verify-secret',
    CHROMESCRIBE_YEO_KEY: '',
    ...extra,
  };
}

const cli = (j, args, extra) => j.run('bash', [join(ROOT, 'cli', 'chromescribe'), ...args], { env: cliEnv(j, extra) });

async function retryUntil(playwrightLocator, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await playwrightLocator.count()) return true;
    await new Promise(done => setTimeout(done, 250));
  }
  return false;
}

async function homeTabs(j) {
  const digits = STAMP.replace(/\D/g, '').padEnd(17, '7').slice(0, 17);
  const clips = [
    { title: `Journey TikTok clip ${STAMP}`, url: `https://www.tiktok.com/@journey/video/${digits}` },
    { title: `Journey Shorts clip ${STAMP}`, url: `https://www.youtube.com/shorts/${youtubeId('SHRT')}` },
  ];
  const created = [];
  try {
    for (const clip of clips) {
      const row = await json(j, '/api/transcribe', { method: 'POST', body: { url: clip.url, title: clip.title, markdown_content: markdown(clip.title) } });
      if (row?.id) created.push(row.id);
    }
    const counts = (await j.api('/api/transcripts?limit=1')).json;
    j.check('the API counts the scratch clips as shorts', created.length === 2 && counts.shorts >= 2, `${counts.shorts} of ${counts.total}`);
    const page = await j.open('/');
    const settled = () => page.waitForFunction(value => document.querySelector('#tabShortsCount')?.textContent.replace(/\D/g, '') === String(value), counts.shorts, { timeout: 20000 });
    const shown = async () => {
      const text = await page.textContent('#videoGrid');
      return clips.filter(clip => text.includes(clip.title)).length;
    };
    await page.waitForSelector('#videoGrid .card');
    await settled();
    j.check('the Videos tab leaves out the TikTok and the Short', (await shown()) === 0);
    await page.click('#tabShorts');
    j.check('the Shorts & TikToks tab shows both', (await shown()) === 2 && page.url().includes('tab=shorts'), page.url());
    await j.shot('home-shorts-tab');
    await page.goto(j.url('/?tab=shorts'), { waitUntil: 'networkidle' });
    await settled();
    j.check('a direct link opens the Shorts & TikToks tab', (await shown()) === 2);
  } finally {
    for (const id of created) await removeTranscript(j, id);
  }
}

async function home(j) {
  await homeTabs(j);
  const title = `Journey scratch card ${STAMP}`;
  let created = null;
  let page = null;
  try {
    created = await createArticle(j, title);
    j.check('scratch transcript written through the API', created?.id > 0, `id ${created?.id}`);
    page = await j.open('/');
    await page.waitForSelector('#videoGrid .card');
    await page.waitForFunction(() => {
      const stats = document.querySelector('#stats');
      return stats && /\d/.test(stats.textContent);
    });
    const total = (await j.api('/api/transcripts?limit=1')).json.total;
    const stats = (await page.textContent('#stats')).trim();
    j.check('home reports the library size', Number(stats.replace(/[^0-9]/g, '')) === total, `${stats} vs API total ${total}`);
    const categories = (await json(j, '/api/categories')).length;
    const chips = await page.locator('#categoryChips .category-chip').count();
    j.check('category chips come from the API', chips === categories + 5, `${chips} chips for ${categories} categories`);
    const scratch = page.locator('#videoGrid .card').filter({ hasText: title }).first();
    j.check('new transcript appears first on home', await scratch.count() === 1);
    const scratchRow = (await j.api(`/api/transcripts/${created.id}`)).json?.data;
    const readTime = (await scratch.locator('.card-readtime').textContent()).trim();
    j.check('the card shows the transcript read time', readTime === `${Math.max(1, Math.round((scratchRow?.word_count || 0) / 200))} min read`, readTime);
    await j.shot('home-phone');

    await page.locator('#mobileSearchBtn').click();
    await page.fill('#searchInput', title);
    const onlyScratch = await retryUntil(page.locator('#videoGrid .card').filter({ hasText: title }));
    const searchCount = await page.locator('#videoGrid .card').count();
    j.check('search narrows the grid to the match', onlyScratch && searchCount === 1, `${searchCount} card(s) for the query`);
    await page.fill('#searchInput', '');
    await page.locator('#mobileSearchBtn').click();

    const pill = page.locator('#videoGrid .card .category-pill').first();
    const category = (await pill.textContent()).trim();
    if (category) {
      await page.locator('#categoryChips .category-chip').filter({ hasText: category }).first().click();
      await page.waitForFunction(name => {
        const cards = [...document.querySelectorAll('#videoGrid .card')];
        return cards.length > 0 && cards.every(card => card.querySelector('.category-pill')?.textContent.trim() === name);
      }, category);
      const filtered = (await page.textContent('#stats')).trim();
      j.check('category chip filters the list', filtered.includes(' of '), filtered);
      await page.locator('#categoryChips .category-chip').filter({ hasText: /^All/ }).first().click();
    } else {
      j.check('category chip filters the list', false, 'the first card had no category pill');
    }

    const channel = (await page.locator('#videoGrid .card .card-channel-link').first().textContent()).trim();
    await page.goto(j.url('/?channel=' + encodeURIComponent(channel)), { waitUntil: 'networkidle' });
    await page.waitForFunction(() => /\d/.test(document.querySelector('#stats')?.textContent || ''));
    const channelStats = (await page.textContent('#stats')).trim();
    j.check('channel link filters home', channelStats.includes(' of '), `${channel}: ${channelStats}`);

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(j.url('/'), { waitUntil: 'networkidle' });
    await page.waitForFunction(value => [...document.querySelectorAll('#videoGrid .card')].some(card => card.textContent.includes(value) && card.querySelector('.card-summary')?.textContent.trim()), title);
    const desktopPreview = (await page.locator('#videoGrid .card').filter({ hasText: title }).first().locator('.card-summary').textContent()).trim();
    j.check('the desktop card previews the TL;DR', desktopPreview.includes('Seed lead line'), desktopPreview.slice(0, 80));
    const expand = page.locator('#categoryExpand');
    const beforeExpand = (await expand.textContent()).trim();
    await expand.click();
    const expanded = await page.locator('#categoryFilters').evaluate(node => node.classList.contains('expanded'));
    const storedExpand = await page.evaluate(() => localStorage.getItem('cs-categories-expanded'));
    j.check('the category bar expands and remembers the choice', beforeExpand === 'More' && expanded && storedExpand === '1', `${beforeExpand} -> ${(await expand.textContent()).trim()}, stored ${storedExpand}`);
    const card = page.locator('#videoGrid .card').filter({ hasText: title }).first();
    await card.locator('details summary').click();
    page.once('dialog', dialog => dialog.accept());
    await card.locator('button.js-delete').click();
    await page.waitForFunction(value => document.querySelector('#toastMessage')?.textContent === value, 'Deleted');
    await page.waitForFunction(value => ![...document.querySelectorAll('#videoGrid .card')].some(card => card.textContent.includes(value)), title);
    j.check('delete removes the card from the grid', true, 'card gone after the confirm dialog');
    j.check('delete is a real API call', j.apiCalls.some(call => call.startsWith(`200 DELETE /api/transcripts/${created.id}`)), `API calls: ${j.apiCalls.join(', ')}`);
    const gone = await j.api(`/api/transcripts/${created.id}`);
    j.check('deleted transcript is gone from D1', gone.status === 404, `HTTP ${gone.status}`);
    created = null;
  } finally {
    if (page) await j.shot('home-after-delete').catch(() => {});
    if (created?.id) await removeTranscript(j, created.id);
  }
}

async function layout(j) {
  const newest = (await j.api('/api/transcripts?limit=1')).json.data[0];
  const page = await j.open('/');
  await page.waitForSelector('#videoGrid .card');
  const visible = async selector => page.locator(selector).first().isVisible();
  j.check('phone header uses search and menu buttons with floating Add', await visible('#mobileSearchBtn') && await visible('#mobileMenuBtn') && await visible('.fab') && !(await visible('#headerMenu')) && !(await visible('#categoryExpand')));
  const phoneCard = page.locator('#videoGrid .card').first();
  const phoneSummary = await phoneCard.locator('.card-summary').first().evaluate(node => getComputedStyle(node).display);
  const phoneActions = await phoneCard.locator('.card-actions').first().evaluate(node => getComputedStyle(node).display);
  j.check('phone card is a compact row with category and read time', phoneSummary === 'none' && phoneActions === 'none' && await phoneCard.locator('.card-readtime').first().isVisible(), `${phoneSummary} ${phoneActions}`);
  await j.shot('layout-phone-home');
  await page.locator('#mobileSearchBtn').click();
  j.check('phone search button opens the search pill', await page.evaluate(() => document.body.classList.contains('search-open')) && await page.locator('.search-pill').isVisible());
  await page.locator('#mobileSearchBtn').click();
  j.check('phone search button closes the search pill', !(await page.evaluate(() => document.body.classList.contains('search-open'))));
  await page.locator('.fab').click();
  await page.waitForSelector('#addModal:not(.hidden)');
  j.check('phone floating Add opens the Add form', await page.locator('#addForm').isVisible());
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#addModal')?.classList.contains('hidden'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(j.url('/'), { waitUntil: 'networkidle' });
  await page.waitForSelector('#videoGrid .card');
  await page.waitForFunction(() => document.querySelectorAll('#categoryChips .category-chip').length > 5);
  j.check('desktop header shows search, Add and the overflow menu', await visible('.search-pill') && await visible('.add-btn') && await visible('#headerMenu') && !(await visible('#mobileSearchBtn')) && !(await visible('#mobileMenuBtn')) && !(await visible('.fab')));
  const chipDisplays = await page.locator('#categoryChips .category-chip').evaluateAll(nodes => nodes.slice(0, 6).map(node => getComputedStyle(node).display));
  j.check('desktop category bar shows five chips and hides the sixth until More', await visible('#categoryExpand') && chipDisplays.slice(0, 5).every(display => display !== 'none') && chipDisplays[5] === 'none', chipDisplays.join(', '));
  const desktopCard = page.locator('#videoGrid .card').first();
  const desktopSummary = await desktopCard.locator('.card-summary').first().evaluate(node => getComputedStyle(node).display);
  j.check('desktop card shows summary, read time and actions', desktopSummary !== 'none' && await desktopCard.locator('.card-readtime').first().isVisible() && await desktopCard.locator('.card-actions').first().isVisible(), desktopSummary);
  await j.shot('layout-desktop-home');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(j.url(`/transcript.html?id=${newest.id}`), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.querySelector('#title')?.textContent.trim());
  const phoneTabsVisible = await page.locator('#mobileTabs').isVisible();
  const phoneBottomVisible = await page.locator('#navBar').isVisible();
  const summaryVisible = await page.locator('#mobileSummary').isVisible();
  const contentVisible = await page.locator('#content').isVisible();
  const tabState = await page.locator('#transcriptSide').getAttribute('data-tab');
  j.check('phone video opens on the summary tab with the bottom bar', phoneTabsVisible && phoneBottomVisible && summaryVisible && !contentVisible && tabState === 'summary', JSON.stringify({ phoneTabsVisible, phoneBottomVisible, summaryVisible, contentVisible, tabState }));
  const bottomText = (await page.locator('#navBar').textContent()).replace(/\s+/g, ' ');
  j.check('phone bottom bar carries Prev, Chat on Claude and Next', bottomText.includes('Prev') && bottomText.includes('Chat on Claude') && bottomText.includes('Next') && await page.locator('#navBar .nav-prev').isVisible() && await page.locator('#navBar .nav-chat').isVisible() && await page.locator('#navBar .nav-next').isVisible(), bottomText);
  await page.locator('.mobile-tab[data-tab="transcript"]').click();
  await page.waitForFunction(() => document.querySelector('#transcriptSide')?.dataset.tab === 'transcript');
  j.check('phone Transcript tab reveals the full transcript and hides the summary', await page.locator('#content').isVisible() && !(await page.locator('#mobileSummary').isVisible()));
  await page.locator('#menuToggle').click();
  const menuText = (await page.locator('#morePanel').textContent()).toLowerCase();
  j.check('phone video menu exposes the More panel', await page.locator('#pageHeader').evaluate(node => node.classList.contains('menu-open')) && menuText.includes('read aloud') && menuText.includes('download md'), menuText.replace(/\s+/g, ' ').slice(0, 120));
  await j.shot('layout-phone-video');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(j.url(`/transcript.html?id=${newest.id}`), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.querySelector('#title')?.textContent.trim());
  j.check('desktop video hides the bottom bar and menu toggle', await page.locator('#mobileTabs').isVisible() && !(await page.locator('#navBar').isVisible()) && !(await page.locator('#menuToggle').isVisible()));
  j.check('desktop video top bar carries previous, next, Chat on Claude, Copy and More', await page.locator('#pageHeader .nav-prev').isVisible() && await page.locator('#pageHeader .nav-next').isVisible() && await page.locator('#pageHeader .btn-chat').isVisible() && await page.locator('#pageHeader button').filter({ hasText: /^Copy$/ }).first().isVisible() && await page.locator('#moreToggle').isVisible());
  j.check('desktop video starts on the summary with the body one tab away', !(await page.locator('#content').isVisible()) && await page.locator('#mobileSummary').isVisible());
  await page.locator('.mobile-tab[data-tab="transcript"]').click();
  await page.waitForFunction(() => document.querySelector('#transcriptSide')?.dataset.tab === 'transcript');
  j.check('desktop Transcript tab shows the full transcript', await page.locator('#content').isVisible() && !(await page.locator('#mobileSummary').isVisible()));
  await j.shot('layout-desktop-video');
}

async function video(j) {
  const first = (await json(j, '/api/transcripts?limit=1'))[0];
  const content = await j.api(`/api/transcript/${first.id}/content`);
  j.check('transcript body reads from local R2', content.status === 200 && content.text.length > 1000, `HTTP ${content.status}, ${content.text.length} bytes`);
  const tldr = content.text.split('## TL;DR')[1].split('---')[0].trim();
  const page = await j.open(`/transcript.html?id=${first.id}`);
  await page.waitForFunction(() => document.querySelector('#title')?.textContent.trim());
  j.check('title matches the API row', (await page.textContent('#title')).trim() === first.title, first.title);
  const summary = (await page.textContent('#mobileSummary')).trim();
  j.check('Summary tab renders the TL;DR', summary.includes(tldr.slice(0, 40)), summary.slice(0, 80));
  await j.shot('video-phone-summary');

  await page.locator('.mobile-tab[data-tab="transcript"]').click();
  await page.waitForFunction(() => document.querySelector('#transcriptSide')?.dataset.tab === 'transcript');
  const body = await page.textContent('#content');
  j.check('Transcript tab shows the full text', body.includes('point 1') && body.length > 1000, `${body.length} chars`);
  await page.locator('#content details').first().evaluate(node => { node.open = true; });
  const seekLinks = page.locator('#content a.ts');
  const seekCount = await seekLinks.count();
  const seekAt = Number(await seekLinks.first().getAttribute('data-t'));
  j.check('the transcript turns timestamps into seek links', seekCount > 0 && Number.isInteger(seekAt) && seekAt >= 0, `${seekCount} link(s), first at ${seekAt}s`);
  await seekLinks.first().click();
  await page.waitForFunction(() => document.querySelector('#videoWrapper')?.classList.contains('playing'));
  j.check('choosing a timestamp starts the player at that offset', true, `player started at ${seekAt}s`);
  const counter = (await page.textContent('#navCounter')).trim();
  j.check('neighbour navigation shows a position', /^\d+ \/ \d+$/.test(counter), counter);
  j.check('older neighbour is reachable', !(await page.locator('.nav-next').first().isDisabled()));
  j.check('newer neighbour is disabled for the newest row', await page.locator('.nav-prev').first().isDisabled());
  j.check('video page API calls succeeded', j.apiCalls.some(call => call.startsWith(`200 GET /api/transcripts/${first.id}`)) && j.apiCalls.some(call => call.startsWith(`200 GET /api/transcript/${first.id}/content`)), j.apiCalls.join(', '));
  await j.shot('video-phone-transcript');

  await page.locator('#menuToggle').click();
  j.check('More menu opens', await page.locator('#pageHeader').evaluate(node => node.classList.contains('menu-open')));
  j.check('More panel links to the queue', await page.locator('#morePanel a[href="/queue.html"]').isVisible());
  const moreText = (await page.locator('#morePanel').textContent()).toLowerCase();
  j.check('More panel offers Read aloud, Download MD and Summarize', moreText.includes('read aloud') && moreText.includes('download md') && moreText.includes('summarize'), moreText.replace(/\s+/g, ' ').slice(0, 120));

  await page.locator('#morePanel button').filter({ hasText: 'Keyboard shortcuts' }).click();
  await page.waitForFunction(() => document.querySelector('#shortcuts')?.open);
  j.check('shortcuts dialog lists the key map', (await page.textContent('#shortcuts')).includes('Next video'));
  await page.locator('#shortcuts .shortcuts-close').click();
  await page.keyboard.press('Control+k');
  await page.waitForFunction(() => document.querySelector('#cmdk')?.open);
  j.check('Ctrl+K opens the command menu', true, 'cmdk open');
  await page.fill('#cmdkInput', 'download');
  j.check('command menu filters its commands', await page.locator('#cmdkList li').count() === 1, await page.textContent('#cmdkList'));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#cmdk')?.open);
  j.check('Escape closes the command menu', true, 'cmdk closed');
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.type('?');
  await page.waitForFunction(() => document.querySelector('#shortcuts')?.open);
  j.check('? opens the shortcut dialog on the video page', (await page.textContent('#shortcuts')).includes('Read aloud'), 'shortcut dialog open');
  await page.locator('#shortcuts .shortcuts-close').click();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(j.url(`/transcript.html?id=${first.id}`), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.querySelector('#title')?.textContent.trim());
  j.check('desktop keeps the Summary and Transcript tabs', await page.locator('#mobileTabs').isVisible());
  await page.locator('.mobile-tab[data-tab="transcript"]').click();
  j.check('desktop shows the transcript on demand', await page.locator('#content').isVisible());
  await j.shot('video-desktop');

  await page.goto(j.url('/transcript.html'), { waitUntil: 'networkidle' });
  const error = await page.textContent('#content');
  j.check('missing id shows a clear error', error.includes('No transcript ID provided'), error.trim().slice(0, 80));
}

const FAKE_AI_LOG = '/__verify/ai-calls';
const WHISPER_MODEL = '@cf/openai/whisper-large-v3-turbo';
const ANALYSIS_MODEL = '@cf/google/gemma-4-26b-a4b-it';

async function fakeAiCalls(j) {
  const result = await j.api(FAKE_AI_LOG);
  if (result.status !== 200 || !Array.isArray(result.json?.calls)) {
    throw new Error(`GET ${FAKE_AI_LOG} returned HTTP ${result.status}: ${result.text.slice(0, 200)}. The instance is not running the fake AI entry; run cs-verify doctor.`);
  }
  return result.json.calls;
}

async function uploadAudio(j, title) {
  const audio = Buffer.from(('ID3 local verification audio payload for ' + title + ' ').repeat(64));
  const form = new FormData();
  form.append('audio', new Blob([audio], { type: 'audio/mpeg' }), 'journey-audio.mp3');
  form.append('title', title);
  const response = await fetch(j.base + '/api/transcribe', { method: 'POST', body: form, signal: AbortSignal.timeout(120000) });
  const text = await response.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: response.status, text, body, bytes: audio.length };
}

async function addVideo(j) {
  await j.api(FAKE_AI_LOG, { method: 'DELETE' });
  let created = null;
  let page = null;
  try {
    page = await j.open('/');
    await page.locator('#mobileMenuBtn').click();
    await page.locator('#mobileMenu button').filter({ hasText: 'Add Video' }).click();
    await page.waitForSelector('#addModal:not(.hidden)');
    j.check('Add opens the video form', await page.locator('#addForm').isVisible());
    await page.fill('#videoUrl', 'https://www.youtube.com/watch?v=JRNYADD0001');
    await page.fill('#videoTitle', 'Journey added video');
    await page.fill('#srtContent', 'Journey pasted transcript text.');
    const answered = page.waitForResponse(response => response.url().includes('/api/transcribe') && response.request().method() === 'POST');
    await page.locator('#addForm button[type="submit"]').click();
    const response = await answered;
    const body = await response.json();
    await page.waitForFunction(() => document.querySelector('#toastMessage')?.textContent === 'Added!');
    j.check('Add posts the form to the real API', response.status() === 200 && j.apiCalls.some(call => call === '200 POST /api/transcribe'), j.apiCalls.join(', '));
    j.check('the real handler answers the form', (body?.data?.instructions?.step1 || '').includes('yt-dlp'), JSON.stringify(body?.data).slice(0, 200));
    j.check('Add confirms success and closes the form', await page.locator('#addModal').evaluate(node => node.classList.contains('hidden')));
    j.check('the form path asks no AI', (await fakeAiCalls(j)).length === 0);
    await j.shot('add-video-form');

    const title = `Journey audio ${STAMP}`;
    const uploaded = await uploadAudio(j, title);
    created = uploaded.body?.data;
    j.check('the audio upload runs the real transcribe handler', uploaded.status === 201 && uploaded.body?.success === true && created?.id > 0, `HTTP ${uploaded.status} ${uploaded.text.slice(0, 200)}`);
    const calls = await fakeAiCalls(j);
    const whisper = calls.filter(call => call.model === WHISPER_MODEL);
    const gemma = calls.filter(call => call.model === ANALYSIS_MODEL);
    j.check('the fake AI was asked to transcribe the upload', whisper.length === 1 && whisper[0].input_size === uploaded.bytes && whisper[0].input_unit === 'audio_bytes', `${JSON.stringify(whisper)} for ${uploaded.bytes} bytes`);
    j.check('the fake AI was asked to summarize and classify', gemma.length === 2 && new Set(gemma.map(call => call.task)).size === 2, JSON.stringify(gemma));
    j.check('the handler stored the fake summary and category', created?.summarized === true && created?.classified === true && created?.category === 'Journey Verification', JSON.stringify({ summarized: created?.summarized, classified: created?.classified, category: created?.category }));
    const proofLog = join(j.proofDir, 'ai-calls.json');
    writeFileSync(proofLog, JSON.stringify(calls, null, 2));
    j.proof.push(proofLog);

    const row = await j.api(`/api/transcripts/${created.id}`);
    j.check('the new transcript row is in the API', row.status === 200 && row.json?.data?.title === title, `HTTP ${row.status} ${row.text.slice(0, 120)}`);
    const stored = j.d1(`SELECT title, category, word_count FROM transcripts WHERE id = ${Number(created.id)}`)[0];
    j.check('the new transcript row is in D1', stored?.title === title && stored?.category === 'Journey Verification' && stored?.word_count > 0, JSON.stringify(stored));
    const content = await j.api(`/api/transcript/${created.id}/content`);
    j.check('the stored markdown carries the fake summary', content.status === 200 && content.text.includes('## TL;DR') && content.text.includes('local verification fake'), `HTTP ${content.status} ${content.text.length} bytes`);

    await page.goto(j.url('/'), { waitUntil: 'networkidle' });
    const card = page.locator('#videoGrid .card').filter({ hasText: title }).first();
    j.check('the new transcript reaches the home list', await retryUntil(card), title);
    await j.shot('add-video-home');
  } finally {
    if (created?.id) await removeTranscript(j, created.id);
    await j.api(FAKE_AI_LOG, { method: 'DELETE' }).catch(() => {});
  }
}

async function queue(j) {
  const one = youtubeId('A');
  const two = youtubeId('B');
  const created = [];
  try {
    const first = await json(j, '/api/queue', { method: 'POST', body: { url: `https://www.youtube.com/watch?v=${one}` } });
    created.push(first.id);
    j.check('share API queues a YouTube link', first.queued === true && first.platform === 'youtube', JSON.stringify(first));
    const second = await json(j, '/api/queue', { method: 'POST', body: { url: `https://www.youtube.com/watch?v=${two}` } });
    created.push(second.id);
    const failed = await json(j, `/api/queue/${second.id}`, { method: 'PUT', body: { status: 'failed', error: 'Journey failure reason' } });
    j.check('queue row can fail with a reason', failed.status === 'failed', failed.error);

    const page = await j.open('/queue.html');
    await page.waitForFunction(() => /queue entries/.test(document.querySelector('#count')?.textContent || ''));
    const all = await json(j, '/api/queue/all?limit=200');
    const shown = Number((await page.textContent('#count')).replace(/[^0-9]/g, ''));
    j.check('queue page lists every row from the API', shown === all.length, `${shown} shown, ${all.length} in the API`);
    j.check('waiting column shows the new link', (await page.textContent('#pending')).includes(one));
    j.check('waiting row says where it runs', (await page.textContent('#pending')).includes('runs on the laptop'));
    j.check('failed column shows the failure reason', (await page.textContent('#failed')).includes('Journey failure reason'));
    await j.shot('queue-phone');

    await page.locator(`#failed button[data-action="retry"][data-id="${second.id}"]`).click();
    await page.waitForFunction(value => document.querySelector('#pending')?.textContent.includes(value), two);
    j.check('Retry moves the row back to Waiting', true, 'row left Failed and appeared in Waiting');
    const row = (await json(j, '/api/queue/all?limit=200')).find(item => item.id === second.id);
    j.check('Retry wrote pending to D1', row?.status === 'pending', row?.status);
    await j.shot('queue-after-retry');

    const third = await json(j, '/api/queue', { method: 'POST', body: { url: `https://www.youtube.com/watch?v=${youtubeId('C')}` } });
    created.push(third.id);
    await json(j, `/api/queue/${third.id}`, { method: 'PUT', body: { status: 'failed', error: 'Journey remove reason' } });
    await page.reload();
    await page.waitForFunction(() => /queue entries/.test(document.querySelector('#count')?.textContent || ''));
    page.once('dialog', dialog => dialog.accept());
    await page.locator(`#failed button[data-action="remove"][data-id="${third.id}"]`).click();
    await page.waitForFunction(id => !document.querySelector(`#failed button[data-action="remove"][data-id="${id}"]`), third.id);
    const afterRemove = await json(j, '/api/queue/all?limit=200');
    j.check('Remove deletes the failed row after the confirm dialog', !afterRemove.some(item => item.id === third.id), `row ${third.id} gone from the API`);

    await j.api(`/api/queue/${first.id}`, { method: 'DELETE' });
    await j.api(`/api/queue/${second.id}`, { method: 'DELETE' });
    created.length = 0;
  } finally {
    for (const id of created) await j.api(`/api/queue/${id}`, { method: 'DELETE' }).catch(() => {});
  }
}

async function subscriptions(j) {
  const handle = `journey${STAMP}`.toLowerCase();
  let id = null;
  let videoId = null;
  try {
    const created = await json(j, '/api/channels', { method: 'POST', body: { input: `https://www.tiktok.com/@${handle}` } });
    id = created.id;
    j.check('subscribe adds a channel', id === `tiktok:@${handle}`, id);
    const page = await j.open('/subscriptions.html');
    await page.waitForFunction(() => /subscriptions/.test(document.querySelector('#count')?.textContent || ''));
    const channels = await json(j, '/api/channels');
    const count = Number((await page.textContent('#count')).replace(/[^0-9]/g, ''));
    j.check('subscription count matches the API', count === channels.length, `${count} shown, ${channels.length} in the API`);
    const topics = await page.locator('#channelsList section').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
    const expectedTopics = new Set(channels.map(channel => channel.topic));
    j.check('subscriptions are grouped by topic', topics.length > 1 && topics.length === expectedTopics.size && topics.every(topic => expectedTopics.has(topic)), topics.join(', '));
    j.check('each topic has a link', await page.locator('#topics a').count() === topics.length);
    await page.click('#grouping [data-grouping="name"]');
    const letters = await page.locator('#channelsList section').evaluateAll(nodes => nodes.map(node => node.getAttribute('aria-label')));
    j.check('A-Z groups by first letter', letters.length > 0 && letters.every(letter => /^(#|\p{L})$/u.test(letter)), letters.join(' '));
    await page.click('#grouping [data-grouping="topic"]');
    const row = page.locator('.channel-row').filter({ hasText: `@${handle}` }).first();
    j.check('new subscription appears in the list', await row.count() === 1);
    await page.fill('#filter', handle);
    await page.waitForFunction(value => (document.querySelector('#count')?.textContent || '').startsWith('1 of'), handle);
    j.check('filter narrows the list and reports the slice', (await page.textContent('#count')).startsWith('1 of '), await page.textContent('#count'));
    await page.fill('#filter', '');
    await j.shot('subscriptions-phone');

    await row.locator('button[data-action="pause"]').click();
    await page.waitForFunction(value => {
      const row = [...document.querySelectorAll('.channel-row')].find(item => item.textContent.includes(value));
      return row && row.textContent.includes('Paused');
    }, `@${handle}`);
    const paused = (await json(j, '/api/channels')).find(channel => channel.id === id);
    j.check('Pause writes paused to D1', paused?.paused === 1, String(paused?.paused));
    await row.locator('button[data-action="pause"]').click();
    await page.waitForFunction(value => {
      const row = [...document.querySelectorAll('.channel-row')].find(item => item.textContent.includes(value));
      return row && row.textContent.includes('Active');
    }, `@${handle}`);
    const resumed = (await json(j, '/api/channels')).find(channel => channel.id === id);
    j.check('Resume clears paused', resumed?.paused === 0, String(resumed?.paused));

    const subscribed = async () => (await json(j, '/api/channels')).some(channel => channel.id === id);
    const title = `Journey creator video ${STAMP}`;
    const videoUrl = `https://www.tiktok.com/@${handle}/video/${String(Date.now()).padEnd(19, '0')}`;
    const video = await json(j, '/api/transcribe', { method: 'POST', body: { url: videoUrl, markdown_content: markdown(title).replace(/\*\*Source:\*\* .*/, `**Source:** ${videoUrl}`) } });
    videoId = video.id;
    await page.goto(j.url('/?tab=shorts'), { waitUntil: 'networkidle' });
    const button = page.locator(`.creator-btn[data-creator-id="${videoId}"]`);
    await page.waitForFunction(value => document.querySelector(`.creator-btn[data-creator-id="${value}"]`)?.textContent === 'Unsubscribe', videoId);
    j.check('a subscribed creator card offers Unsubscribe at phone width', await button.isVisible());
    await j.shot('subscriptions-card-phone');
    await button.click();
    await page.waitForFunction(value => document.querySelector(`.creator-btn[data-creator-id="${value}"]`)?.textContent === 'Subscribe', videoId);
    j.check('Unsubscribe on a card deletes the subscription and stays on home', !(await subscribed()) && new URL(page.url()).pathname === '/', page.url());
    await page.goto(j.url(`/transcript.html?id=${videoId}`), { waitUntil: 'networkidle' });
    const creatorBtn = page.locator('#creatorBtn');
    await page.waitForFunction(() => document.querySelector('#creatorBtn')?.textContent.startsWith('Subscribe to'));
    await creatorBtn.click();
    await page.waitForFunction(() => document.querySelector('#creatorBtn')?.textContent.startsWith('Unsubscribe from'));
    j.check('Subscribe on the video page adds the creator', await subscribed(), await creatorBtn.textContent());
    await j.shot('subscriptions-video-phone');
    await page.goto(j.url('/subscriptions.html'), { waitUntil: 'networkidle' });
    await row.waitFor();

    page.once('dialog', dialog => dialog.accept());
    await row.locator('button[data-action="remove"]').click();
    await page.waitForFunction(value => ![...document.querySelectorAll('.channel-row')].some(item => item.textContent.includes(value)), `@${handle}`);
    j.check('Remove takes the channel out of the list', true, handle);
    j.check('Remove deletes the D1 row', !(await json(j, '/api/channels')).some(channel => channel.id === id));
    await j.shot('subscriptions-after-remove');
    id = null;
  } finally {
    await removeTranscript(j, videoId).catch(() => {});
    if (id) await j.api(`/api/channels/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  }
}

async function creatorSubscriptions(j) {
  const handle = `journeyc${STAMP}`.toLowerCase();
  let channelId = null;
  let videoId = null;
  try {
    const channel = await json(j, '/api/channels', { method: 'POST', body: { input: `https://www.tiktok.com/@${handle}` } });
    channelId = channel.id;
    j.check('scratch creator is subscribed through the API', channelId === `tiktok:@${handle}`, channelId);
    const title = `Journey creator subscribe ${STAMP}`;
    const videoUrl = `https://www.tiktok.com/@${handle}/video/${String(Date.now()).padEnd(19, '0')}`;
    const video = await json(j, '/api/transcribe', { method: 'POST', body: { url: videoUrl, markdown_content: markdown(title).replace(/\*\*Source:\*\* .*/, `**Source:** ${videoUrl}`) } });
    videoId = video.id;
    const page = await j.open('/?tab=shorts');
    const cardButton = page.locator(`.creator-btn[data-creator-id="${videoId}"]`);
    await page.waitForFunction(value => document.querySelector(`.creator-btn[data-creator-id="${value}"]`)?.textContent === 'Unsubscribe', videoId);
    j.check('a subscribed TikTok card offers Unsubscribe', await cardButton.isVisible(), await cardButton.textContent());
    await cardButton.click();
    await page.waitForFunction(value => document.querySelector(`.creator-btn[data-creator-id="${value}"]`)?.textContent === 'Subscribe', videoId);
    const afterUnsubscribe = (await json(j, '/api/channels')).some(channel => channel.id === channelId);
    j.check('Unsubscribe on the card deletes the channel and stays on home', !afterUnsubscribe && new URL(page.url()).pathname === '/', page.url());
    await cardButton.click();
    await page.waitForFunction(value => document.querySelector(`.creator-btn[data-creator-id="${value}"]`)?.textContent === 'Unsubscribe', videoId);
    const afterSubscribe = (await json(j, '/api/channels')).find(channel => channel.id === channelId);
    j.check('Subscribe on the card adds the creator back', Boolean(afterSubscribe) && afterSubscribe.paused === 0, JSON.stringify(afterSubscribe));
    await j.shot('creator-card-subscribe');
    await page.goto(j.url(`/transcript.html?id=${videoId}`), { waitUntil: 'networkidle' });
    const videoButton = page.locator('#creatorBtn');
    await page.waitForFunction(() => document.querySelector('#creatorBtn')?.textContent.startsWith('Unsubscribe from'));
    j.check('the video page shows the subscribed creator state', await videoButton.isVisible(), await videoButton.textContent());
    await videoButton.click();
    await page.waitForFunction(() => document.querySelector('#creatorBtn')?.textContent.startsWith('Subscribe to'));
    const removed = !(await json(j, '/api/channels')).some(channel => channel.id === channelId);
    j.check('Unsubscribe on the video page deletes the channel', removed, await videoButton.textContent());
    await videoButton.click();
    await page.waitForFunction(() => document.querySelector('#creatorBtn')?.textContent.startsWith('Unsubscribe from'));
    const restored = (await json(j, '/api/channels')).some(channel => channel.id === channelId);
    j.check('Subscribe on the video page adds the creator back', restored, await videoButton.textContent());
    await j.shot('creator-video-subscribe');
  } finally {
    await removeTranscript(j, videoId).catch(() => {});
    if (channelId) await j.api(`/api/channels/${encodeURIComponent(channelId)}`, { method: 'DELETE' }).catch(() => {});
  }
}

async function reports(j) {
  const title = `Journey report ${STAMP}`;
  const html = `<!doctype html><html><head><title>${title}</title></head><body><h1>${title} body</h1></body></html>`;
  let id = null;
  try {
    const created = await json(j, '/api/reports', { method: 'POST', body: { title, channel: 'Journey Lens Channel', topic: 'verification', html } });
    id = created.id;
    j.check('report publish returns a 12 hex id', /^[a-f0-9]{12}$/.test(id), id);
    const page = await j.open('/reports.html');
    await page.waitForFunction(() => /reports/.test(document.querySelector('#count')?.textContent || ''));
    const link = page.locator(`a[href="/reports/${id}"]`);
    j.check('reports page lists the new report', await retryUntil(link), title);
    await j.shot('reports-list');
    await link.click();
    await page.waitForLoadState('networkidle');
    j.check('public report page opens', page.url().endsWith(`/reports/${id}`), page.url());
    j.check('public report shows its own HTML', (await page.textContent('h1')).trim() === `${title} body`, await page.textContent('h1'));
    await j.shot('public-report');
    await j.api(`/api/reports/${id}`, { method: 'DELETE' });
    const gone = await j.api(`/reports/${id}`);
    j.check('deleted report page is gone', gone.status === 404, `HTTP ${gone.status}`);
    j.check('deleted report leaves the API list', !(await json(j, '/api/reports')).some(report => report.id === id));
    id = null;
  } finally {
    if (id) await j.api(`/api/reports/${id}`, { method: 'DELETE' }).catch(() => {});
  }
}

async function stats(j) {
  const total = (await j.api('/api/transcripts?limit=1')).json.total;
  const categories = (await json(j, '/api/categories')).length;
  const page = await j.open('/stats.html');
  await page.waitForFunction(() => /\d/.test(document.querySelector('#transcript-count')?.textContent || ''));
  const count = Number((await page.textContent('#transcript-count')).replace(/[^0-9]/g, ''));
  j.check('stats shows the transcript count', count === total, `${count} shown, ${total} in the API`);
  const rows = await page.locator('#category-groups tr').count();
  j.check('stats lists every category', rows === categories, `${rows} rows for ${categories} categories`);
  j.check('stats groups R2 objects by prefix', (await page.textContent('#r2-groups')).includes('content/'));
  j.check('stats shows a storage total', /\d/.test(await page.textContent('#storage-total')));
  j.check('stats shows no media files', (await page.textContent('#media-banner')).toLowerCase().includes('no video or audio'));
  await j.shot('stats-desktop');
}

async function settings(j) {
  const page = await j.open('/settings.html');
  await page.waitForSelector('h1');
  j.check('settings page renders', (await page.textContent('h1')).trim() === 'Settings');
  const body = await page.textContent('body');
  j.check('settings documents cat', body.includes('chromescribe cat 141'));
  j.check('settings documents the transcripts API', body.includes('GET /api/transcripts'));
  j.check('settings documents the search and update APIs', body.includes('GET /api/search') && body.includes('PUT /api/transcripts'));
  j.check('settings documents the env overrides', body.includes('CHROMESCRIBE_API'));
  await page.locator('button.copy').first().click();
  await page.waitForFunction(() => document.querySelector('button.copy')?.textContent === 'copied');
  j.check('copy button copies a recipe', true, 'button read copied');
  await j.shot('settings-desktop');
}

async function theme(j) {
  const page = await j.open('/');
  await page.waitForSelector('#mobileMenuBtn');
  const state = () => page.evaluate(() => ({
    choice: document.documentElement.getAttribute('data-theme-choice'),
    theme: document.documentElement.getAttribute('data-theme'),
    stored: localStorage.getItem('cs-theme'),
  }));
  let current = await state();
  j.check('theme starts on the system choice', current.choice === 'system', JSON.stringify(current));
  j.check('system resolves to a concrete theme', ['dark', 'light'].includes(current.theme), current.theme);
  await page.locator('#mobileMenuBtn').click();
  await page.locator('#mobileMenu button').filter({ hasText: 'Theme' }).click();
  current = await state();
  j.check('theme cycles system to dark', current.choice === 'dark' && current.theme === 'dark', JSON.stringify(current));
  j.check('theme choice is stored', current.stored === 'dark', current.stored);
  await page.locator('#mobileMenuBtn').click();
  await j.shot('theme-home-dark');
  await page.reload({ waitUntil: 'domcontentloaded' });
  current = await state();
  j.check('theme choice survives a reload', current.choice === 'dark' && current.theme === 'dark' && current.stored === 'dark', JSON.stringify(current));
  const newest = (await j.api('/api/transcripts?limit=1')).json.data[0];
  await page.goto(j.url(`/transcript.html?id=${newest.id}`), { waitUntil: 'networkidle' });
  current = await state();
  j.check('video page reads the saved theme', current.choice === 'dark' && current.theme === 'dark', JSON.stringify(current));
  await page.locator('#menuToggle').click();
  const toggle = page.locator('#themeToggle');
  j.check('video page offers the theme control', await toggle.isVisible(), 'More panel theme button');
  await toggle.click();
  current = await state();
  j.check('video page cycles dark to light', current.choice === 'light' && current.theme === 'light' && current.stored === 'light', JSON.stringify(current));
  await j.shot('theme-video-light');
  await toggle.click();
  current = await state();
  j.check('video page cycles light back to system', current.choice === 'system' && ['dark', 'light'].includes(current.theme) && current.stored === 'system', JSON.stringify(current));
}

async function cliQuery(j) {
  const list = await cli(j, ['list', '-n', '3', '--json']);
  j.check('list exits 0', list.code === 0, list.stderr.trim());
  const rows = JSON.parse(list.stdout || '[]');
  const api = await json(j, '/api/transcripts?limit=3');
  j.check('list prints the newest rows', rows.length === 3 && rows[0].id === api[0].id, `${rows.map(row => row.id).join(',')}`);
  const target = rows[0];
  const search = await cli(j, ['search', target.title.split(' ')[0], '--json']);
  j.check('search returns a match', search.code === 0 && JSON.parse(search.stdout || '[]').some(row => row.id === target.id), target.title);
  const get = await cli(j, ['get', String(target.id), '--json']);
  j.check('get returns the row', get.code === 0 && JSON.parse(get.stdout).id === target.id);
  const cat = await cli(j, ['cat', String(target.id)]);
  j.check('cat prints the markdown', cat.code === 0 && cat.stdout.length > 1000 && cat.stdout.includes(target.video_id), `${cat.stdout.length} bytes`);
  const catLink = await cli(j, ['cat', `https://chromescribe.yeoux.net/transcript.html?id=${target.id}`]);
  j.check('cat accepts a pasted dashboard link', catLink.code === 0 && catLink.stdout.includes(target.video_id), catLink.stderr.trim() || `${catLink.stdout.length} bytes`);
  const catBad = await cli(j, ['cat', 'https://chromescribe.yeoux.net/']);
  j.check('cat refuses a link with no id', catBad.code !== 0 && catBad.stderr.includes('no id='), catBad.stderr.trim().slice(0, 80));
  const url = await cli(j, ['url', `https://www.youtube.com/watch?v=${target.video_id}`, '--json']);
  j.check('url finds the row by source link', url.code === 0 && JSON.parse(url.stdout || '[]')[0]?.id === target.id);
  const view = await cli(j, ['view', String(target.id)]);
  j.check('view prints the dashboard link', view.stdout.trim() === `https://chromescribe.yeoux.net/transcript.html?id=${target.id}`, view.stdout.trim());
  const missing = await cli(j, ['get', '999999']);
  j.check('missing row fails with a clear error', missing.code !== 0 && missing.stderr.includes('error:'), missing.stderr.trim().slice(0, 80));
  const help = await cli(j, ['--help']);
  j.check('help lists every command', ['list', 'cat', 'channels', 'subscribe', 'learn', 'lens'].every(name => help.stdout.includes(name)));
}

async function cliChannels(j) {
  const handle = `journeyc${STAMP}`.toLowerCase();
  let id = null;
  try {
    const channels = await cli(j, ['channels', '--json']);
    const api = await json(j, '/api/channels');
    j.check('channels prints every subscription', channels.code === 0 && JSON.parse(channels.stdout).length === api.length, `${JSON.parse(channels.stdout || '[]').length} vs ${api.length}`);
    const added = await cli(j, ['subscribe', `https://www.tiktok.com/@${handle}`]);
    id = `tiktok:@${handle}`;
    j.check('subscribe exits 0', added.code === 0, added.stderr.trim());
    j.check('subscribe creates the channel', (await json(j, '/api/channels')).some(channel => channel.id === id));
    const paused = await cli(j, ['pause', handle]);
    j.check('pause by name exits 0', paused.code === 0, paused.stderr.trim());
    j.check('pause writes paused to D1', (await json(j, '/api/channels')).find(channel => channel.id === id)?.paused === 1);
    const resumed = await cli(j, ['resume', handle.toUpperCase()]);
    j.check('resume accepts a case-insensitive name', resumed.code === 0, resumed.stderr.trim());
    j.check('resume clears paused', (await json(j, '/api/channels')).find(channel => channel.id === id)?.paused === 0);
    const removed = await cli(j, ['unsubscribe', handle]);
    j.check('unsubscribe exits 0', removed.code === 0, removed.stderr.trim());
    j.check('unsubscribe deletes the channel', !(await json(j, '/api/channels')).some(channel => channel.id === id));
    id = null;
    const missing = await cli(j, ['pause', 'definitely-not-a-channel']);
    j.check('unknown channel fails without a write', missing.code !== 0 && missing.stderr.includes('Channel not found'), missing.stderr.trim().slice(0, 80));
  } finally {
    if (id) await j.api(`/api/channels/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  }
}

async function credentials(j) {
  const dir = stub(j, 'credentials');
  const bin = join(dir, 'bin');
  const home = join(dir, 'home');
  mkdirSync(home, { recursive: true });
  const yeoLog = join(dir, 'yeo.log');
  const curlLog = join(dir, 'curl.log');
  const envFile = join(dir, '.env.chromescribe');
  const missingEnvFile = join(dir, 'missing.env');
  writeFileSync(envFile, 'export CF_ACCESS_CLIENT_ID="file-id"\nexport CF_ACCESS_CLIENT_SECRET="file-secret"\n');
  writeStub(dir, 'yeo-key', `#!/usr/bin/env bash
printf '%s|%s\\n' "$1" "$2" >> ${JSON.stringify(yeoLog)}
if [ -n "\${YEO_FAIL:-}" ]; then
  echo "private diagnostic" >&2
  exit 7
fi
if [ "$2" = "CF_ACCESS_CLIENT_ID" ]; then printf 'vault-id\\n'; else printf 'vault-secret\\n'; fi
`);
  writeStub(dir, 'curl', `#!/usr/bin/env bash
printf '%s\\n' "$*" >> ${JSON.stringify(curlLog)}
exec ${JSON.stringify(REAL_CURL)} "$@"
`);
  const baseEnv = {
    HOME: home,
    PATH: bin + ':' + process.env.PATH,
    CHROMESCRIBE_ENV_FILE: envFile,
    CHROMESCRIBE_KEY_ITEM: 'Chromescribe Access',
    YEO_LOG: yeoLog,
  };
  const readScript = ['--noprofile', '--norc', '-eu', '-c', '. "$1"; printf "%s|%s" "$CF_ACCESS_CLIENT_ID" "$CF_ACCESS_CLIENT_SECRET"', 'bash', join(ROOT, 'lib', 'cf_access.sh')];
  const readPython = ['-c', 'from cf_access import load; print("|".join(load()))'];
  const lines = path => (existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').filter(Boolean) : []);
  const results = {};

  writeFileSync(yeoLog, '');
  const envScript = j.run('bash', readScript, { env: { ...baseEnv, CF_ACCESS_CLIENT_ID: 'env-id', CF_ACCESS_CLIENT_SECRET: 'env-secret' } });
  j.check('scripts keep both environment values', envScript.code === 0 && envScript.stdout === 'env-id|env-secret' && lines(yeoLog).length === 0, `${envScript.code} ${envScript.stdout} ${envScript.stderr}`);
  results.script_env = { code: envScript.code, stdout: envScript.stdout, yeo_calls: lines(yeoLog) };

  writeFileSync(yeoLog, '');
  const vaultScript = j.run('bash', readScript, { env: { ...baseEnv, CF_ACCESS_CLIENT_ID: 'env-id', CF_ACCESS_CLIENT_SECRET: '' } });
  j.check('scripts fill only the missing key from the vault', vaultScript.code === 0 && vaultScript.stdout === 'env-id|vault-secret' && JSON.stringify(lines(yeoLog)) === JSON.stringify(['Chromescribe Access|CF_ACCESS_CLIENT_SECRET']), `${vaultScript.stdout} ${JSON.stringify(lines(yeoLog))}`);
  results.script_vault = { code: vaultScript.code, stdout: vaultScript.stdout, yeo_calls: lines(yeoLog) };

  writeFileSync(yeoLog, '');
  const customItemScript = j.run('bash', readScript, { env: { ...baseEnv, CHROMESCRIBE_KEY_ITEM: 'Custom Access Item', CF_ACCESS_CLIENT_ID: 'env-id', CF_ACCESS_CLIENT_SECRET: '' } });
  j.check('scripts pass a custom vault item name', customItemScript.code === 0 && customItemScript.stdout === 'env-id|vault-secret' && JSON.stringify(lines(yeoLog)) === JSON.stringify(['Custom Access Item|CF_ACCESS_CLIENT_SECRET']), `${customItemScript.stdout} ${JSON.stringify(lines(yeoLog))}`);
  results.script_vault_custom_item = { code: customItemScript.code, stdout: customItemScript.stdout, yeo_calls: lines(yeoLog) };

  writeFileSync(yeoLog, '');
  const fileScript = j.run('bash', readScript, { env: { ...baseEnv, CF_ACCESS_CLIENT_ID: '', CF_ACCESS_CLIENT_SECRET: '', YEO_FAIL: '1' } });
  j.check('scripts read the env file after a failing vault', fileScript.code === 0 && fileScript.stdout === 'file-id|file-secret' && !fileScript.stderr.includes('private diagnostic') && lines(yeoLog).length === 2, `${fileScript.stdout} ${fileScript.stderr} calls ${lines(yeoLog).length}`);
  results.script_file = { code: fileScript.code, stdout: fileScript.stdout, yeo_calls: lines(yeoLog) };

  writeFileSync(yeoLog, '');
  const refusedScript = j.run('bash', readScript, { env: { ...baseEnv, CHROMESCRIBE_ENV_FILE: missingEnvFile, CF_ACCESS_CLIENT_ID: '', CF_ACCESS_CLIENT_SECRET: '', YEO_FAIL: '1' } });
  j.check('scripts refuse missing keys without leaking vault output', refusedScript.code !== 0 && refusedScript.stderr.includes('CF_ACCESS_CLIENT_ID is required') && !refusedScript.stderr.includes('private diagnostic') && !refusedScript.stdout.includes('vault'), `${refusedScript.code} ${refusedScript.stderr.trim()}`);
  results.script_refuse = { code: refusedScript.code, stderr: refusedScript.stderr.trim() };

  writeFileSync(yeoLog, '');
  const envPython = j.run('python3', readPython, { cwd: ROOT, env: { ...baseEnv, CF_ACCESS_CLIENT_ID: 'env-id', CF_ACCESS_CLIENT_SECRET: 'env-secret' } });
  j.check('Python helper keeps both environment values', envPython.code === 0 && envPython.stdout.trim() === 'env-id|env-secret' && lines(yeoLog).length === 0, `${envPython.code} ${envPython.stdout.trim()} ${envPython.stderr.trim()}`);
  results.python_env = { code: envPython.code, stdout: envPython.stdout.trim(), yeo_calls: lines(yeoLog) };

  writeFileSync(yeoLog, '');
  const filePython = j.run('python3', readPython, { cwd: ROOT, env: { ...baseEnv, CF_ACCESS_CLIENT_ID: '', CF_ACCESS_CLIENT_SECRET: '', YEO_FAIL: '1' } });
  j.check('Python helper falls back to the env file', filePython.code === 0 && filePython.stdout.trim() === 'file-id|file-secret' && !filePython.stderr.includes('private diagnostic'), `${filePython.code} ${filePython.stdout.trim()} ${filePython.stderr.trim()}`);
  results.python_file = { code: filePython.code, stdout: filePython.stdout.trim(), yeo_calls: lines(yeoLog) };

  writeFileSync(yeoLog, '');
  writeFileSync(curlLog, '');
  const vaultCli = await cli(j, ['channels', '--json'], {
    PATH: bin + ':' + process.env.PATH,
    CHROMESCRIBE_YEO_KEY: join(bin, 'yeo-key'),
    CF_ACCESS_CLIENT_ID: 'stale-id',
    CF_ACCESS_CLIENT_SECRET: 'stale-secret',
  });
  const vaultHeaders = lines(curlLog).join(' ');
  j.check('CLI vault reader replaces stale environment values', vaultCli.code === 0 && vaultHeaders.includes('CF-Access-Client-Id: vault-id') && vaultHeaders.includes('CF-Access-Client-Secret: vault-secret') && !vaultHeaders.includes('stale-id'), `${vaultCli.code} ${vaultHeaders}`);
  results.cli_vault = { code: vaultCli.code, headers: vaultHeaders, yeo_calls: lines(yeoLog) };

  writeFileSync(yeoLog, '');
  writeFileSync(curlLog, '');
  const envCli = await cli(j, ['channels', '--json'], {
    PATH: bin + ':' + process.env.PATH,
    CHROMESCRIBE_YEO_KEY: '',
    CF_ACCESS_CLIENT_ID: 'env-id',
    CF_ACCESS_CLIENT_SECRET: 'env-secret',
  });
  const envHeaders = lines(curlLog).join(' ');
  j.check('CLI uses the environment when the vault reader is disabled', envCli.code === 0 && envHeaders.includes('CF-Access-Client-Id: env-id') && envHeaders.includes('CF-Access-Client-Secret: env-secret') && lines(yeoLog).length === 0, `${envCli.code} ${envHeaders}`);
  results.cli_env = { code: envCli.code, headers: envHeaders, yeo_calls: lines(yeoLog) };

  const proofFile = join(j.proofDir, 'credentials.json');
  writeFileSync(proofFile, JSON.stringify(results, null, 2));
  j.proof.push(proofFile);
}

function homeFor(dir) {
  const home = join(dir, 'home');
  mkdirSync(join(home, '.claude', 'skills', 'report-page'), { recursive: true });
  writeFileSync(join(home, '.claude', 'skills', 'report-page', 'SKILL.md'), 'Bottom line first. Use statement headings and reading time.');
  writeFileSync(join(home, '.claude', 'skills', 'report-page', 'template.html'), '<main><div class="verdict"></div></main>');
  return home;
}

function learnStubs(j, name, existingId, transcriptIds) {
  const dir = stub(j, name);
  writeStub(dir, 'yt-dlp', `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({entries:[{id:${JSON.stringify(existingId)}},{id:"NEWUPLOAD01"}]}));\n`);
  writeStub(dir, 'hax', `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const prompt = args[args.length - 1] || '';
const target = (prompt.match(/Write ONLY the requested artifact to (\\S+)\\./) || [])[1];
if (!target) process.exit(9);
const listed = (prompt.match(/local input files in full: (\\[[^\\n]+?\\])/) || [])[1];
const files = listed ? JSON.parse(listed) : [];
const contents = files.map(file => fs.readFileSync(file, 'utf8')).join('\\n');
const ids = [...new Set((contents.match(/(?:Transcript ID: |transcript:)(\\d+)/g) || []).map(value => value.match(/\\d+/)[0]))];
const first = ids[0] || ${JSON.stringify(String(transcriptIds[0]))};
if (target.endsWith('report.out')) {
  const html = '<!doctype html><html><head><title>Journey lens report</title></head><body><main><h1>Buyer questions guide production</h1><p>2 min read</p><div class="verdict"><b>Ask buyers before you build.</b></div><h2>Start with the evidence</h2><a href="https://chromescribe.yeoux.net/transcript.html?id=' + first + '">Journey lens source one</a></main></body></html>';
  fs.writeFileSync(target, html);
} else {
  fs.writeFileSync(target, '# Notes\\n\\n- Define buyer goals before planning. [transcript:' + first + ']\\n');
}
`);
  const home = homeFor(dir);
  return { dir, home, env: { HOME: home, PATH: join(dir, 'bin') + ':' + process.env.PATH, CHROMESCRIBE_LENSES: join(dir, 'lenses') } };
}

async function cliLearn(j) {
  const channels = await json(j, '/api/channels');
  const channel = channels.find(item => item.name === 'Journey Lens Channel');
  const rows = (await json(j, '/api/transcripts')).filter(row => row.channel === 'Journey Lens Channel');
  j.check('the seeded lens channel exists', Boolean(channel) && rows.length >= 2, `${rows.length} transcripts`);
  const existing = rows[0];
  const stubs = learnStubs(j, 'learn', existing.video_id, rows.map(row => row.id));
  const result = await cli(j, ['learn', channel.name, '--max', '2', '--no-queue'], stubs.env);
  j.check('learn exits 0', result.code === 0, result.stderr.trim().slice(0, 200));
  j.check('learn reports what it transcribed', /\d+ transcribed, 0 queued/.test(result.stdout), result.stdout.trim().split('\n')[0]);
  const lens = join(stubs.dir, 'lenses', 'lenses', 'journeylenschannel');
  const knowledge = existsSync(join(lens, 'KNOWLEDGE.md')) ? readFileSync(join(lens, 'KNOWLEDGE.md'), 'utf8') : '';
  const index = existsSync(join(lens, 'VIDEOS.md')) ? readFileSync(join(lens, 'VIDEOS.md'), 'utf8') : '';
  j.check('learn writes cited knowledge', knowledge.includes('[transcript:'), knowledge.slice(0, 120));
  j.check('learn indexes the source transcripts', rows.every(row => index.includes(`transcript.html?id=${row.id}`)), `${index.length} bytes`);
  j.check('learn installs the lens skill', existsSync(join(stubs.home, '.claude', 'skills', 'lens-journeylenschannel', 'SKILL.md')));
}

async function cliLens(j) {
  const channels = await json(j, '/api/channels');
  const channel = channels.find(item => item.name === 'Journey Lens Channel');
  const rows = (await json(j, '/api/transcripts')).filter(row => row.channel === 'Journey Lens Channel');
  const stubs = learnStubs(j, 'lens', rows[0].video_id, rows.map(row => row.id));
  const learned = await cli(j, ['learn', channel.name, '--max', '2', '--no-queue'], stubs.env);
  j.check('lens precondition learn succeeds', learned.code === 0, learned.stderr.trim().slice(0, 200));
  const local = await cli(j, ['lens', channel.name, 'buyer questions', '--no-publish'], stubs.env);
  j.check('lens --no-publish exits 0', local.code === 0, local.stderr.trim().slice(0, 200));
  const path = local.stdout.trim().split('\n').at(-1);
  j.check('lens prints a local HTML path', path?.endsWith('.html') && existsSync(path), path);
  const html = path && existsSync(path) ? readFileSync(path, 'utf8') : '';
  j.check('lens HTML carries a cited verdict', html.includes('class="verdict"') && html.includes('transcript.html?id='), html.slice(0, 120));
  const published = await cli(j, ['lens', channel.name, 'buyer questions'], stubs.env);
  j.check('lens publish exits 0', published.code === 0, published.stderr.trim().slice(0, 200));
  const url = published.stdout.trim().split('\n').at(-1);
  const match = /\/reports\/([a-f0-9]{12})$/.exec(url || '');
  j.check('lens print a public report link', Boolean(match), url);
  if (match) {
    j.check('published report is in the API', (await json(j, '/api/reports')).some(report => report.id === match[1]));
    await j.api(`/api/reports/${match[1]}`, { method: 'DELETE' });
  }
}

async function processPipeline(j) {
  const tools = pipelineTools(j, 'process', ['process.sh']);
  const articleUrl = `https://example.com/journey-process-${STAMP}`;
  const articleTitle = `Journey process article ${STAMP}`;
  const videoId = youtubeId('PROC');
  let articleId = 0;
  let retryId = 0;
  let audioId = 0;
  try {
    const processBat = readFileSync(join(ROOT, 'process.bat'), 'utf8');
    j.check('process.bat launches process.sh through Git Bash or WSL', processBat.includes('process.sh') && processBat.includes('bash.exe') && processBat.includes('wsl.exe'), 'process.bat wiring');
    tools.jina(articleTitle);
    const articleMark = devLogMark(j);
    const article = j.run('bash', [join(tools.dir, 'process.sh'), articleUrl], { cwd: tools.dir, env: tools.env, timeout: 180000 });
    await j.sleep(800);
    const articleLog = devLogSince(j, articleMark);
    articleId = Number((/Article #(\d+)/.exec(article.stdout) || [])[1] || 0);
    const row = articleId ? j.d1(`SELECT id, video_id, channel FROM transcripts WHERE id = ${articleId}`)[0] : null;
    j.check('process.sh finishes the article path', article.code === 0 && articleId > 0, `${article.code} ${article.stdout.trim().split('\n').slice(-2).join(' | ')}`);
    j.check('the article upload reaches the real local /api/transcribe handler', articleLog.includes('POST /api/transcribe 201'), articleLog.split('\n').filter(line => line.includes('/api/transcribe')).slice(-1).join(' | '));
    j.check('the article becomes a row in local D1', Boolean(row) && row.video_id.startsWith('article:'), row ? `${row.video_id} ${row.channel}` : 'no row');
    const body = articleId ? await j.api(`/api/transcript/${articleId}/content`) : { status: 0, text: '' };
    j.check('the article body reads back from local R2', body.status === 200 && body.text.includes(articleTitle), `HTTP ${body.status} ${body.text.length} bytes`);
    j.check('the analysis request reaches the real local analyze handler', articleLog.includes(`POST /api/transcripts/${articleId}/analyze`), articleLog.split('\n').filter(line => line.includes('/analyze')).slice(-1).join(' | '));
    j.check('process.sh summarizes the article through the real analyze handler and the fake AI', article.stdout.includes('Cloudflare summary complete'), article.stdout.trim().split('\n').filter(line => line.includes('summary') || line.includes('analysis')).slice(-1).join(' | '));
    j.check('process.sh never opened a browser', !article.stdout.includes('Opening http'));

    const audioMark = devLogMark(j);
    const audio = j.run('bash', [join(tools.dir, 'process.sh'), `https://www.youtube.com/watch?v=${videoId}`], {
      cwd: tools.dir,
      env: { ...tools.env, REQUIRE_ANALYZE: '1' },
      timeout: 180000,
    });
    await j.sleep(800);
    const audioLog = devLogSince(j, audioMark);
    audioId = Number((/Transcript #(\d+)/.exec(audio.stdout) || [])[1] || 0);
    const transcribed = /Transcribing audio with Cloudflare AI, buffer size: \d+/.test(audioLog);
    const accepted = audio.code === 0 && audio.stdout.includes('Phase 1 complete');
    j.check('process.sh extracts the audio before uploading', audio.stdout.includes('Audio extracted'), audio.stdout.trim().split('\n').slice(0, 3).join(' | '));
    j.check('the audio upload reaches the real local /api/transcribe handler', transcribed && audioLog.includes(`Video ID: ${videoId}`), audioLog.split('\n').filter(line => line.includes('Video ID') || line.includes('buffer size')).join(' | '));
    j.check('the real handler accepts the audio and writes a transcript', accepted && audioId > 0, accepted ? 'accepted, transcript written' : audio.stdout.trim().split('\n').filter(line => line.includes('ERROR')).slice(-1).join(' | '));
    j.check('the outside network is faked only for Jina Reader', outsideOnly(j, tools.calls()), tools.calls().slice(0, 3).join(' | '));

    const retryUrl = `https://example.com/journey-process-retry-${STAMP}`;
    const retryTitle = `Journey process retry ${STAMP}`;
    tools.jina(retryTitle, '[[verify:slow-summary]] ');
    const retryMark = devLogMark(j);
    const retry = j.run('bash', [join(tools.dir, 'process.sh'), retryUrl], {
      cwd: tools.dir,
      env: { ...tools.env, ANALYZE_MAX_TIME: '1', ANALYZE_RETRY_DELAY: '4' },
      timeout: 180000,
    });
    await j.sleep(800);
    const retryLog = devLogSince(j, retryMark);
    retryId = Number((/Article #(\d+)/.exec(retry.stdout) || [])[1] || 0);
    const attempts = retryLog.split('\n').filter(line => line.includes(`/api/transcripts/${retryId}/analyze`)).length;
    const retryBody = retryId ? await j.api(`/api/transcript/${retryId}/content`) : { status: 0, text: '' };
    j.check('process.sh survives an analyze call that times out on the client', retry.code === 0 && retry.stderr.includes('Analyze attempt 1/3 failed'), retry.stderr.trim().split('\n').slice(-2).join(' | '));
    j.check('the retry finds the server-written summary and does not analyze twice', attempts === 1 && /^## TL;DR$/m.test(retryBody.text), `${attempts} analyze request(s), HTTP ${retryBody.status}`);
    j.check('process.sh reports the recovered summary', retry.stdout.includes('Cloudflare analysis had already finished on the server'), retry.stdout.trim().split('\n').filter(line => line.includes('Cloudflare')).join(' | '));
  } finally {
    await removeTranscript(j, articleId);
    await removeTranscript(j, retryId);
    await removeTranscript(j, audioId);
  }
}

async function summaryRepair(j) {
  const title = `Journey repair ${STAMP}`;
  let id = 0;
  try {
    const created = await j.api('/api/transcribe', {
      method: 'POST',
      body: { url: `https://example.com/journey-repair-${STAMP}`, markdown_content: rawMarkdown(title) },
    });
    id = created.json?.data?.id || 0;
    j.check('a transcript lands with its raw article body', created.status === 201 && id > 0, `HTTP ${created.status}, id ${id}`);
    const before = id ? await j.api(`/api/transcript/${id}/content`) : { status: 0, text: '' };
    j.check('its stored body carries no TL;DR yet', before.status === 200 && !/^## TL;DR$/m.test(before.text), `${before.text.length} bytes`);

    const mark = devLogMark(j);
    const scheduled = await j.api('/__scheduled?cron=23+4+*+*+*');
    j.check('the daily schedule runs the repair handler on the local Worker', scheduled.status === 200, scheduled.text.trim().slice(0, 120));
    const after = id ? await j.api(`/api/transcript/${id}/content`) : { status: 0, text: '' };
    j.check('the repair writes the missing summary', after.status === 200 && /^## TL;DR$/m.test(after.text), `${after.text.length} bytes`);
    const row = id ? await j.api(`/api/transcripts/${id}`) : { json: null };
    j.check('the repair updates the row the user opens', Boolean(row.json?.data?.category), row.json?.data?.category || 'no category');
    const log = devLogSince(j, mark);
    j.check('the repair run reports its bounded work', /Summary repair: \d+ repaired, \d+ failed, \d+ recent transcripts scanned/.test(log), log.split('\n').filter(line => line.includes('Summary repair')).join(' | '));
  } finally {
    await removeTranscript(j, id);
  }
}

async function backfill(j) {
  const title = `Journey backfill ${STAMP}`;
  let id = 0;
  try {
    const created = await j.api('/api/transcribe', {
      method: 'POST',
      body: { url: `https://example.com/journey-backfill-${STAMP}`, markdown_content: rawMarkdown(title) },
    });
    id = created.json?.data?.id || 0;
    j.check('a raw transcript is written through the API', created.status === 201 && id > 0, `HTTP ${created.status}, id ${id}`);
    const before = id ? await j.api(`/api/transcript/${id}/content`) : { status: 0, text: '' };
    j.check('the stored body carries no TL;DR yet', before.status === 200 && !/^## TL;DR$/m.test(before.text), `${before.text.length} bytes`);

    const dir = stub(j, 'backfill');
    mkdirSync(join(dir, 'lib'), { recursive: true });
    copyFileSync(join(ROOT, 'lib', 'cf_access.sh'), join(dir, 'lib', 'cf_access.sh'));
    const host = 'https://chromescribe-dashboard.ancient-glitter-9ac9.workers.dev';
    const names = ['backfill_summaries.sh', 'backfill_summarize.sh', 'backfill_classify.sh', 'refine_category.sh'];
    for (const name of names) {
      writeFileSync(join(dir, name), readFileSync(join(ROOT, name), 'utf8').split(host).join(j.base));
    }
    const env = cliEnv(j);

    const summaries = j.run('bash', [join(dir, 'backfill_summaries.sh'), String(id)], { env });
    j.check('backfill_summaries.sh fills the missing summary', summaries.code === 0 && summaries.stdout.includes('Done. Failed: 0'), summaries.stdout.trim().split('\n').slice(-1)[0] || summaries.stderr.trim().slice(0, 120));
    const summarized = id ? await j.api(`/api/transcript/${id}/content`) : { status: 0, text: '' };
    j.check('backfill_summaries.sh writes the TL;DR through the real handler', summarized.status === 200 && /^## TL;DR$/m.test(summarized.text), `${summarized.text.length} bytes`);

    const summarize = j.run('bash', [join(dir, 'backfill_summarize.sh'), String(id)], { env });
    j.check('backfill_summarize.sh reports one successful id', summarize.code === 0 && summarize.stdout.includes('Done. 1 ok, 0 failed, 1 total.'), summarize.stdout.trim().split('\n').slice(-1)[0] || summarize.stderr.trim().slice(0, 120));

    const classify = j.run('bash', [join(dir, 'backfill_classify.sh')], { env });
    const classified = id ? await j.api(`/api/transcripts/${id}`) : { json: null };
    j.check('backfill_classify.sh classifies the uncategorised row', classify.code === 0 && classify.stdout.includes('Done. Failed: 0'), classify.stdout.trim().split('\n').slice(-1)[0] || classify.stderr.trim().slice(0, 120));
    j.check('backfill_classify.sh writes the category in D1', classified.json?.data?.category === 'Journey Verification', classified.json?.data?.category || 'no category');

    const refine = j.run('bash', [join(dir, 'refine_category.sh'), 'Journey Verification'], { env });
    const refined = id ? await j.api(`/api/transcripts/${id}`) : { json: null };
    j.check('refine_category.sh reclassifies away from the source category', refine.code === 0 && refine.stdout.includes('Done. Failed: 0'), refine.stdout.trim().split('\n').slice(-1)[0] || refine.stderr.trim().slice(0, 120));
    j.check('refine_category.sh excludes the source category', refined.json?.data?.category === 'Local Verification', refined.json?.data?.category || 'no category');

    const dry = j.run('bash', [join(dir, 'refine_category.sh'), 'Local Verification', '--dry-run'], { env });
    j.check('refine_category.sh --dry-run reports the count and stops', dry.code === 0 && /Found \d+ transcripts in category 'Local Verification'/.test(dry.stdout) && !dry.stdout.includes('Refining #'), dry.stdout.trim().replace(/\s+/g, ' ').slice(0, 140));

    const proofFile = join(j.proofDir, 'backfill.json');
    writeFileSync(proofFile, JSON.stringify({ id, summaries: summaries.stdout.trim(), summarize: summarize.stdout.trim(), classify: classify.stdout.trim(), refine: refine.stdout.trim(), dry_run: dry.stdout.trim() }, null, 2));
    j.proof.push(proofFile);
  } finally {
    if (id) await removeTranscript(j, id);
  }
}

async function summaries(j) {
  const title = `Journey summary ${STAMP}`;
  const badTitle = `Journey bad summary ${STAMP}`;
  let good = null;
  let bad = null;
  const rawArticle = async (name, markdown) => {
    const created = await j.api('/api/transcribe', {
      method: 'POST',
      body: { url: `https://example.com/${encodeURIComponent(name)}-${STAMP}`, markdown_content: markdown },
    });
    j.check('scratch raw article is written', created.status === 201 && created.json?.data?.id > 0, `HTTP ${created.status} ${created.text.slice(0, 120)}`);
    return created.json.data;
  };
  try {
    await j.api(FAKE_AI_LOG, { method: 'DELETE' });
    good = await rawArticle(title, rawMarkdown(title));
    const before = await j.api(`/api/transcript/${good.id}/content`);
    j.check('raw body carries no TL;DR before analysis', before.status === 200 && !/^## TL;DR$/m.test(before.text), `HTTP ${before.status} ${before.text.length} bytes`);
    const page = await j.open(`/transcript.html?id=${good.id}`);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#articleReader')).display !== 'none');
    j.check('raw article shows the Summarize banner', await page.locator('.summarize-banner').isVisible() && (await page.textContent('.summarize-banner')).includes('Not summarized yet'), (await page.textContent('.summarize-banner')).trim().slice(0, 120));
    j.check('raw article page reports No summary yet', (await page.textContent('#mobileSummary')).includes('No summary yet.'), (await page.textContent('#mobileSummary')).trim().slice(0, 100));
    await j.shot('summary-before');

    const analyzed = await j.api(`/api/transcripts/${good.id}/analyze`, { method: 'POST' });
    j.check('analyze returns the summary and classification', analyzed.status === 200 && analyzed.json?.data?.summarized === true && analyzed.json?.data?.classified === true && analyzed.json?.data?.category === 'Journey Verification' && Array.isArray(analyzed.json?.data?.tags) && analyzed.json.data.tags.length > 0, `HTTP ${analyzed.status} ${analyzed.text.slice(0, 180)}`);
    const content = await j.api(`/api/transcript/${good.id}/content`);
    const headings = [...content.text.matchAll(/^## (.+)$/gm)].map(match => match[1].trim());
    j.check('analyze writes the three summary sections in order', content.status === 200 && JSON.stringify(headings.slice(0, 3)) === JSON.stringify(['TL;DR', 'Summary', 'Talking Points']), headings.join(', '));
    j.check('analyze preserves the source and full article body', content.text.includes('**Source:**') && content.text.includes('## Full Article') && content.text.includes('<details>'), `${content.text.length} bytes`);
    const words = content.text.split(/\s+/).filter(word => word.length > 0).length;
    const row = j.d1(`SELECT word_count, category, tags FROM transcripts WHERE id = ${Number(good.id)}`)[0];
    j.check('analyze updates word count, category and tags in D1', row?.word_count === words && row?.category === 'Journey Verification' && JSON.parse(row?.tags || '[]').length > 0, JSON.stringify({ word_count: row?.word_count, expected: words, category: row?.category, tags: row?.tags }));
    const calls = (await j.api(FAKE_AI_LOG)).json?.calls || [];
    j.check('analyze calls Gemma once for summarization and once for classification', calls.length === 2 && calls.every(call => call.model === ANALYSIS_MODEL) && new Set(calls.map(call => call.task)).size === 2, JSON.stringify(calls));

    const reclassified = await j.api(`/api/transcripts/${good.id}/classify`, { method: 'POST', body: { exclude_category: 'Journey Verification' } });
    const rowAfter = j.d1(`SELECT category, tags FROM transcripts WHERE id = ${Number(good.id)}`)[0];
    j.check('classify honors exclude_category and updates D1', reclassified.status === 200 && reclassified.json?.data?.classified === true && reclassified.json?.data?.category === 'Local Verification' && rowAfter?.category === 'Local Verification', `HTTP ${reclassified.status} ${rowAfter?.category}`);

    const pageAfter = await j.open(`/transcript.html?id=${good.id}`);
    await pageAfter.waitForFunction(() => getComputedStyle(document.querySelector('#articleReader')).display !== 'none');
    j.check('summarized page renders the TL;DR and category', (await pageAfter.locator('#articleReader').textContent()).includes('local verification fake') && (await pageAfter.textContent('#videoTags')).includes('Local Verification'), (await pageAfter.textContent('#videoTags')).trim());
    await j.shot('summary-after');

    await j.api(FAKE_AI_LOG, { method: 'DELETE' });
    const badBody = rawMarkdown(badTitle).replace('## Full Article\n\n', '## Full Article\n\n[[verify:bad-summary]] ');
    bad = await rawArticle(badTitle, badBody);
    const badBefore = await j.api(`/api/transcript/${bad.id}/content`);
    const rejected = await j.api(`/api/transcripts/${bad.id}/analyze`, { method: 'POST' });
    j.check('incomplete model output is rejected with 502', rejected.status === 502 && rejected.json?.success === false, `HTTP ${rejected.status} ${rejected.text.slice(0, 140)}`);
    const badAfter = await j.api(`/api/transcript/${bad.id}/content`);
    j.check('rejected summary leaves the stored body unchanged', badAfter.status === 200 && badAfter.text === badBefore.text && !/^## TL;DR$/m.test(badAfter.text), `${badAfter.text.length} bytes`);
    const badCalls = (await j.api(FAKE_AI_LOG)).json?.calls || [];
    j.check('a rejected summary is retried once before failing', badCalls.filter(call => call.model === ANALYSIS_MODEL).length === 2, JSON.stringify(badCalls));
    const missing = await j.api('/api/transcripts/999999/analyze', { method: 'POST' });
    j.check('analyze on an unknown transcript returns 404', missing.status === 404, `HTTP ${missing.status}`);

    const proofFile = join(j.proofDir, 'summaries.json');
    writeFileSync(proofFile, JSON.stringify({ good, bad, headings, word_count: words, calls, bad_calls: badCalls }, null, 2));
    j.proof.push(proofFile);
  } finally {
    if (good?.id) await removeTranscript(j, good.id);
    if (bad?.id) await removeTranscript(j, bad.id);
    await j.api(FAKE_AI_LOG, { method: 'DELETE' }).catch(() => {});
  }
}

async function queueDrain(j) {
  const tools = pipelineTools(j, 'queue-drain', ['queue.sh', 'process.sh', 'monitor.sh']);
  const env = { ...tools.env, MONITOR_SH: join(tools.dir, 'monitor.sh'), QUEUE_LOCK_FILE: join(tools.dir, 'queue.lock') };
  const freshUrl = `https://example.com/journey-drain-${STAMP}`;
  const freshTitle = `Journey drain article ${STAMP}`;
  const settledUrl = `https://example.com/journey-drain-settled-${STAMP}`;
  const settledTitle = `Journey drain settled article ${STAMP}`;
  const created = [];
  const transcripts = [];
  let drained = [];
  const floor = j.d1('SELECT COALESCE(MAX(id), 0) AS n FROM transcripts')[0].n;
  try {
    const fresh = await json(j, '/api/queue', { method: 'POST', body: { url: freshUrl } });
    created.push(fresh.id);
    const settled = await json(j, '/api/queue', { method: 'POST', body: { url: settledUrl } });
    created.push(settled.id);
    const existing = await json(j, '/api/transcribe', { method: 'POST', body: { url: settledUrl, markdown_content: markdown(settledTitle) } });
    transcripts.push(existing.id);
    j.check('the queue holds two waiting article rows before the drain', fresh.id > 0 && settled.id > 0, `rows ${fresh.id} and ${settled.id}`);

    tools.jina(freshTitle);
    const articleMark = devLogMark(j);
    const run = j.run('bash', [join(tools.dir, 'queue.sh')], { cwd: tools.dir, env: { ...env, QUEUE_PLATFORMS: 'article' }, timeout: 240000 });
    await j.sleep(800);
    const articleLog = devLogSince(j, articleMark);
    const rows = await json(j, '/api/queue/all?limit=1000');
    const freshRow = rows.find(row => row.id === fresh.id) || {};
    const settledRow = rows.find(row => row.id === settled.id) || {};
    const written = j.d1(`SELECT id, video_id FROM transcripts WHERE title = '${freshTitle}'`);
    transcripts.push(...written.map(row => row.id));
    j.check('queue.sh claims both rows through the real API before work', freshRow.attempts >= 1 && settledRow.attempts >= 1 && Boolean(freshRow.started_at) && Boolean(settledRow.started_at), `attempts ${freshRow.attempts} and ${settledRow.attempts}`);
    j.check('queue.sh runs the real process.sh for the article rows', run.stdout.includes('Uploading raw article to dashboard'), run.stdout.trim().split('\n').slice(-2).join(' | '));
    j.check('the row whose transcript exists ends done', settledRow.status === 'done' && run.stdout.includes('Already transcribed'), `${settledRow.status} ${settledRow.error || ''}`.trim());
    j.check('the fresh row writes a transcript through the real /api/transcribe handler', written.length === 1 && articleLog.includes('POST /api/transcribe 201'), written.map(row => row.video_id).join(' | '));
    j.check('the fresh row is no longer waiting', freshRow.status !== 'pending' && Boolean(freshRow.finished_at), `${freshRow.status} ${freshRow.error || ''}`.trim());
    j.check('the fresh row ends done', freshRow.status === 'done', `${freshRow.status}: ${(freshRow.error || '').slice(0, 120)}`);

    const waiting = await json(j, '/api/queue?platforms=youtube');
    drained = waiting;
    j.check('the queue holds waiting video rows for the hand-off', waiting.length > 0, `${waiting.length} waiting`);
    const videoMark = devLogMark(j);
    const handoff = j.run('bash', [join(tools.dir, 'queue.sh')], { cwd: tools.dir, env: { ...env, QUEUE_PLATFORMS: 'youtube' }, timeout: 240000 });
    await j.sleep(800);
    const videoLog = devLogSince(j, videoMark);
    const after = await json(j, '/api/queue/all?limit=1000');
    const first = waiting[0] || {};
    const videoRow = after.find(row => row.id === first.id) || {};
    j.check('queue.sh hands the waiting video to the real monitor.sh', handoff.stdout.includes(`Force mode: processing video ${first.video_id}`), handoff.stdout.trim().split('\n').find(line => line.includes('Force mode')) || 'no hand-off');
    j.check('the hand-off uploads the audio to the real local handler', videoLog.includes(`Video ID: ${first.video_id}`) && /Transcribing audio with Cloudflare AI, buffer size: \d+/.test(videoLog), videoLog.split('\n').filter(line => line.includes('Video ID') || line.includes('buffer size')).slice(-2).join(' | '));
    j.check('the drained video row leaves the waiting state', videoRow.status !== 'pending' && videoRow.attempts >= 1, `${videoRow.status} attempts ${videoRow.attempts}`);
    j.check('the drained video row ends done', videoRow.status === 'done', `${videoRow.status}: ${(videoRow.error || '').slice(0, 120)}`);
    j.check('every call the scripts made went to the local instance or a faked outside host', outsideOnly(j, tools.calls()), tools.calls().filter(url => !url.startsWith(j.base)).join(' | '));
  } finally {
    for (const id of created) await j.api(`/api/queue/${id}`, { method: 'DELETE' }).catch(() => {});
    for (const id of transcripts) await removeTranscript(j, id);
    const videos = drained.map(row => `'${row.video_id}'`).join(',');
    if (videos) {
      for (const row of j.d1(`SELECT id FROM transcripts WHERE id > ${floor} AND video_id IN (${videos})`)) await removeTranscript(j, row.id);
    }
    for (const row of drained) {
      const failed = await j.api(`/api/queue/${row.id}`, { method: 'PUT', body: { status: 'failed', error: 'Journey cleanup' } });
      const pending = await j.api(`/api/queue/${row.id}`, { method: 'PUT', body: { status: 'pending' } });
      if (failed.status !== 200 || pending.status !== 200) throw new Error(`Could not restore queue row ${row.id}: HTTP ${failed.status}/${pending.status}`);
    }
  }
}

async function monitor(j) {
  const dir = stub(j, 'monitor');
  mkdirSync(join(dir, 'lib'), { recursive: true });
  writeFileSync(join(dir, 'monitor.sh'), readFileSync(join(ROOT, 'monitor.sh')));
  writeFileSync(join(dir, 'lib', 'cf_access.sh'), readFileSync(join(ROOT, 'lib', 'cf_access.sh')));
  writeFileSync(join(dir, 'lib', 'analyze.sh'), readFileSync(join(ROOT, 'lib', 'analyze.sh')));
  writeFileSync(join(dir, 'channels.txt'), 'UC00000000000000000000 # fallback\n');
  const log = join(dir, 'curl.log');
  writeFileSync(log, '');
  curlStub(dir, log, `  *analyze*) printf '%s' '{"success":true,"data":{"summarized":true,"word_count":900,"category":"Health"}}';;
  *transcribe*) printf '%s' '{"success":true,"data":{"id":42,"title":"Journey monitor video"}}';;
  `);;
  writeStub(dir, 'yt-dlp', `#!/bin/bash
file=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) file="$2"; shift 2;;
    *) shift;;
  esac
done
printf 'audio' > "$file"
`);
  writeStub(dir, 'ffmpeg', '#!/bin/bash\nexit 0\n');
  const video = 'MONITOR0001';
  mkdirSync(join(dir, 'home'), { recursive: true });
  const env = { HOME: join(dir, 'home'), PATH: join(dir, 'bin') + ':' + process.env.PATH, CF_ACCESS_CLIENT_ID: 'verify-id', CF_ACCESS_CLIENT_SECRET: 'verify-secret', CHROMESCRIBE_TELEGRAM: '0' };
  const result = j.run('bash', [join(dir, 'monitor.sh'), '--force', video, 'Journey monitor video'], { cwd: dir, env });
  const calls = existsSync(log) ? readFileSync(log, 'utf8') : '';
  const processed = existsSync(join(dir, '.processed_videos')) ? readFileSync(join(dir, '.processed_videos'), 'utf8') : '';
  j.check('monitor.sh exits 0', result.code === 0, result.stderr.trim().slice(0, 120));
  j.check('monitor.sh transcribes the forced video', calls.includes('/api/transcribe') && result.stdout.includes('Transcribed and uploaded as #42'), result.stdout.includes('#42') ? 'uploaded as #42' : result.stdout.trim().split('\n').slice(-2).join(' | '));
  j.check('monitor.sh reports hosted analysis', result.stdout.includes('Analysis complete (word_count=900, category=Health)'), result.stdout.trim().split('\n').filter(line => line.includes('Analysis')).join(' | '));
  j.check('monitor.sh records the video as processed', processed.includes(video), processed.trim());
  j.check('monitor.sh sends no Telegram message by default', !calls.includes('api.telegram.org'));

  const telegram = j.run('bash', [join(dir, 'monitor.sh'), '--force', 'MONITOR0002', 'Journey monitor telegram video'], {
    cwd: dir,
    env: { ...env, CHROMESCRIBE_TELEGRAM: '1', TELEGRAM_TINYDICTATION_BOT_TOKEN: 'verify-token' },
  });
  const telegramCalls = existsSync(log) ? readFileSync(log, 'utf8') : '';
  j.check('monitor.sh sends Telegram only when enabled', telegram.code === 0 && telegram.stdout.includes('Telegram sent') && telegramCalls.includes('api.telegram.org'), telegram.stdout.trim().split('\n').filter(line => line.includes('Telegram')).join(' | '));

  const poll = stub(j, 'monitor-poll');
  mkdirSync(join(poll, 'lib'), { recursive: true });
  mkdirSync(join(poll, 'home'), { recursive: true });
  writeFileSync(join(poll, 'monitor.sh'), readFileSync(join(ROOT, 'monitor.sh')));
  writeFileSync(join(poll, 'lib', 'cf_access.sh'), readFileSync(join(ROOT, 'lib', 'cf_access.sh')));
  writeFileSync(join(poll, 'lib', 'analyze.sh'), readFileSync(join(ROOT, 'lib', 'analyze.sh')));
  writeFileSync(join(poll, 'channels.txt'), '');
  const channels = (await j.api('/api/channels')).json?.data || [];
  const youtube = channels.find(channel => channel.platform === 'youtube' && !channel.paused);
  const tiktok = channels.filter(channel => channel.platform === 'tiktok' && !channel.paused);
  const pollVideo = youtubeId('POLL');
  const pollTitle = `Journey poll video ${STAMP}`;
  let pollId = 0;
  try {
    if (!youtube) {
      j.check('an active YouTube channel exists for the polling run', false, 'no active YouTube channel in the seed');
    } else {
      for (const channel of tiktok) {
        const paused = await j.api(`/api/channels/${encodeURIComponent(channel.id)}`, { method: 'PATCH', body: { paused: true } });
        if (paused.status !== 200) throw new Error(`Could not pause ${channel.id}: HTTP ${paused.status}`);
      }
      writeFileSync(join(poll, 'lib', 'youtube_feed.py'), `import sys\nif sys.argv[1] == ${JSON.stringify(youtube.id)}:\n    print(${JSON.stringify(`${pollVideo}\t${pollTitle}`)})\n`);
      writeStub(poll, 'yt-dlp', `#!/bin/bash
file=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) file="$2"; shift 2;;
    *) shift;;
  esac
done
printf 'audio' > "$file"
`);
      writeStub(poll, 'curl', `#!/bin/bash
case "$*" in
  *youtube.com/shorts/*) printf '404'; exit 0;;
esac
exec ${JSON.stringify(REAL_CURL)} "$@"
`);
      const mark = devLogMark(j);
      const polled = j.run('bash', [join(poll, 'monitor.sh')], {
        cwd: poll,
        env: {
          HOME: join(poll, 'home'),
          PATH: join(poll, 'bin') + ':' + process.env.PATH,
          CHROMESCRIBE_API: j.base,
          CF_ACCESS_CLIENT_ID: 'verify-id',
          CF_ACCESS_CLIENT_SECRET: 'verify-secret',
          CHROMESCRIBE_TELEGRAM: '0',
        },
        timeout: 240000,
      });
      await j.sleep(800);
      const workerLog = devLogSince(j, mark);
      const row = j.d1(`SELECT id FROM transcripts WHERE video_id = '${pollVideo}'`)[0];
      pollId = row?.id || 0;
      const pollProcessed = existsSync(join(poll, '.processed_videos')) ? readFileSync(join(poll, '.processed_videos'), 'utf8') : '';
      j.check('monitor.sh polls the active channels from the real API', polled.code === 0 && workerLog.includes('GET /api/channels 200'), `${polled.code} ${workerLog.split('\n').filter(line => line.includes('GET /api/channels')).slice(-1).join(' | ')}`);
      j.check('the polling run processes the stubbed new upload only', polled.stdout.includes(`Checking channel: ${youtube.id}`) && polled.stdout.includes('Done. Processed 1 new video(s) today.'), polled.stdout.trim().split('\n').slice(-2).join(' | '));
      j.check('the polled video is transcribed and analyzed through the real handlers', Boolean(pollId) && polled.stdout.includes(`Transcribed and uploaded as #${pollId}`) && polled.stdout.includes('Analysis complete'), polled.stdout.trim().split('\n').filter(line => line.includes('Transcribed and uploaded') || line.includes('Analysis complete')).join(' | '));
      const body = pollId ? await j.api(`/api/transcript/${pollId}/content`) : { status: 0, text: '' };
      j.check('the polled transcript carries the summary', body.status === 200 && /^## TL;DR$/m.test(body.text), `HTTP ${body.status} ${body.text.length} bytes`);
      j.check('the polling run records the video and sends no Telegram message', pollProcessed.includes(pollVideo) && !workerLog.includes('api.telegram.org'), pollProcessed.trim());
    }
  } finally {
    for (const channel of tiktok) {
      await j.api(`/api/channels/${encodeURIComponent(channel.id)}`, { method: 'PATCH', body: { paused: false } });
    }
    if (pollId) await removeTranscript(j, pollId);
  }
}

async function channelBackfill(j) {
  const stale = join(j.proofDir, 'stub', 'channel-backfill');
  rmSync(stale, { recursive: true, force: true });
  const tools = pipelineTools(j, 'channel-backfill', ['monitor.sh']);
  writeFileSync(join(tools.dir, 'backfill_jimmyreilly.sh'), readFileSync(join(ROOT, 'backfill_jimmyreilly.sh'), 'utf8')
    .split('https://chromescribe-dashboard.ancient-glitter-9ac9.workers.dev').join(j.base));
  const existing = j.d1('SELECT video_id FROM transcripts ORDER BY created_at ASC, id ASC LIMIT 1')[0].video_id;
  const fresh = youtubeId('NEW');
  writeStub(tools.dir, 'yt-dlp', `#!/bin/bash
if printf '%s' "$*" | grep -q -- '--flat-playlist'; then
  printf '%s\\t%s\\n' ${JSON.stringify(existing)} 'Journey existing video'
  printf '%s\\t%s\\n' ${JSON.stringify(fresh)} 'Journey fresh video'
  exit 0
fi
file=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) file="$2"; shift 2;;
    *) shift;;
  esac
done
ffmpeg -hide_banner -loglevel error -f lavfi -i sine=frequency=440:duration=10 -c:a aac -b:a 64k -f mp4 -y "\${file//%(ext)s/m4a}"
`);
  const env = { ...tools.env, CHROMESCRIBE_TELEGRAM: '0' };
  const transcripts = [];
  try {
    const existingRow = (await j.api(`/api/transcripts?video_id=${encodeURIComponent(existing)}`)).json?.data?.[0];
    j.check('the oldest seeded video is already in the library', Boolean(existingRow?.id), `${existing} -> id ${existingRow?.id || 'missing'}`);

    const mark = devLogMark(j);
    const run = j.run('bash', [join(tools.dir, 'backfill_jimmyreilly.sh')], { cwd: tools.dir, env, timeout: 240000 });
    await j.sleep(800);
    const runLog = existsSync(join(tools.dir, 'backfill_jimmyreilly.log')) ? readFileSync(join(tools.dir, 'backfill_jimmyreilly.log'), 'utf8') : '';
    const processed = existsSync(join(tools.dir, '.processed_videos')) ? readFileSync(join(tools.dir, '.processed_videos'), 'utf8') : '';
    const workerLog = devLogSince(j, mark);
    const freshRow = j.d1(`SELECT id, title FROM transcripts WHERE video_id = '${fresh}'`)[0];
    if (freshRow?.id) transcripts.push(freshRow.id);
    j.check('the backfill enumerates the channel list', run.code === 0 && run.stdout.includes('Enumerated 2 videos'), `${run.code} ${run.stdout.trim().split('\n')[0] || run.stderr.trim().slice(0, 120)}`);
    j.check('an already transcribed video is skipped', run.stdout.includes(`SKIP (already in dashboard): ${existing}`), run.stdout.trim().split('\n').find(line => line.includes('SKIP')) || 'no skip line');
    j.check('a missing video runs the real monitor.sh', run.stdout.includes(`PROCESS: ${fresh}`) && runLog.includes(`Force mode: processing video ${fresh}`), runLog.split('\n').find(line => line.includes('Force mode')) || 'no force line');
    j.check('the fresh video is transcribed and analyzed', runLog.includes('Transcribed and uploaded as #') && runLog.includes('Analysis complete'), runLog.split('\n').filter(line => line.includes('Transcribed and uploaded') || line.includes('Analysis complete')).join(' | ').slice(0, 200));
    j.check('the backfill reports its final counts', run.stdout.includes('=== backfill end: 1 ok, 1 skip, 0 fail of 2 ==='), run.stdout.trim().split('\n').slice(-1)[0]);
    j.check('the fresh transcript is written through the real handlers', Boolean(freshRow?.id) && workerLog.includes('POST /api/transcribe 201') && workerLog.includes(`POST /api/transcripts/${freshRow?.id}/analyze`), `id ${freshRow?.id}, ${workerLog.split('\n').filter(line => line.includes('transcribe') || line.includes('analyze')).slice(-2).join(' | ')}`);
    const body = freshRow?.id ? await j.api(`/api/transcript/${freshRow.id}/content`) : { status: 0, text: '' };
    j.check('the fresh transcript carries the summary', body.status === 200 && /^## TL;DR$/m.test(body.text), `HTTP ${body.status} ${body.text.length} bytes`);
    j.check('both ids are recorded as processed', processed.includes(existing) && processed.includes(fresh), processed.trim().split('\n').join(', '));
    j.check('the run sends no Telegram message', !runLog.includes('Telegram sent'), runLog.includes('Telegram') ? runLog.split('\n').filter(line => line.includes('Telegram')).join(' | ') : 'no Telegram line');
    const proofFile = join(j.proofDir, 'channel-backfill.json');
    writeFileSync(proofFile, JSON.stringify({ existing, fresh, row: freshRow, stdout: run.stdout.trim(), log: runLog.trim(), processed: processed.trim() }, null, 2));
    j.proof.push(proofFile);
  } finally {
    for (const id of transcripts) await removeTranscript(j, id);
    for (const row of j.d1(`SELECT id FROM transcripts WHERE video_id = '${fresh}'`)) await removeTranscript(j, row.id);
  }
}

async function addChannel(j) {
  const dir = join(j.proofDir, 'stub', 'add-channel');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  copyFileSync(join(ROOT, 'add_channel.sh'), join(dir, 'add_channel.sh'));
  const run = args => j.run('bash', [join(dir, 'add_channel.sh'), ...args]);
  const file = join(dir, 'channels.txt');
  const read = () => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  const youtube = 'UCjourneyaddchannel000';
  const added = run([youtube, '@journey', 'Journey Channel']);
  const youtubeLine = `${youtube} # @journey (Journey Channel)`;
  j.check('add_channel.sh adds a YouTube channel', added.code === 0 && added.stdout.includes(`Added: ${youtube}`), added.stdout.trim() || added.stderr.trim().slice(0, 120));
  j.check('the YouTube id is written to channels.txt', read().split('\n').includes(youtubeLine), read().trim().split('\n').slice(-1)[0] || 'no channels.txt');

  const duplicate = run([youtube, '@journey', 'Journey Channel']);
  j.check('a repeated id is refused without a second line', duplicate.code === 0 && duplicate.stdout.includes('Already watching') && read().split('\n').filter(line => line.startsWith(youtube)).length === 1, duplicate.stdout.trim() || duplicate.stderr.trim().slice(0, 120));

  const tiktok = run(['https://www.tiktok.com/@journeylens']);
  j.check('add_channel.sh adds a TikTok profile', tiktok.code === 0 && tiktok.stdout.includes('Added: tiktok:@journeylens'), tiktok.stdout.trim() || tiktok.stderr.trim().slice(0, 120));
  j.check('the TikTok row carries a handle and the backlog note', read().split('\n').includes('tiktok:@journeylens # @journeylens') && tiktok.stdout.includes('seeds the current backlog'), tiktok.stdout.trim().replace(/\s+/g, ' ').slice(0, 140));

  const refused = run(['not-a-channel']);
  j.check('add_channel.sh refuses an unsupported value', refused.code === 1 && refused.stdout.includes('Not a channel id'), `${refused.code} ${refused.stdout.trim()}`);

  const batch = readFileSync(join(ROOT, 'add_channel.bat'), 'utf8');
  j.check('add_channel.bat runs the bash script and names the WSL fallback', batch.includes('add_channel.sh') && batch.includes('wsl.exe'), 'add_channel.bat wiring');

  const proofFile = join(j.proofDir, 'add-channel.json');
  writeFileSync(proofFile, JSON.stringify({ youtube: added.stdout.trim(), duplicate: duplicate.stdout.trim(), tiktok: tiktok.stdout.trim(), refused: refused.stdout.trim(), exit_codes: [added.code, duplicate.code, tiktok.code, refused.code], channels: read().trim().split('\n') }, null, 2));
  j.proof.push(proofFile);
}

function extensionWorker(j, background, transcripts) {
  const opened = [];
  const queued = [];
  let listener = null;
  let contextListener = null;
  let settle = null;
  const chrome = {
    action: { onClicked: { addListener: fn => { listener = fn; } }, setBadgeText() {}, setTitle() {} },
    runtime: { onInstalled: { addListener() {} }, onStartup: { addListener() {} }, onMessage: { addListener() {} } },
    contextMenus: { create() {}, onClicked: { addListener: fn => { contextListener = fn; } } },
    storage: { local: { get: async fallback => fallback, set: async () => {} } },
    tabs: { create: options => { opened.push(options.url); if (settle) { const done = settle; settle = null; done(options.url); } } },
    alarms: { get() {}, create() {}, onAlarm: { addListener() {} } },
  };
  runInNewContext(background, {
    importScripts() {},
    chrome,
    console,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    fetch: async (url, options = {}) => {
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        const response = await j.api(new URL(url).pathname, { method: 'POST', body });
        const payload = JSON.parse(response.text);
        queued.push({ url: body.url, status: response.status, id: payload.data?.id });
        return { ok: response.status === 200, status: response.status, json: async () => payload };
      }
      return { ok: true, json: async () => ({ data: String(url).includes('/api/transcripts') ? transcripts : [] }) };
    },
  }, { filename: 'background.js' });
  return {
    opened,
    queued,
    click: tab => new Promise((resolve, reject) => {
      if (!listener) return reject(new Error('background.js registered no action click listener'));
      settle = resolve;
      try { listener(tab); } catch (error) { reject(error); }
    }),
    context: (info, tab) => new Promise((resolve, reject) => {
      if (!contextListener) return reject(new Error('background.js registered no context menu listener'));
      settle = resolve;
      try { contextListener(info, tab); } catch (error) { reject(error); }
    }),
  };
}

async function extension(j) {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'extension', 'manifest.json'), 'utf8'));
  j.check('extension manifest is MV3 with a service worker', manifest.manifest_version === 3 && manifest.background?.service_worker === 'background.js');
  j.check('extension runs on YouTube pages', manifest.content_scripts?.some(entry => entry.matches.includes('*://*.youtube.com/*')));
  j.check('the toolbar runs the service worker directly', !manifest.action?.default_popup && !manifest.side_panel);
  const background = readFileSync(join(ROOT, 'extension', 'background.js'), 'utf8');
  const page = { url: 'https://www.youtube.com/watch?v=JOURNEYEXT1', title: 'Journey extension video' };
  const contextLink = 'https://www.youtube.com/watch?v=JOURNEYCTX1';
  const fresh = extensionWorker(j, background, []);
  const existing = extensionWorker(j, background, [{ id: 42, video_id: 'JOURNEYEXT1', title: 'Journey existing transcript' }]);
  const contextWorker = extensionWorker(j, background, []);
  try {
    const freshUrl = await fresh.click(page);
    j.check('toolbar click opens the queue page', freshUrl === 'https://chromescribe.yeoux.net/queue.html', freshUrl);
    const existingUrl = await existing.click(page);
    j.check('toolbar click opens an existing transcript', existingUrl === 'https://chromescribe.yeoux.net/transcript.html?id=42', existingUrl);
    j.check('an existing transcript is not queued again', existing.queued.length === 0);
    await contextWorker.context({ linkUrl: contextLink }, { id: 1, url: 'https://www.youtube.com/', title: 'Journey context page' });
    const rows = (await json(j, '/api/queue/all?limit=1000')).filter(row => row.status === 'pending');
    j.check('toolbar click puts a new page in the share queue', rows.some(row => row.id === fresh.queued[0]?.id && row.url === page.url), JSON.stringify(fresh.queued));
    j.check('the context menu puts a link in the share queue', rows.some(row => row.id === contextWorker.queued[0]?.id && row.url === contextLink), JSON.stringify(contextWorker.queued));
  } finally {
    for (const { id } of [...fresh.queued, ...contextWorker.queued]) if (id) await j.api(`/api/queue/${id}`, { method: 'DELETE' }).catch(() => {});
  }
  j.check('extension queues TikTok saves to the share API', readFileSync(join(ROOT, 'extension', 'tiktok-saves.js'), 'utf8').includes('periodInMinutes: 15') && readFileSync(join(ROOT, 'extension', 'tiktok-saves.js'), 'utf8').includes('/api/queue'));
  const proofFile = join(j.proofDir, 'extension-action.json');
  writeFileSync(proofFile, JSON.stringify({ toolbar: { opened: fresh.opened, queued: fresh.queued }, existing: existing.opened, context: { opened: contextWorker.opened, queued: contextWorker.queued } }, null, 2));
  j.proof.push(proofFile);
}

async function phoneShare(j) {
  const created = [];
  try {
    const link = `https://www.youtube.com/watch?v=${youtubeId('P')}`;
    const first = await json(j, '/api/queue', { method: 'POST', body: { url: link } });
    created.push(first.id);
    j.check('share returns queued true with the platform', first.queued === true && first.platform === 'youtube', JSON.stringify(first));
    const again = await json(j, '/api/queue', { method: 'POST', body: { url: link } });
    j.check('a second share does not duplicate the pending row', again.id === first.id && again.duplicate === true, JSON.stringify(again));
    const pending = await json(j, '/api/queue/all?limit=1000');
    j.check('the shared link is pending once', pending.filter(row => row.video_id === youtubeId('P')).length === 1, `${pending.length} queue rows`);
    const bad = await j.api('/api/queue', { method: 'POST', body: { url: 'not a link' } });
    j.check('an unsupported link is refused with a reason', bad.status === 400 && bad.text.includes('Unsupported URL'), `HTTP ${bad.status} ${bad.text}`);
    const local = await j.api('/api/queue', { method: 'POST', body: { url: 'https://localhost/watch' } });
    j.check('a local link is refused', local.status === 400, `HTTP ${local.status} ${local.text}`);
    const credentialed = await j.api('/api/queue', { method: 'POST', body: { url: 'https://user:pass@example.com/journey' } });
    j.check('a credentialed link is refused', credentialed.status === 400, `HTTP ${credentialed.status} ${credentialed.text}`);
    const tiktokId = String(Date.now()).padEnd(19, '0');
    const tiktok = await json(j, '/api/queue', { method: 'POST', body: { url: `https://www.tiktok.com/@journey/video/${tiktokId}` } });
    created.push(tiktok.id);
    j.check('full TikTok links are queued', tiktok.platform === 'tiktok' && tiktok.queued === true, JSON.stringify(tiktok));
    const tiktokShort = await json(j, '/api/queue', { method: 'POST', body: { url: `https://www.tiktok.com/t/${STAMP}/` } });
    created.push(tiktokShort.id);
    j.check('short TikTok links are queued', tiktokShort.platform === 'tiktok' && tiktokShort.queued === true, JSON.stringify(tiktokShort));
    const article = await json(j, '/api/queue', { method: 'POST', body: { url: `https://example.com/journey-share-${STAMP}` } });
    created.push(article.id);
    j.check('article links are queued for the worker', article.platform === 'article', JSON.stringify(article));
    j.check('queued rows are visible to the drain script', (await json(j, '/api/queue?platforms=article')).some(row => row.id === article.id));
    const shortId = youtubeId('S');
    const shortUrl = `https://www.youtube.com/shorts/${shortId}`;
    const short = await json(j, '/api/queue', { method: 'POST', body: { url: shortUrl } });
    created.push(short.id);
    const queueRows = await json(j, '/api/queue/all?limit=1000');
    j.check('Shorts links keep the /shorts/ form in the queue', short.platform === 'youtube' && short.queued === true && queueRows.some(row => row.id === short.id && row.url === shortUrl && row.video_id === shortId), JSON.stringify(short));
  } finally {
    for (const id of created) await j.api(`/api/queue/${id}`, { method: 'DELETE' }).catch(() => {});
  }
}

async function articleSource(j) {
  const title = `Journey article source ${STAMP}`;
  let created = null;
  try {
    created = await createArticle(j, title);
    j.check('scratch article written through the API', created?.id > 0, `id ${created?.id}`);
    const source = `https://example.com/${encodeURIComponent(title)}`;
    const route = `/api/transcripts/${created.id}/source`;
    const redirect = await j.api(route, { redirect: 'manual' });
    j.check('article source route redirects to the stored link', redirect.status === 302 && redirect.headers.location === source, `HTTP ${redirect.status} ${redirect.headers.location}`);
    const missing = await j.api('/api/transcripts/999999999/source', { redirect: 'manual' });
    j.check('missing transcript source is a 404', missing.status === 404, `HTTP ${missing.status}`);
    const page = await j.open('/');
    const card = page.locator('#videoGrid .card').filter({ hasText: title }).first();
    await retryUntil(card);
    const original = card.locator('a', { hasText: 'Open original' }).first();
    j.check('article card links Open original to the source route', (await original.getAttribute('href')) === route, await original.getAttribute('href'));
    await j.shot('article-source-card');
  } finally {
    if (created?.id) await removeTranscript(j, created.id);
  }
}

async function articleReader(j) {
  const title = `Journey article reader ${STAMP}`;
  let created = null;
  let raw = null;
  try {
    created = await createArticle(j, title);
    j.check('scratch article written through the API', created?.id > 0, `id ${created?.id}`);
    const source = `https://example.com/${encodeURIComponent(title)}`;
    const page = await j.open(`/transcript.html?id=${created.id}`);
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#articleReader')).display !== 'none');
    const layout = await page.evaluate(() => ({
      player: getComputedStyle(document.querySelector('#videoWrapper')).display,
      reader: getComputedStyle(document.querySelector('#articleReader')).display,
      side: getComputedStyle(document.querySelector('.transcript-side')).display,
      contentInReader: document.querySelector('#articleReader')?.contains(document.querySelector('#content')),
    }));
    j.check('article transcripts open in the reader layout', layout.player === 'none' && layout.reader === 'flex' && layout.side === 'none' && layout.contentInReader, JSON.stringify(layout));
    j.check('reader title comes from the markdown heading', (await page.textContent('#title')).trim() === title, (await page.textContent('#title')).trim());
    const meta = (await page.textContent('#meta')).trim();
    j.check('reader metadata names the article host and read time', meta.includes('example.com') && meta.includes('min read'), meta);
    const readerText = (await page.locator('#articleReader').textContent()).replace(/\s+/g, ' ');
    j.check('reader shows the stored TL;DR and summary', readerText.includes('Seed lead line') && readerText.includes('A short article used by the verification journey'), readerText.slice(0, 160));
    j.check('phone summary card carries the same TL;DR', (await page.textContent('#mobileSummary')).includes('Seed lead line'), (await page.textContent('#mobileSummary')).slice(0, 120));
    const original = page.locator('.open-original').first();
    j.check('reader links to the original article', (await original.getAttribute('href')) === source && (await original.textContent()).trim() === 'Read original →', `${await original.getAttribute('href')} ${(await original.textContent()).trim()}`);
    j.check('reader content came from the real API', j.apiCalls.some(call => call.startsWith(`200 GET /api/transcripts/${created.id}`)) && j.apiCalls.some(call => call.startsWith(`200 GET /api/transcript/${created.id}/content`)), j.apiCalls.join(', '));
    await j.shot('article-reader-phone');

    const rawTitle = `Journey article reader raw ${STAMP}`;
    raw = await json(j, '/api/transcribe', {
      method: 'POST',
      body: { url: `https://example.com/${encodeURIComponent(rawTitle)}-${STAMP}`, markdown_content: rawMarkdown(rawTitle) },
    });
    const rawPage = await j.open(`/transcript.html?id=${raw.id}`);
    await rawPage.waitForFunction(() => getComputedStyle(document.querySelector('#articleReader')).display !== 'none');
    const banner = rawPage.locator('#articleReader .summarize-banner');
    j.check('reader without a TL;DR shows the visible Summarize banner', await banner.count() === 1 && await banner.isVisible() && (await banner.textContent()).includes('Not summarized yet'), (await banner.textContent().catch(() => '')).trim());
    j.check('the hidden phone summary reads No summary yet', (await rawPage.textContent('#mobileSummary')).includes('No summary yet.'), (await rawPage.textContent('#mobileSummary')).trim());
  } finally {
    if (created?.id) await removeTranscript(j, created.id);
    if (raw?.id) await removeTranscript(j, raw.id);
  }
}

async function androidUpdates(j) {
  const latest = await j.api('/api/android/latest');
  j.check('latest update metadata is served', latest.status === 200 && latest.json?.versionCode === 7, `HTTP ${latest.status} ${latest.text.slice(0, 120)}`);
  j.check('latest metadata is uncached JSON', (latest.headers['content-type'] || '').includes('application/json') && latest.headers['cache-control'] === 'no-store', `${latest.headers['content-type']} ${latest.headers['cache-control']}`);
  const apk = await j.api('/api/android/releases/7/app.apk');
  j.check('APK download is served from R2', apk.status === 200 && apk.text.includes('CS-VERIFY-APK-7'), `HTTP ${apk.status} ${apk.text.length} bytes`);
  j.check('APK download is an attachment', apk.headers['content-type'] === 'application/vnd.android.package-archive' && /attachment; filename="app\.apk"/.test(apk.headers['content-disposition'] || ''), `${apk.headers['content-type']} ${apk.headers['content-disposition']}`);
  const missing = await j.api('/api/android/releases/8/app.apk');
  j.check('missing release is a JSON 404', missing.status === 404 && missing.json?.error === 'not_found', `HTTP ${missing.status} ${missing.text}`);
  const file = join(j.proofDir, 'android-update.json');
  writeFileSync(file, JSON.stringify({ latest, apk, missing }, null, 2));
  j.proof.push(file);
}

const READ_ALOUD_LOG = '/__verify/deepgram-calls';

async function readAloud(j) {
  const title = `Journey read aloud ${STAMP}`;
  const rawTitle = `Journey read aloud raw ${STAMP}`;
  let good = null;
  let raw = null;
  try {
    await j.api(READ_ALOUD_LOG, { method: 'DELETE' });
    const created = await j.api('/api/transcribe', {
      method: 'POST',
      body: { url: `https://example.com/${encodeURIComponent(title)}-${STAMP}`, markdown_content: markdown(title) },
    });
    good = created.json?.data;
    j.check('summarized scratch article is written through the API', created.status === 201 && good?.id > 0, `HTTP ${created.status}, id ${good?.id}`);
    const rawCreated = await j.api('/api/transcribe', {
      method: 'POST',
      body: { url: `https://example.com/${encodeURIComponent(rawTitle)}-${STAMP}`, markdown_content: `## Full Article\n\nOnly the full article body remains here for ${rawTitle}.\n` },
    });
    raw = rawCreated.json?.data;
    j.check('raw scratch article is written through the API', rawCreated.status === 201 && raw?.id > 0, `HTTP ${rawCreated.status}, id ${raw?.id}`);
    const missing = await j.api('/api/speak/999999999');
    j.check('speak for an unknown transcript returns 404', missing.status === 404, `HTTP ${missing.status} ${missing.text.slice(0, 100)}`);
    const noSummary = await j.api(`/api/speak/${raw.id}`);
    j.check('speak for a transcript with no summary text returns 422', noSummary.status === 422 && noSummary.text.includes('No summary text to read aloud'), `HTTP ${noSummary.status} ${noSummary.text.slice(0, 140)}`);

    const full = await fetch(j.base + `/api/speak/${good.id}`, { signal: AbortSignal.timeout(30000) });
    const bytes = new Uint8Array(await full.arrayBuffer());
    const calls1 = (await j.api(READ_ALOUD_LOG)).json?.calls || [];
    j.check('speak returns audio/mpeg with range support and immutable cache', full.status === 200 && (full.headers.get('content-type') || '').startsWith('audio/mpeg') && full.headers.get('accept-ranges') === 'bytes' && /immutable/.test(full.headers.get('cache-control') || '') && bytes.length > 0 && Number(full.headers.get('content-length')) === bytes.length, `${full.status} ${full.headers.get('content-type')} ${bytes.length} bytes`);
    j.check('speak asks Deepgram once for the spoken summary with authorization', calls1.length === 1 && calls1[0].model === 'aura-2-thalia-en' && calls1[0].encoding === 'mp3' && calls1[0].method === 'POST' && calls1[0].text_length > 0 && calls1[0].has_authorization === true, JSON.stringify(calls1));
    const replay = await fetch(j.base + `/api/speak/${good.id}`, { signal: AbortSignal.timeout(30000) });
    const replayBytes = new Uint8Array(await replay.arrayBuffer());
    const calls2 = (await j.api(READ_ALOUD_LOG)).json?.calls || [];
    j.check('replaying speak uses the R2 cache and not Deepgram', replay.status === 200 && replayBytes.length === bytes.length && replayBytes.every((value, index) => value === bytes[index]) && calls2.length === 1, `${replay.status} ${replayBytes.length} bytes, ${calls2.length} Deepgram call(s)`);
    const part = await fetch(j.base + `/api/speak/${good.id}`, { headers: { Range: 'bytes=0-15' }, signal: AbortSignal.timeout(30000) });
    const partBytes = new Uint8Array(await part.arrayBuffer());
    j.check('speak honours byte ranges for the audio player', part.status === 206 && part.headers.get('content-range') === `bytes 0-15/${bytes.length}` && part.headers.get('content-length') === '16' && partBytes.length === 16 && partBytes.every((value, index) => value === bytes[index]), `${part.status} ${part.headers.get('content-range')}`);
    const beyond = await fetch(j.base + `/api/speak/${good.id}`, { headers: { Range: `bytes=${bytes.length}-` }, signal: AbortSignal.timeout(30000) });
    j.check('speak rejects an unsatisfiable range with 416', beyond.status === 416 && beyond.headers.get('content-range') === `bytes */${bytes.length}`, `${beyond.status} ${beyond.headers.get('content-range')}`);
    const calls3 = (await j.api(READ_ALOUD_LOG)).json?.calls || [];
    j.check('range requests stay on the cached audio', calls3.length === 1, `${calls3.length} Deepgram call(s)`);

    const updatedTitle = `Journey read aloud updated ${STAMP}`;
    const updatedMarkdown = markdown(updatedTitle, 'Updated summary text for the spoken audio.');
    const updated = await j.api(`/api/transcripts/${good.id}`, { method: 'PUT', body: { markdown_content: updatedMarkdown, title: updatedTitle } });
    j.check('the summary update succeeds before the cache invalidation check', updated.status === 200 && updated.json?.data?.updated === true, `HTTP ${updated.status}`);
    const changed = await fetch(j.base + `/api/speak/${good.id}`, { signal: AbortSignal.timeout(30000) });
    await changed.arrayBuffer();
    const calls4 = (await j.api(READ_ALOUD_LOG)).json?.calls || [];
    j.check('a changed summary invalidates the spoken audio cache', changed.status === 200 && calls4.length === 2, `${changed.status}, ${calls4.length} Deepgram call(s)`);

    const page = await j.open(`/transcript.html?id=${good.id}`);
    await page.waitForFunction(() => document.querySelector('#title')?.textContent.trim());
    const beforeCalls = j.apiCalls.filter(call => call.includes('/api/speak/')).length;
    j.check('opening a transcript does not generate speech in the background', beforeCalls === 0, j.apiCalls.join(', '));
    await page.locator('#menuToggle').click();
    const button = page.locator('#readAloudBtn');
    j.check('the video More panel offers Read aloud', await button.isVisible(), 'Read aloud button visible');
    const responsePromise = page.waitForResponse(response => response.url().includes(`/api/speak/${good.id}`) && response.request().method() === 'GET');
    await button.click();
    const response = await responsePromise;
    j.check('choosing Read aloud requests the spoken summary from the Worker', [200, 206].includes(response.status()), `HTTP ${response.status()} ${response.url()}`);
    await page.waitForSelector('#readAloudPlayer audio', { state: 'attached' });
    const audio = await page.locator('#readAloudPlayer audio').first().evaluate(node => ({ controls: node.controls, src: new URL(node.src).pathname }));
    j.check('the player is an audio control bound to the speak route', audio.controls === true && audio.src === `/api/speak/${good.id}`, JSON.stringify(audio));
    j.check('the browser request reached the speak route through the page', j.apiCalls.some(call => /\/api\/speak\//.test(call) && /^20[06] /.test(call)), j.apiCalls.join(', '));
    await j.shot('read-aloud-player');
    const background = j.run('node', ['--test', 'dashboard/test/monitor-no-paid-speech.test.mjs'], { cwd: ROOT, timeout: 120000 });
    j.check('background scripts never generate paid speech', background.code === 0 && /# fail 0/.test(background.stdout), background.stdout.trim().split('\n').slice(-6).join(' | ') || background.stderr.trim().slice(0, 200));
    const proofFile = join(j.proofDir, 'read-aloud.json');
    writeFileSync(proofFile, JSON.stringify({ id: good.id, bytes: bytes.length, calls: calls4, range: part.status, unsatisfiable: beyond.status, page_response: response.status() }, null, 2));
    j.proof.push(proofFile);
  } finally {
    if (good?.id) await removeTranscript(j, good.id);
    if (raw?.id) await removeTranscript(j, raw.id);
    if (good?.id) j.r2DeletePrefix(`tts/${good.id}-`);
    if (raw?.id) j.r2DeletePrefix(`tts/${raw.id}-`);
    await j.api(READ_ALOUD_LOG, { method: 'DELETE' }).catch(() => {});
  }
}

async function homeCommands(j) {
  const page = await j.open('/');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForSelector('#videoGrid .card');
  await page.keyboard.type('?');
  await page.waitForFunction(() => document.querySelector('#shortcuts')?.open);
  const keys = (await page.textContent('#shortcuts')).replace(/\s+/g, ' ');
  j.check('? opens the shortcut list', keys.includes('Keyboard shortcuts') && keys.includes('Next video') && keys.includes('Subscriptions'), keys.slice(0, 120));
  await page.locator('#shortcuts .shortcuts-close').click();
  await page.waitForFunction(() => !document.querySelector('#shortcuts')?.open);
  await j.shot('shortcuts');

  await page.keyboard.press('Control+k');
  await page.waitForFunction(() => document.querySelector('#cmdk')?.open);
  await page.fill('#cmdkInput', 'stats');
  const menu = (await page.textContent('#cmdkList')).replace(/\s+/g, ' ').trim();
  j.check('Ctrl+K opens a filterable command menu', await page.locator('#cmdkList li').count() === 1, menu);
  j.check('the command menu names the matched command', menu.includes('Stats'), menu);
  await j.shot('command-menu');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#cmdk')?.open);
  j.check('Escape closes the command menu', true, 'cmdk closed');

  await page.keyboard.press('j');
  j.check('j selects the first card', await page.locator('#videoGrid .card.kb-selected').count() === 1 && await page.locator('#videoGrid .card').first().evaluate(node => node.classList.contains('kb-selected')), 'first card selected');
  await page.keyboard.press('j');
  j.check('a second j moves to the next card', await page.locator('#videoGrid .card.kb-selected').count() === 1 && await page.locator('#videoGrid .card').nth(1).evaluate(node => node.classList.contains('kb-selected')), 'second card selected');
  await page.keyboard.press('k');
  j.check('k moves the selection back', await page.locator('#videoGrid .card').first().evaluate(node => node.classList.contains('kb-selected')), 'first card selected');
  await j.shot('keyboard-selection');

  await page.keyboard.press('/');
  j.check('/ focuses the search box', await page.locator('#searchInput').isVisible() && await page.evaluate(() => document.activeElement?.id) === 'searchInput', await page.evaluate(() => document.activeElement?.id));
  await page.keyboard.press('Escape');
  j.check('Escape leaves the search box', await page.evaluate(() => document.activeElement?.id) !== 'searchInput', await page.evaluate(() => document.activeElement?.id));

  await page.keyboard.press('a');
  await page.waitForSelector('#addModal:not(.hidden)');
  j.check('a opens the Add Video form', await page.locator('#addForm').isVisible(), 'modal open');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#addModal')?.classList.contains('hidden'));
  j.check('Escape closes the Add Video form', true, 'modal hidden');

  await page.keyboard.press('g');
  await page.keyboard.press('s');
  await page.waitForURL(/\/subscriptions\.html$/);
  j.check('g s opens the subscriptions page', page.url().endsWith('/subscriptions.html'), page.url());

  await page.goto(j.url('/'), { waitUntil: 'networkidle' });
  await page.waitForSelector('#videoGrid .card');
  await page.keyboard.type('$');
  await page.waitForURL(/\/settings\.html$/);
  j.check('$ opens the settings page', page.url().endsWith('/settings.html'), page.url());
}

async function updateTranscript(j) {
  const title = `Journey update target ${STAMP}`;
  const updatedTitle = `Journey updated title ${STAMP}`;
  let created = null;
  let page = null;
  try {
    created = await createArticle(j, title);
    j.check('scratch transcript written through the API', created?.id > 0, `id ${created?.id}`);
    const dir = stub(j, 'update-transcript');
    copyFileSync(join(ROOT, 'cf_access.py'), join(dir, 'cf_access.py'));
    const script = readFileSync(join(ROOT, 'update_transcript.py'), 'utf8').replace(
      'https://chromescribe-dashboard.ancient-glitter-9ac9.workers.dev',
      j.base
    );
    writeFileSync(join(dir, 'update_transcript.py'), script);
    const body = markdown(updatedTitle, 'Journey update marker from the updated body.') + `\n## Full Article\n\n${'Updated body text that the script writes to the transcript. '.repeat(20)}\n`;
    const mdFile = join(dir, 'updated.md');
    writeFileSync(mdFile, body);
    const run = j.run('python3', [join(dir, 'update_transcript.py'), String(created.id), mdFile, updatedTitle], { env: cliEnv(j) });
    j.check('update_transcript.py updates the transcript through the real API', run.code === 0 && run.stdout.includes('"updated":true'), run.code === 0 ? run.stdout.trim().slice(0, 160) : run.stderr.trim().slice(0, 300));
    const row = await j.api(`/api/transcripts/${created.id}`);
    j.check('the script changes the title in D1', row.status === 200 && row.json?.data?.title === updatedTitle, `HTTP ${row.status} ${row.json?.data?.title}`);
    const content = await j.api(`/api/transcript/${created.id}/content`);
    j.check('the script replaces the stored markdown', content.status === 200 && content.text === body, `HTTP ${content.status}, ${content.text.length} bytes`);
    const expectedWords = body.split(/\s+/).filter(word => word.length > 0).length;
    const stored = j.d1(`SELECT word_count FROM transcripts WHERE id = ${Number(created.id)}`)[0];
    j.check('the update recomputes the word count', stored?.word_count === expectedWords, `${stored?.word_count} vs ${expectedWords}`);
    const fields = await j.api(`/api/transcripts/${created.id}`, { method: 'PUT', body: { category: 'Journey Verification', tags: ['journey', 'update'] } });
    const tagged = await j.api(`/api/transcripts/${created.id}`);
    j.check('the API updates category and tags', fields.status === 200 && fields.json?.data?.updated === true && tagged.json?.data?.category === 'Journey Verification' && JSON.parse(tagged.json?.data?.tags || '[]').join(',') === 'journey,update', `HTTP ${fields.status} ${tagged.text.slice(0, 200)}`);
    page = await j.open(`/transcript.html?id=${created.id}`);
    await page.waitForFunction(() => document.querySelector('#title')?.textContent.trim());
    j.check('the video page shows the updated title', (await page.textContent('#title')).trim() === updatedTitle, await page.textContent('#title'));
    j.check('the video page shows the updated body', (await page.textContent('#content')).includes('Journey update marker'), 'updated body rendered');
    await j.shot('updated-transcript');
    const missing = await j.api('/api/transcripts/999999', { method: 'PUT', body: { title: 'No row' } });
    j.check('updating an unknown transcript returns 404', missing.status === 404, `HTTP ${missing.status}`);
    const proofLog = join(j.proofDir, 'update-transcript.json');
    writeFileSync(proofLog, JSON.stringify({ id: created.id, title: updatedTitle, word_count: expectedWords, stdout: run.stdout.trim(), category: tagged.json?.data?.category, tags: tagged.json?.data?.tags }, null, 2));
    j.proof.push(proofLog);
  } finally {
    if (created?.id) await removeTranscript(j, created.id);
  }
}

async function accessGate(j) {
  const unauth = await j.api('/api/transcripts?limit=1');
  j.check('local launch answers the API without an Access login', unauth.status === 200 && unauth.json?.success === true, `HTTP ${unauth.status}`);
  j.check('API responses carry no CORS origin header', !('access-control-allow-origin' in unauth.headers), JSON.stringify(unauth.headers));
  const preflight = await j.api('/api/transcripts', { method: 'OPTIONS' });
  j.check('OPTIONS carries Allow and no CORS headers', preflight.status === 204 && preflight.headers.allow === 'GET, POST, PUT, PATCH, DELETE, OPTIONS' && !('access-control-allow-origin' in preflight.headers), `HTTP ${preflight.status} Allow ${preflight.headers.allow}`);
  const config = readFileSync(join(ROOT, 'dashboard', 'wrangler.toml'), 'utf8');
  j.check('production config turns the API gate on', /^CHRO10_API_GATE = "1"$/m.test(config), 'dashboard/wrangler.toml');
  const suite = j.run('node', ['--test', 'dashboard/test/access-gate.test.mjs'], { cwd: ROOT, timeout: 120000 });
  j.check('gate rejects missing, forged, expired and wrong-audience logins', suite.code === 0 && /# fail 0/.test(suite.stdout), suite.stdout.trim().split('\n').slice(-6).join(' | ') || suite.stderr.trim().slice(0, 200));
}

async function homeScroll(j) {
  const page = await j.open('/');
  await page.waitForSelector('#videoGrid .card');
  await page.waitForFunction(() => document.querySelectorAll('#videoGrid .card').length >= 2);
  j.check('home disables the browser native scroll restoration', await page.evaluate(() => history.scrollRestoration) === 'manual');
  await page.evaluate(() => window.scrollTo(0, 1200));
  const saved = await page.evaluate(() => window.scrollY);
  j.check('the list scrolls away from the top before opening a card', saved >= 1000, String(saved));
  await page.evaluate(() => {
    const link = [...document.querySelectorAll('#videoGrid a[href^="transcript.html"]')].find(a => {
      const rect = a.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
    if (!link) throw new Error('no card link in the viewport');
    link.click();
  });
  await page.waitForURL(/\/transcript\.html\?id=\d+/);
  const stored = await page.evaluate(() => sessionStorage.getItem('cs-list-scroll'));
  j.check('opening a card saves the list scroll offset', stored !== null && Math.abs(Number(stored) - saved) <= 2, `${stored} vs ${saved}`);
  await page.goBack();
  await page.waitForSelector('#videoGrid .card');
  await page.waitForFunction(expected => Math.abs(window.scrollY - expected) <= 2, saved, { timeout: 15000 });
  const restored = await page.evaluate(() => window.scrollY);
  const cleared = await page.evaluate(() => sessionStorage.getItem('cs-list-scroll'));
  j.check('returning to the list restores the offset and clears the saved value', Math.abs(restored - saved) <= 2 && cleared === null, `${restored} vs ${saved}, stored ${cleared}`);
  await page.keyboard.press('j');
  await page.evaluate(() => window.scrollTo(0, 700));
  const keyboardSaved = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/transcript\.html\?id=\d+/);
  const keyboardStored = await page.evaluate(() => sessionStorage.getItem('cs-list-scroll'));
  j.check('opening the keyboard-selected card saves the scroll offset', keyboardStored !== null && Math.abs(Number(keyboardStored) - keyboardSaved) <= 2, `${keyboardStored} vs ${keyboardSaved}`);
  await page.goBack();
  await page.waitForSelector('#videoGrid .card');
  await page.waitForFunction(expected => Math.abs(window.scrollY - expected) <= 2, keyboardSaved, { timeout: 15000 });
  const keyboardRestored = await page.evaluate(() => window.scrollY);
  j.check('returning from a keyboard-open card restores the offset', Math.abs(keyboardRestored - keyboardSaved) <= 2, `${keyboardRestored} vs ${keyboardSaved}`);
  await page.evaluate(() => sessionStorage.removeItem('cs-list-scroll'));
  await page.goto(j.url('/'), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.scrollY === 0);
  j.check('a fresh visit starts at the top of the list', await page.evaluate(() => window.scrollY) === 0);
}

async function homeClusters(j) {
  const titles = {
    AI: `Journey AI cluster ${STAMP}`,
    Health: `Journey Health cluster ${STAMP}`,
    Russia: `Journey Russia cluster ${STAMP}`,
    SEO: `Journey SEO cluster ${STAMP}`,
  };
  const created = [];
  try {
    for (const title of Object.values(titles)) {
      const row = await createArticle(j, title);
      if (row?.id) created.push(row.id);
    }
    j.check('four cluster scratch articles are written', created.length === 4, created.join(', '));
    const total = (await j.api('/api/transcripts?limit=1')).json.total;
    const page = await j.open('/');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(j.url('/'), { waitUntil: 'networkidle' });
    await page.waitForFunction(count => document.querySelector('#stats')?.textContent.trim() === `${count} videos`, total, { timeout: 20000 });
    await page.waitForSelector('#categoryChips .category-chip');
    const labels = await page.locator('#categoryChips .category-chip').evaluateAll(nodes => nodes.slice(0, 5).map(node => node.childNodes[0].textContent.trim()));
    j.check('the pinned cluster chips lead the category bar', JSON.stringify(labels) === JSON.stringify(['All', 'AI', 'Health', 'Russia', 'SEO']), labels.join(', '));
    const chip = name => page.locator('#categoryChips .category-chip').filter({ hasText: new RegExp('^' + name + '\\d+$') }).first();
    const activeLabel = () => page.evaluate(() => document.querySelector('#categoryChips .category-chip.active')?.childNodes[0].textContent.trim() || '');
    for (const [name, title] of Object.entries(titles)) {
      const expected = Number((await chip(name).locator('.count').textContent()).trim());
      j.check(`${name} chip reports a count`, expected >= 1, String(expected));
      await chip(name).click();
      await page.waitForFunction(({ name, expected }) => {
        const active = [...document.querySelectorAll('#categoryChips .category-chip.active')].map(node => node.childNodes[0].textContent.trim());
        return active.includes(name) && new RegExp('^' + expected + ' of ').test(document.querySelector('#stats')?.textContent.trim() || '');
      }, { name, expected }, { timeout: 10000 });
      const shown = await retryUntil(page.locator('#videoGrid .card').filter({ hasText: title }));
      j.check(`${name} cluster filters the grid and shows its scratch card`, shown, `${expected} matched`);
      if (name === 'AI') await j.shot('clusters-ai');
      await chip('All').click();
      await page.waitForFunction(count => document.querySelector('#stats')?.textContent.trim() === `${count} videos`, total, { timeout: 10000 });
    }
    await page.evaluate(() => document.activeElement?.blur());
    for (const name of ['AI', 'Health', 'Russia', 'SEO', 'All']) {
      await page.keyboard.press(']');
      await page.waitForFunction(value => document.querySelector('#categoryChips .category-chip.active')?.childNodes[0].textContent.trim() === value, name);
      j.check('] cycles the next cluster', (await activeLabel()) === name, await activeLabel());
    }
    await page.keyboard.press('[');
    await page.waitForFunction(() => document.querySelector('#categoryChips .category-chip.active')?.childNodes[0].textContent.trim() === 'SEO');
    j.check('[ wraps from All to SEO', (await activeLabel()) === 'SEO', await activeLabel());
  } finally {
    for (const id of created) await removeTranscript(j, id);
  }
}

async function homePaging(j) {
  const title = `Journey paging scratch ${STAMP}`;
  let created = null;
  try {
    created = await createArticle(j, title);
    j.check('scratch article written through the API', created?.id > 0, `id ${created?.id}`);
    const total = (await j.api('/api/transcripts?limit=1')).json.total;
    const first = await j.api('/api/transcripts?limit=5');
    const firstRows = first.json?.data || [];
    j.check('paged list returns the first page and total', first.status === 200 && firstRows.length === Math.min(5, total) && first.json?.total === total, `HTTP ${first.status}, ${firstRows.length} rows, total ${first.json?.total}`);
    const sample = firstRows[0] || {};
    j.check('paged rows carry card columns and no storage path', 'duration_formatted' in sample && 'created_at_formatted' in sample && !('srt_path' in sample), Object.keys(sample).join(', '));
    j.check('paged list reports the Shorts count and row flag', typeof first.json?.shorts === 'number' && typeof sample.is_short === 'boolean', `${first.json?.shorts} shorts, is_short ${sample.is_short}`);
    const second = await j.api('/api/transcripts?limit=5&offset=5');
    const secondRows = second.json?.data || [];
    const overlap = secondRows.some(row => firstRows.some(firstRow => firstRow.id === row.id));
    j.check('offset continues to the next non-overlapping page', second.status === 200 && secondRows.length === Math.max(0, Math.min(5, total - 5)) && !overlap, `${secondRows.length} rows, overlap ${overlap}`);
    const clamped = await j.api('/api/transcripts?limit=100000');
    const zero = await j.api('/api/transcripts?limit=0');
    j.check('limit clamps between one and five hundred', (clamped.json?.data || []).length === Math.min(500, total) && (zero.json?.data || []).length === 1, `${(clamped.json?.data || []).length} and ${(zero.json?.data || []).length}`);
    const conditional = await fetch(j.base + '/api/transcripts?limit=5');
    const etag = conditional.headers.get('etag') || '';
    const cacheControl = conditional.headers.get('cache-control') || '';
    j.check('paged list carries an ETag and private cache control', /^"[0-9a-f]{64}"$/.test(etag) && /private/.test(cacheControl) && /no-cache/.test(cacheControl), `${etag} ${cacheControl}`);
    const cached = await fetch(j.base + '/api/transcripts?limit=5', { headers: { 'If-None-Match': 'W/' + etag } });
    const cachedBody = await cached.text();
    j.check('matching If-None-Match answers 304 with an empty body', cached.status === 304 && cachedBody === '', `HTTP ${cached.status}, ${cachedBody.length} bytes`);
    const stale = await fetch(j.base + '/api/transcripts?limit=5', { headers: { 'If-None-Match': '"' + '0'.repeat(64) + '"' } });
    j.check('a different ETag answers 200', stale.status === 200, `HTTP ${stale.status}`);

    const page = await j.open('/');
    await page.setViewportSize({ width: 1280, height: 800 });
    const requests = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/api/transcripts') requests.push({ limit: url.searchParams.get('limit'), offset: url.searchParams.get('offset') });
    });
    await page.goto(j.url('/'), { waitUntil: 'networkidle' });
    await page.waitForFunction(count => document.querySelector('#stats')?.textContent.trim() === `${count} videos`, total, { timeout: 20000 });
    j.check('home requests the first 60 rows first', requests.some(req => req.limit === '60' && req.offset === null), JSON.stringify(requests.slice(0, 3)));
    if (total > 60) {
      j.check('home fills the rest from offset pages of 500', requests.some(req => req.limit === '500' && req.offset === '60'), JSON.stringify(requests.slice(0, 12)));
    }
    await page.waitForSelector('#videoGrid .card');
    const rendered = await page.locator('#videoGrid .card').count();
    if (total > 60) {
      j.check('home renders only the first batch of 60 cards before scrolling', rendered === 60, `${rendered} cards`);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForFunction(count => document.querySelectorAll('#videoGrid .card').length > count, rendered, { timeout: 15000 });
      const grown = await page.locator('#videoGrid .card').count();
      j.check('scrolling the sentinel renders another batch', grown > rendered, `${rendered} -> ${grown}`);
      await j.shot('paging-home');
    } else {
      j.check('home renders every row when the library fits one batch', rendered === total, `${rendered} of ${total}`);
      await j.shot('paging-home');
    }
    const oldest = await j.api(`/api/transcripts?limit=1&offset=${total - 1}`);
    const oldestTitle = oldest.json?.data?.[0]?.title || '';
    await page.fill('#searchInput', oldestTitle);
    const found = await retryUntil(page.locator('#videoGrid .card').filter({ hasText: oldestTitle }));
    const matches = await page.locator('#videoGrid .card').filter({ hasText: oldestTitle }).count();
    j.check('search finds the oldest row after the full library merges', Boolean(oldestTitle) && found && matches === 1, `${oldestTitle} -> ${matches} card(s)`);
  } finally {
    if (created?.id) await removeTranscript(j, created.id);
  }
}

async function xTwitter(j) {
  const status = String(Date.now());
  const articleStatus = String(Date.now() + 1);
  const videoUrl = `https://x.com/journey/status/${status}`;
  const articleUrl = `https://x.com/journey/status/${articleStatus}`;
  const videoTitle = `Journey X video ${STAMP}`;
  const articleTitle = `Journey X article ${STAMP}`;
  const videoMarkdown = `# ${videoTitle}\n\n**Source:** ${videoUrl}\n**Date:** 2026-01-01\n**Type:** Video Transcription\n\n---\n\n## TL;DR\nX video lead line.\n\n## Summary\n**Bottom line:** X video summary.\n\n---\n\n## Full Transcript\n\n[00:01] Journey X transcript point one.\n`;
  const articleMarkdown = markdown(articleTitle).replace(/^\*\*Source:\*\*.*$/m, `**Source:** ${articleUrl}`);
  let video = null;
  let article = null;
  try {
    const parsedId = j.run('python3', [join(ROOT, 'fxtwitter_article.py'), '--status-id', `https://twitter.com/journey/status/${status}`]);
    j.check('fxtwitter_article.py reads a status id', parsedId.code === 0 && parsedId.stdout.trim() === status, parsedId.stdout.trim() || parsedId.stderr.trim().slice(0, 120));
    video = await json(j, '/api/transcribe', { method: 'POST', body: { url: videoUrl, title: videoTitle, markdown_content: videoMarkdown } });
    j.check('X video markdown creates a transcript', video?.id > 0, `id ${video?.id}`);
    const videoRow = (await j.api(`/api/transcripts/${video.id}`)).json?.data;
    j.check('X video keeps the x: id and X channel', videoRow?.video_id === `x:${status}` && videoRow?.channel === 'X', JSON.stringify({ video_id: videoRow?.video_id, channel: videoRow?.channel }));
    const page = await j.open(`/transcript.html?id=${video.id}`);
    await page.waitForFunction(() => document.querySelector('#title')?.textContent.trim());
    j.check('X video page shows the transcript title', (await page.textContent('#title')).trim() === videoTitle, await page.textContent('#title'));
    j.check('X video placeholder names the X platform', (await page.textContent('#placeholderPlatform')).trim() === 'X', await page.textContent('#placeholderPlatform'));
    await page.locator('#videoWrapper').evaluate(node => node.click());
    await page.waitForFunction(() => document.querySelector('#videoWrapper')?.classList.contains('playing'));
    const src = await page.locator('#video').getAttribute('src');
    j.check('X video plays through the inline X embed', src?.startsWith('https://platform.twitter.com/embed/Tweet.html') && src.includes(`id=${status}`), src);
    await j.shot('x-video');
    j.check('X video page read the row and body through the API', j.apiCalls.some(call => call.startsWith(`200 GET /api/transcripts/${video.id}`)) && j.apiCalls.some(call => call.startsWith(`200 GET /api/transcript/${video.id}/content`)), j.apiCalls.join(', '));

    article = await json(j, '/api/transcribe', { method: 'POST', body: { url: articleUrl, title: articleTitle, markdown_content: articleMarkdown } });
    j.check('X text status creates a transcript', article?.id > 0, `id ${article?.id}`);
    const articleRow = (await j.api(`/api/transcripts/${article.id}`)).json?.data;
    j.check('X text status becomes an article row for x.com', articleRow?.video_id?.startsWith('article:') && articleRow?.channel === 'x.com', JSON.stringify({ video_id: articleRow?.video_id, channel: articleRow?.channel }));
    await page.goto(j.url(`/transcript.html?id=${article.id}`), { waitUntil: 'networkidle' });
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#articleReader')).display !== 'none');
    const layout = await page.evaluate(() => ({
      player: getComputedStyle(document.querySelector('#videoWrapper')).display,
      side: getComputedStyle(document.querySelector('.transcript-side')).display,
    }));
    j.check('X text status opens in the article reader', layout.player === 'none' && layout.side === 'none', JSON.stringify(layout));
    const original = page.locator('.open-original').first();
    j.check('X article reader links to the post', (await original.getAttribute('href')) === articleUrl && (await original.textContent()).trim() === 'Read original →', `${await original.getAttribute('href')} ${(await original.textContent()).trim()}`);
  } finally {
    if (video?.id) await removeTranscript(j, video.id);
    if (article?.id) await removeTranscript(j, article.id);
  }
}

export const journeys = {
  'access-gate': accessGate,
  home,
  layout,
  'home-commands': homeCommands,
  'home-scroll': homeScroll,
  'home-clusters': homeClusters,
  'home-paging': homePaging,
  'home-tabs': homeTabs,
  video,
  'add-video': addVideo,
  queue,
  subscriptions,
  'creator-subscriptions': creatorSubscriptions,
  reports,
  stats,
  settings,
  theme,
  credentials,
  summaries,
  'cli-query': cliQuery,
  'cli-channels': cliChannels,
  'cli-learn': cliLearn,
  'cli-lens': cliLens,
  process: processPipeline,
  'queue-drain': queueDrain,
  'summary-repair': summaryRepair,
  backfill,
  monitor,
  'channel-backfill': channelBackfill,
  extension,
  'phone-share': phoneShare,
  'add-channel': addChannel,
  'article-source': articleSource,
  'article-reader': articleReader,
  'x-twitter': xTwitter,
  'android-updates': androidUpdates,
  'read-aloud': readAloud,
  'update-transcript': updateTranscript,
};
