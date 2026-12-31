
import { transcriptSourceResponse } from './source-lib.mjs';
import { addEstimatedTimestamps } from './timestamps.mjs';
import { enqueueSharedUrl, hashUrl, listPendingQueue, listAllQueue, updateQueue, deleteQueue } from './queue-lib.mjs';
import { handleAndroidUpdates } from './android-updates.mjs';
import { parseChannelInput } from './channels-lib.mjs';
import { listCreators, parseCreatorIds, subscribeToCreator, CREATOR_IDS_MAX } from './creators.mjs';
import { accessGate } from './access-gate.mjs';

interface Env {
  DB: D1Database;
  TRANSCRIPTS: R2Bucket;
  AI: Ai;
  DEEPGRAM_API_KEY: string;
  CHRO10_API_GATE?: string;
  ACCESS_AUD?: string;
}

interface Transcript {
  id: number;
  video_id: string;
  title: string;
  channel: string;
  duration: number;
  srt_path: string;
  created_at: string;
  word_count: number;
  thumbnail_url: string;
  category: string | null;
  tags: string | null;
  is_short: number;
}

interface WhisperResponse {
  text: string;
  segments?: Array<{
    start: number;
    end: number;
    text: string;
  }>;
}

interface TextGenerationResponse {
  response?: string;
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
}

const channelsReady = new WeakMap<D1Database, Promise<void>>();

async function ensureChannels(db: D1Database) {
  let ready = channelsReady.get(db);
  if (!ready) {
    ready = (async () => {
      const { results: cols } = await db.prepare('PRAGMA table_info(channels)').all<{ name: string }>();
      if (cols.length && !cols.some(c => c.name === 'id')) {
        await db.prepare('ALTER TABLE channels RENAME TO channels_legacy').run();
      }
      await db.prepare(`CREATE TABLE IF NOT EXISTS channels (
        id TEXT PRIMARY KEY, platform TEXT NOT NULL CHECK (platform IN ('youtube', 'tiktok')),
        handle TEXT NOT NULL, name TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`).run();
      try {
        await db.prepare('ALTER TABLE channels ADD COLUMN paused INTEGER NOT NULL DEFAULT 0').run();
      } catch (err) {
        if (!(err instanceof Error) || !/duplicate column name:\s*paused\b/i.test(err.message)) throw err;
      }
    })().catch(err => {
      channelsReady.delete(db);
      throw err;
    });
    channelsReady.set(db, ready);
  }
  await ready;
}

const shortsReady = new WeakMap<D1Database, Promise<void>>();
const UNMARKED_SHORTS = ['PcFQbfpZGo4', 'audio-1774725357797'];

async function ensureShorts(db: D1Database) {
  let ready = shortsReady.get(db);
  if (!ready) {
    ready = (async () => {
      const { results: cols } = await db.prepare('PRAGMA table_info(transcripts)').all<{ name: string }>();
      if (cols.some(c => c.name === 'is_short')) return;
      try {
        await db.prepare('ALTER TABLE transcripts ADD COLUMN is_short INTEGER NOT NULL DEFAULT 0').run();
      } catch (err) {
        if (!(err instanceof Error) || !/duplicate column name:\s*is_short\b/i.test(err.message)) throw err;
      }
      await db.prepare('UPDATE transcripts SET is_short = 1 WHERE video_id IN (?, ?)').bind(...UNMARKED_SHORTS).run();
    })().catch(err => {
      shortsReady.delete(db);
      throw err;
    });
    shortsReady.set(db, ready);
  }
  await ready;
}

const isShortUrl = (url: string): boolean => /^https?:\/\/(?:www\.|m\.)?youtube\.com\/shorts\//i.test(url);

function decodeChannelName(value: string): string {
  return value.replace(/&(?:amp|quot|apos|lt|gt|#39|#\d+|#x[0-9a-f]+);/gi, entity => {
    if (entity.startsWith('&#')) {
      const code = entity[2].toLowerCase() === 'x' ? parseInt(entity.slice(3), 16) : parseInt(entity.slice(2), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }
    return ({ '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>' }[entity.toLowerCase()] || entity);
  }).trim();
}

function isChannelName(name: string, handle: string | null): boolean {
  return !!name && !/^UC[A-Za-z0-9_-]{22}$/.test(name) && !name.startsWith('@') &&
    name !== (handle || '').replace(/^@/, '');
}

async function resolveYoutubeChannel(input: { id: string | null; handle: string | null }) {
  let { id, handle } = input;
  let name = '';
  let pageResolved = false;
  try {
    const page = await fetch(`https://www.youtube.com/${id ? 'channel/' + id : encodeURIComponent(handle!).replace('%40', '@')}`, {
      headers: { 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'SOCS=CAI' },
      signal: AbortSignal.timeout(15000),
    });
    if (!page.ok) throw new Error('Channel page unavailable');
    const html = await page.text();
    const resolvedId = html.match(/"externalId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/)?.[1] ||
      html.match(/"channelId"\s*:\s*"(UC[A-Za-z0-9_-]{22})"/)?.[1];
    if (!resolvedId || (id && resolvedId !== id)) throw new Error('Channel ID not found');
    id = resolvedId;
    pageResolved = true;
    const pageHandle = html.match(/"vanityChannelUrl"\s*:\s*"https?:\/\/(?:www\.)?youtube\.com\/(@[^"/]+)"/)?.[1];
    handle = parseChannelInput(pageHandle)?.handle || handle;
    const ogTag = html.match(/<meta\b(?=[^>]*\bproperty\s*=\s*["']og:title["'])[^>]*>/i)?.[0];
    const ogTitle = ogTag?.match(/\bcontent\s*=\s*(["'])(.*?)\1/i)?.[2];
    const jsonTitle = html.match(/"channelMetadataRenderer"\s*:\s*\{[^{}]*?"title"\s*:\s*("(?:[^"\\]|\\.)*")/)?.[1];
    const pageTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s*-\s*YouTube\s*$/i, '');
    name = [ogTitle, jsonTitle ? JSON.parse(jsonTitle) : '', pageTitle].filter(Boolean)
      .map(decodeChannelName).find(candidate => isChannelName(candidate, handle)) || '';
  } catch {
  }
  if (!id) throw new Error('Could not resolve this YouTube channel. Check the URL or handle and try again.');
  if (!name) {
    const feedName = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { signal: AbortSignal.timeout(15000) })
      .then(r => r.ok ? r.text() : '').then(xml => xml.match(/<author>\s*<name>([^<]+)<\/name>/)?.[1] || '').catch(() => '');
    const decoded = decodeChannelName(feedName);
    if (isChannelName(decoded, handle)) name = decoded;
  }
  if (!name && !pageResolved) throw new Error('Could not resolve this YouTube channel. Check the URL or handle and try again.');
  return { id, handle: handle || id, name: name || handle?.slice(1) || id };
}

async function addChannel(db: D1Database, { id, handle, platform }: { id: string | null; handle: string | null; platform: string }) {
  if (id) {
    const existing = await db.prepare('SELECT id, handle, name, platform, paused FROM channels WHERE id = ?').bind(id).first();
    if (existing) return { ...existing, already_exists: true };
  }
  let name = handle?.slice(1) || id;
  if (platform === 'youtube') ({ id, handle, name } = await resolveYoutubeChannel({ id, handle }));
  const inserted = await db.prepare('INSERT INTO channels (id, platform, handle, name) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
    .bind(id, platform, handle, name).run();
  const row = await db.prepare('SELECT id, handle, name, platform, paused FROM channels WHERE id = ?').bind(id).first();
  return { ...row, already_exists: inserted.meta.changes === 0 };
}

function audioBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  }
  return btoa(binary);
}

const ANALYSIS_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const AI_GATEWAY_ID = 'default';

const gatewayOptions = (task: 'transcription' | 'summarization' | 'classification') => ({
  gateway: {
    id: AI_GATEWAY_ID,
    skipCache: true,
    collectLog: true,
    metadata: { project: 'chromescribe', task },
  },
});

const textFromModelResponse = (result: TextGenerationResponse): string =>
  result?.response || result?.choices?.[0]?.message?.content || '';

interface ParsedVideo {
  platform: 'youtube' | 'tiktok' | 'x' | 'article';
  id: string;
  prefixedId: string;
}

const parseVideoUrl = (url: string): ParsedVideo | null => {
  let host: string;
  try { host = new URL(url).hostname; } catch { return null; }
  const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([a-zA-Z0-9_-]{11})/);
  if ((host === 'youtu.be' || /(?:^|\.)youtube\.com$/.test(host)) && ytMatch) return { platform: 'youtube', id: ytMatch[1], prefixedId: ytMatch[1] };

  const ttMatch = url.match(/tiktok\.com\/@[^/]+\/video\/(\d+)/);
  if (/(?:^|\.)tiktok\.com$/.test(host) && ttMatch) return { platform: 'tiktok', id: ttMatch[1], prefixedId: `tiktok:${ttMatch[1]}` };

  const xMatch = url.match(/(?:\/\/|\.)(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/);
  if (xMatch) return { platform: 'x', id: xMatch[1], prefixedId: `x:${xMatch[1]}` };

  if (/^https?:\/\//i.test(url)) {
    const id = hashUrl(url);
    return { platform: 'article', id, prefixedId: `article:${id}` };
  }

  return null;
};

const getThumbnailUrl = (parsed: ParsedVideo, noembedThumbnail?: string): string | null => {
  if (parsed.platform === 'youtube') {
    return `https://img.youtube.com/vi/${parsed.id}/mqdefault.jpg`;
  }
  return noembedThumbnail || null;
};

const formatDuration = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const LIST_COLUMNS = 'id, video_id, title, channel, duration, word_count, created_at, category, tags, is_short';
const LIST_PAGE_MAX = 500;

const listPage = (params: URLSearchParams): { limit: number; offset: number } | null => {
  if (!params.has('limit') && !params.has('offset')) return null;
  const limit = Number.parseInt(params.get('limit') ?? '', 10);
  const offset = Number.parseInt(params.get('offset') ?? '', 10);
  return {
    limit: Math.min(Math.max(Number.isNaN(limit) ? LIST_PAGE_MAX : limit, 1), LIST_PAGE_MAX),
    offset: Math.max(Number.isNaN(offset) ? 0 : offset, 0),
  };
};

const listItem = (t: Transcript) => ({
  ...t,
  is_short: !!t.is_short || t.video_id.startsWith('tiktok:'),
  duration_formatted: formatDuration(t.duration),
  created_at_formatted: new Date(t.created_at).toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit'
  })
});

const sha256Hex = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
};

const handleError = (error: any, status = 500): Response => {
  console.error('API Error:', error);
  return new Response(
    JSON.stringify({ success: false, error: error.message || 'Internal error' }),
    { status, headers: { 'Content-Type': 'application/json' } }
  );
};

const jsonResponse = (data: any, status = 200): Response => {
  return new Response(JSON.stringify({ success: true, data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
};

class AnalysisError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface AnalysisResult {
  id: string;
  summarized: true;
  classified: boolean;
  word_count: number;
  category?: string;
  tags?: string[];
  warning?: string;
}

const hasSummary = (markdown: string): boolean => /^##[ \t]+TL;DR[ \t]*$/m.test(markdown);

async function analyzeTranscript(env: Env, id: string): Promise<AnalysisResult> {
  const existing = await env.DB
    .prepare('SELECT srt_path, video_id, duration FROM transcripts WHERE id = ?')
    .bind(id)
    .first<{ srt_path: string; video_id: string; duration: number }>();
  if (!existing) throw new AnalysisError('Transcript not found', 404);

  const content = await env.TRANSCRIPTS.get(existing.srt_path);
  if (!content) throw new AnalysisError('Content file not found', 404);
  const rawMarkdown = await content.text();

  let newMarkdown: string;
  try {
    newMarkdown = await summarizeContent(rawMarkdown, env.AI, existing);
  } catch (e: any) {
    throw new AnalysisError(`Analysis failed during summarization: ${e.message}`, 502);
  }

  await env.TRANSCRIPTS.put(existing.srt_path, newMarkdown);
  const wordCount = newMarkdown.split(/\s+/).filter(w => w.length > 0).length;
  await env.DB
    .prepare('UPDATE transcripts SET word_count = ? WHERE id = ?')
    .bind(wordCount, id)
    .run();

  const { results: catRows } = await env.DB
    .prepare("SELECT DISTINCT category FROM transcripts WHERE category IS NOT NULL AND category != ''")
    .all<{ category: string }>();
  const existingCats = catRows.map(r => r.category).join(', ') || '(none yet)';

  try {
    const classification = await classifyContent(newMarkdown, existingCats, env.AI);
    await env.DB
      .prepare('UPDATE transcripts SET category = ?, tags = ? WHERE id = ?')
      .bind(classification.category, JSON.stringify(classification.tags), id)
      .run();
    return {
      id,
      summarized: true,
      classified: true,
      word_count: wordCount,
      category: classification.category,
      tags: classification.tags,
    };
  } catch (e: any) {
    console.error('Analysis classification failed:', e);
    return {
      id,
      summarized: true,
      classified: false,
      word_count: wordCount,
      warning: `Classification failed: ${e.message}`,
    };
  }
}

const REPAIR_WINDOW_DAYS = 14;
const REPAIR_CANDIDATE_LIMIT = 200;
const REPAIR_MAX_PER_RUN = 5;

async function repairMissingSummaries(env: Env): Promise<{ repaired: string[]; failed: string[] }> {
  const { results } = await env.DB
    .prepare("SELECT id, srt_path FROM transcripts WHERE created_at >= datetime('now', ?) ORDER BY id DESC LIMIT ?")
    .bind(`-${REPAIR_WINDOW_DAYS} days`, REPAIR_CANDIDATE_LIMIT)
    .all<{ id: string; srt_path: string }>();
  const recent = results || [];
  const missing: string[] = [];
  for (const row of recent) {
    if (missing.length >= REPAIR_MAX_PER_RUN) break;
    const stored = await env.TRANSCRIPTS.get(row.srt_path);
    if (!stored) continue;
    if (!hasSummary(await stored.text())) missing.push(row.id);
  }

  const outcomes = await Promise.allSettled(missing.map(id => analyzeTranscript(env, id)));
  const repaired = missing.filter((_, index) => outcomes[index].status === 'fulfilled');
  const failed = missing.filter((_, index) => outcomes[index].status === 'rejected');
  console.log(`Summary repair: ${repaired.length} repaired, ${failed.length} failed, ${recent.length} recent transcripts scanned`);
  return { repaired, failed };
}



function whisperToSRT(segments: WhisperResponse['segments']): string {
  if (!segments) return '';
  
  let srt = '';
  segments.forEach((seg, i) => {
    const start = formatSRTTime(seg.start);
    const end = formatSRTTime(seg.end);
    srt += `${i + 1}\n${start} --> ${end}\n${seg.text.trim()}\n\n`;
  });
  return srt;
}

function formatSRTTime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')},${ms.toString().padStart(3, '0')}`;
}

async function summarizeContent(content: string, ai: Ai, metadata: { video_id: string; duration: number }): Promise<string> {
  const firstSection = content.search(/^##\s/m);
  const header = (firstSection >= 0 ? content.slice(0, firstSection) : content).trimEnd();

  const bodyHeading = content.match(/^##\s+Full (Transcript|Article)\s*$/m);
  let bodyLabel = 'Transcript';
  let transcriptBody = '';
  if (bodyHeading) {
    bodyLabel = bodyHeading[1];
    const section = content.slice((bodyHeading.index ?? 0) + bodyHeading[0].length);
    const details = section.match(/<summary>[\s\S]*?<\/summary>([\s\S]*?)<\/details>/i);
    transcriptBody = details
      ? details[1].trim()
      : section.replace(/\n+---\n+\*[^\n]*\*\s*$/, '').trim();
  } else {
    transcriptBody = (firstSection >= 0 ? content.slice(firstSection) : content).trim();
  }

  if (!transcriptBody) throw new Error('No transcript content to summarize');

  const timed = !metadata.video_id.startsWith('article:') && metadata.duration > 0 && Number.isFinite(metadata.duration);
  const modelBody = addEstimatedTimestamps(transcriptBody, metadata.duration, metadata.video_id);
  const timestampRules = timed
    ? 'These timestamps are estimates. Copy timestamps ONLY from the supplied transcript markers, never invent them. Append the nearest relevant marker to every TL;DR bullet, Summary big point, downside, verdict, and next action. Also timestamp the bottom line. Talking Points timestamps must strictly increase; combine points sharing a marker.'
    : 'Do NOT include timestamps or time markers anywhere in your output. Talking Points use plain "- point" lines.';

  const systemPrompt =
    'You are a content summarizer. You turn a raw transcript or article into a structured, readable summary in markdown, shaped for a reader with ADHD: the answer first, numbered where work is involved, nothing wasted.';
  const userPrompt = `Summarize the content below. Output ONLY markdown with EXACTLY these three sections, in this order, and nothing else (no title, no preamble, no code fences):

${timestampRules}

## TL;DR

Take the FULL content below and run the i-have-adhd skill on it - the result of running the skill IS this section:

- First line: the single most important point or verdict, one plain sentence (not a bullet). Start with the claim itself. NEVER open with "The speaker", "The author", "The video", "This article", or anyone's name + "argues/explains/says".
  Bad: "The speaker argues that sleeping less than 6 hours hurts memory more than most people think."
  Good: "Under 6 hours of sleep cuts next-day recall by about 40%, and weekend catch-up sleep does not undo it."
- Then 3-5 bullets, each "- **Short label**: one sentence explaining the point." State what the content says as facts and findings. Do NOT rewrite them as instructions ("Use...", "Leverage...") unless the content is a tutorial or how-to.
- If the creator gives an opinion or verdict (good/bad, worth it or not, who it is for), include it.
- Specific numbers, names, and time references ("15 minutes", "3x the cost") - never vague ones ("a bit", "some work").
- Matter-of-fact. No hedging that adds no information, no idioms, no alarm.
- Only for tutorials or advice: end with one concrete thing the reader can do next. Never end with "watch the video", "read the full article", or similar.
- No preamble ("This video discusses..."), no recap, no closers ("Hope this helps"). Start with the answer, end when the answer is done.

---

## Summary

**Bottom line:** 1-2 sentences giving the verdict or central point.

**The big points:** A numbered list of 1-5 points (up to 7 when needed). Each uses "1. **Label.** 1-3 short sentences" with specific numbers from the content.

**Downsides:** 1-4 bullets ONLY if the content contains criticisms or limits. Omit this entire block otherwise.

**Verdict:** The creator's own conclusion in one sentence. Omit if there is none.

**Next:** One concrete action ONLY for tutorials or advice. Never "watch the video". Omit otherwise.

## Talking Points

Every major talking point in the order it appears, one line each. ${timed ? 'Use "- [m:ss] point" (or [h:mm:ss] past an hour).' : 'Use "- point".'}
No cap on the list; aim for one point per 30-60 seconds of content. Skip filler intros, outros, and sponsor reads unless substantive. Cover the whole content through its conclusion.

CONTENT:
${modelBody}`;

  const callModel = async (): Promise<string> => {
    const result = await ai.run(ANALYSIS_MODEL as any, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_completion_tokens: 8192,
      temperature: 0.2,
      chat_template_kwargs: { thinking: false },
    } as any, gatewayOptions('summarization') as any) as TextGenerationResponse;

    const raw = textFromModelResponse(result);
    if (!raw || typeof raw !== 'string') throw new Error('Workers AI returned no content');

    const start = raw.search(/^##[ \t]+TL;DR[ \t]*$/m);
    const headings = raw.slice(Math.max(0, start)).match(/^##[ \t]+[^\r\n]+/gm);
    if (start < 0 || headings?.map(h => h.replace(/^##[ \t]+/, '').trim()).join('|') !== 'TL;DR|Summary|Talking Points') {
      throw new Error('Workers AI output missing or misordered TL;DR / Summary / Talking Points sections');
    }
    return raw.slice(start).replace(/\n*```\s*$/, '').trim();
  };

  let summary: string;
  try {
    summary = await callModel();
  } catch {
    summary = await callModel();
  }

  return `${header}

${summary}

---

## Full ${bodyLabel}

<details>
<summary>Click to expand full ${bodyLabel.toLowerCase()}</summary>

${transcriptBody}

</details>
`;
}

async function classifyContent(
  content: string,
  existingCats: string,
  ai: Ai,
  forbiddenCategory = '',
): Promise<{ category: string; tags: string[] }> {
  const sample = content.slice(0, 12000);

  const systemPrompt = 'You are a content classifier.';
  const userPrompt = `Classify the content below. Respond with ONLY a JSON object and nothing else:

{"category": "<ONE short category, 1-3 words, Title Case>", "tags": ["<tag1>", "<tag2>", "<tag3>", "<tag4>", "<tag5>"]}

Category rules:
- PREFER reusing an existing category from this list if one fits: ${existingCats}
- Only invent a new one if none fit. Keep it short (1-3 words), Title Case (e.g. "AI Tools", "Claude Code", "Programming").
- Broad enough to group multiple videos - not specific to one video.
${forbiddenCategory ? `- FORBIDDEN category: "${forbiddenCategory}". Choose a narrower category instead.` : ''}

Tag rules:
- 3-5 specific topical tags (people, tools, techniques, products mentioned).
- Lowercase, short (1-3 words each), no hashtags.

CONTENT:
${sample}`;

  const callModel = async (): Promise<{ category: string; tags: string[] }> => {
    const result = await ai.run(ANALYSIS_MODEL as any, {
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      max_completion_tokens: 1024,
      temperature: 0.1,
      chat_template_kwargs: { thinking: false },
    } as any, gatewayOptions('classification') as any) as TextGenerationResponse;

    const raw = textFromModelResponse(result);
    if (!raw || typeof raw !== 'string') throw new Error('Workers AI returned no content');

    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Workers AI output had no JSON object');
    const parsed = JSON.parse(match[0]);
    const category = typeof parsed.category === 'string' ? parsed.category.trim() : '';
    const tags = Array.isArray(parsed.tags)
      ? parsed.tags.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => t.trim())
      : [];
    if (!category || tags.length === 0 || (forbiddenCategory && category.toLowerCase() === forbiddenCategory.toLowerCase())) {
      throw new Error('Workers AI response missing category/tags');
    }
    return { category, tags };
  };

  try {
    return await callModel();
  } catch {
    return await callModel();
  }
}

function spokenSummary(markdown: string): string {
  return markdown
    .split(/^##[ \t]+Full (?:Transcript|Article)\b/im)[0]
    .replace(/\*\*|`/g, '')
    .replace(/^[ \t]*(?:Source|Date|Type):.*$/gim, '')
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*---+[ \t]*$/gm, '')
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
    .replace(/https?:\/\/[^\s<>)]+/g, '')
    .replace(/[ \t]*\[\d+:\d{2}(?::\d{2})?\]/g, '')
    .replace(/^[ \t]*[-*][ \t]+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\bTL;DR\b/gi, 'Key points')
    .trim();
}

const SPEECH_CHUNK_CHARS = 600;
const SPEECH_PARALLEL = 6;

function speechChunks(text: string): string[] {
  const chunks = [];
  let chunk = '';
  const sentences = text.match(/[\s\S]+?(?:[.!?]+["’”')\]]*(?=\s|$)|$)/g) || [];
  for (const sentence of sentences) {
    let part = sentence.trim();
    if (!part) continue;
    if (chunk && chunk.length + part.length + 1 >= SPEECH_CHUNK_CHARS) {
      chunks.push(chunk);
      chunk = '';
    }
    while (part.length >= SPEECH_CHUNK_CHARS) {
      let end = part.lastIndexOf(' ', SPEECH_CHUNK_CHARS - 1);
      if (end <= 0) end = SPEECH_CHUNK_CHARS - 1;
      chunks.push(part.slice(0, end));
      part = part.slice(end).trim();
    }
    chunk = chunk ? chunk + ' ' + part : part;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

async function speak(env: Env, text: string): Promise<Uint8Array[]> {
  const chunks = speechChunks(text);
  const parts: Uint8Array[] = new Array(chunks.length);
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const index = next++;
      const response = await fetch('https://api.deepgram.com/v1/speak?model=aura-2-thalia-en&encoding=mp3', {
        method: 'POST',
        headers: {
          'Authorization': `Token ${env.DEEPGRAM_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text: chunks[index] }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length) throw new Error('Empty audio response');
      parts[index] = bytes;
    }
  };
  await Promise.all(Array.from({ length: SPEECH_PARALLEL }, worker));
  return parts;
}

const handleApi = async (request: Request, env: Env): Promise<Response> => {
  const url = new URL(request.url);
  const path = url.pathname.replace('/api/', '');

  try {
    if ((path === 'reports' && ['GET', 'POST'].includes(request.method)) ||
        (request.method === 'DELETE' && path.startsWith('reports/'))) {
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, channel TEXT NOT NULL, topic TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`).run();
      if (request.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT * FROM reports ORDER BY created_at DESC, rowid DESC').all();
        return jsonResponse(results);
      }
      if (request.method === 'DELETE') {
        const id = path.slice('reports/'.length);
        if (!/^[a-f0-9]{12}$/.test(id)) return handleError(new Error('Invalid report ID'), 400);
        const row = await env.DB.prepare('SELECT id FROM reports WHERE id = ?').bind(id).first();
        if (!row) return handleError(new Error('Report not found'), 404);
        await env.TRANSCRIPTS.delete(`reports/${id}.html`);
        await env.DB.prepare('DELETE FROM reports WHERE id = ?').bind(id).run();
        return jsonResponse({ deleted: true });
      }
      let body: any;
      try { body = await request.json(); } catch { return handleError(new Error('Invalid JSON body'), 400); }
      if (!body || ['title', 'channel', 'topic', 'html'].some(key =>
        typeof body[key] !== 'string' || !body[key].trim())) {
        return handleError(new Error('title, channel, topic and html must be non-empty strings'), 400);
      }
      if (new TextEncoder().encode(body.html).byteLength > 2 * 1024 * 1024) {
        return handleError(new Error('HTML exceeds 2 MB'), 400);
      }
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
      await env.TRANSCRIPTS.put(`reports/${id}.html`, body.html, { httpMetadata: { contentType: 'text/html; charset=utf-8' } });
      try {
        await env.DB.prepare('INSERT INTO reports (id, title, channel, topic) VALUES (?, ?, ?, ?)')
          .bind(id, body.title, body.channel, body.topic).run();
      } catch (err) {
        await env.TRANSCRIPTS.delete(`reports/${id}.html`);
        throw err;
      }
      return jsonResponse({ id, url: `https://chromescribe.yeoux.net/reports/${id}` });
    }

    if (request.method === 'GET' && path === 'debug') {
      return jsonResponse({
        message: 'Debug endpoint working',
        ai_binding: typeof env.AI !== 'undefined',
      });
    }

    if (request.method === 'GET' && path === 'stats') {
      let cursor: string | undefined;
      let totalBytes = 0;
      let totalObjects = 0;
      let mediaFiles = 0;
      let mediaBytes = 0;
      const groups: Record<string, { count: number; bytes: number }> = {};
      const mediaRe = /\.(mp4|webm|mkv|mov|avi|mp3|m4a|wav|aac|opus|flac)$/i;

      do {
        const listed = await env.TRANSCRIPTS.list({ cursor, limit: 1000 });
        for (const object of listed.objects) {
          const bytes = object.size || 0;
          const prefix = object.key.includes('/') ? `${object.key.split('/')[0]}/` : 'static';

          totalBytes += bytes;
          totalObjects += 1;
          if (!groups[prefix]) groups[prefix] = { count: 0, bytes: 0 };
          groups[prefix].count += 1;
          groups[prefix].bytes += bytes;

          if (mediaRe.test(object.key)) {
            mediaFiles += 1;
            mediaBytes += bytes;
          }
        }
        cursor = listed.truncated ? listed.cursor : undefined;
      } while (cursor);

      const transcriptCount = await env.DB
        .prepare('SELECT COUNT(*) AS n FROM transcripts')
        .first<{ n: number }>();
      const { results: categories } = await env.DB
        .prepare("SELECT category, COUNT(*) AS n FROM transcripts WHERE category IS NOT NULL AND category != '' GROUP BY category ORDER BY n DESC")
        .all<{ category: string; n: number }>();

      return jsonResponse({
        r2: { totalBytes, totalObjects, groups },
        media: { files: mediaFiles, bytes: mediaBytes },
        d1: { transcripts: transcriptCount?.n || 0, categories },
      });
    }

    if (request.method === 'GET' && path.startsWith('thumb/')) {
      const videoId = decodeURIComponent(path.replace('thumb/', ''));
      const r2Key = `thumbs/${videoId.replace(/[^a-zA-Z0-9_:-]/g, '_')}.jpg`;

      const cached = await env.TRANSCRIPTS.get(r2Key);
      if (cached) {
        return new Response(cached.body, {
          headers: {
            'Content-Type': cached.httpMetadata?.contentType || 'image/jpeg',
            'Cache-Control': 'public, max-age=31536000, immutable',
            'CDN-Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
      }

      let sourceUrl: string | null = null;
      if (videoId.startsWith('tiktok:')) {
        const row = await env.DB
          .prepare('SELECT thumbnail_url FROM transcripts WHERE video_id = ?')
          .bind(videoId)
          .first<{ thumbnail_url: string }>();
        sourceUrl = row?.thumbnail_url || null;
      } else {
        sourceUrl = `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`;
      }

      if (!sourceUrl) {
        return new Response('Not found', { status: 404 });
      }

      try {
        const imgRes = await fetch(sourceUrl);
        if (!imgRes.ok) throw new Error('Fetch failed');
        const imgData = await imgRes.arrayBuffer();
        const contentType = imgRes.headers.get('content-type') || 'image/jpeg';

        await env.TRANSCRIPTS.put(r2Key, imgData, {
          httpMetadata: { contentType },
        });

        return new Response(imgData, {
          headers: {
            'Content-Type': contentType,
            'Cache-Control': 'public, max-age=31536000, immutable',
            'CDN-Cache-Control': 'public, max-age=31536000, immutable',
          },
        });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    }

    if (path === 'channels' && ['GET', 'POST'].includes(request.method)) {
      await ensureChannels(env.DB);
      if (request.method === 'GET') {
        const { results } = await env.DB.prepare(`SELECT channels.id, handle, name, platform, paused, COALESCE(counts.transcripts, 0) AS transcripts
          FROM channels LEFT JOIN (SELECT channel, COUNT(*) AS transcripts FROM transcripts GROUP BY channel) counts
          ON counts.channel = channels.name${url.searchParams.get('active') === '1' ? ' WHERE paused = 0' : ''} ORDER BY created_at, name`).all();
        return jsonResponse(results);
      }

      let body: any;
      try { body = await request.json(); } catch {
        return handleError(new Error('Invalid JSON body'), 400);
      }
      const parsed = parseChannelInput(body?.input);
      if (!parsed) return handleError(new Error('Enter a YouTube channel URL, @handle, UC channel ID, or TikTok profile'), 400);
      try {
        return jsonResponse(await addChannel(env.DB, parsed));
      } catch (err) {
        return handleError(err, 400);
      }
    }

    if (request.method === 'GET' && path === 'creators') {
      const ids = parseCreatorIds(url.searchParams.get('ids'));
      if (!ids) return handleError(new Error(`ids must be 1 to ${CREATOR_IDS_MAX} transcript IDs`), 400);
      await ensureChannels(env.DB);
      return jsonResponse(await listCreators(env, ids));
    }

    if (request.method === 'POST' && /^transcripts\/\d+\/subscribe$/.test(path)) {
      await ensureChannels(env.DB);
      try {
        const result = await subscribeToCreator(env, Number(path.split('/')[1]), (creator: any) => addChannel(env.DB, creator));
        return result.error ? handleError(new Error(result.error), result.status) : jsonResponse(result.data);
      } catch (err) {
        return handleError(err, 400);
      }
    }

    if (request.method === 'POST' && path.startsWith('channels/') && path.endsWith('/refresh')) {
      let id: string;
      try { id = decodeURIComponent(path.slice('channels/'.length, -'/refresh'.length)); } catch {
        return handleError(new Error('Invalid channel ID'), 400);
      }
      if (parseChannelInput(id)?.id !== id) return handleError(new Error('Invalid channel ID'), 400);
      await ensureChannels(env.DB);
      const row = await env.DB.prepare('SELECT id, handle, name, platform, paused FROM channels WHERE id = ?')
        .bind(id).first<{ id: string; handle: string; name: string; platform: string; paused: number }>();
      if (!row) return handleError(new Error('Channel not found'), 404);
      if (row.platform === 'tiktok') return jsonResponse(row);
      const body: any = await request.json().catch(() => null);
      const hint = typeof body?.handle === 'string' ? parseChannelInput(body.handle) : null;
      const hintHandle = hint?.platform === 'youtube' && !hint.id ? hint.handle : null;
      let resolved;
      try {
        resolved = await resolveYoutubeChannel({ id, handle: row.handle.startsWith('@') ? row.handle : null });
      } catch (err) {
        if (!hintHandle) return handleError(err, 400);
        resolved = { handle: hintHandle, name: row.name };
      }
      const handle = resolved.handle.startsWith('@') ? resolved.handle : hintHandle;
      const name = isChannelName(resolved.name, handle || row.handle) ? resolved.name : null;
      await env.DB.prepare('UPDATE channels SET handle = COALESCE(?, handle), name = COALESCE(?, name) WHERE id = ?')
        .bind(handle, name, id).run();
      const updated = await env.DB.prepare('SELECT id, handle, name, platform, paused FROM channels WHERE id = ?').bind(id).first();
      return jsonResponse(updated);
    }

    if (['DELETE', 'PATCH'].includes(request.method) && path.startsWith('channels/')) {
      let id: string;
      try { id = decodeURIComponent(path.slice('channels/'.length)); } catch {
        return handleError(new Error('Invalid channel ID'), 400);
      }
      if (parseChannelInput(id)?.id !== id) return handleError(new Error('Invalid channel ID'), 400);
      await ensureChannels(env.DB);
      if (request.method === 'PATCH') {
        let body: any;
        try { body = await request.json(); } catch {
          return handleError(new Error('Invalid JSON body'), 400);
        }
        if (!body || Array.isArray(body) || typeof body.paused !== 'boolean' || Object.keys(body).length !== 1) {
          return handleError(new Error('Expected {paused: true|false}'), 400);
        }
        const result = await env.DB.prepare('UPDATE channels SET paused = ? WHERE id = ?').bind(body.paused ? 1 : 0, id).run();
        if (!result.meta.changes) return handleError(new Error('Channel not found'), 404);
        const row = await env.DB.prepare('SELECT id, handle, name, platform, paused FROM channels WHERE id = ?').bind(id).first();
        return jsonResponse(row);
      }
      const result = await env.DB.prepare('DELETE FROM channels WHERE id = ?').bind(id).run();
      if (!result.meta.changes) return handleError(new Error('Channel not found'), 404);
      return jsonResponse({ deleted: true });
    }

    if (request.method === 'GET' && path === 'categories') {
      const { results } = await env.DB
        .prepare("SELECT category, COUNT(*) as count FROM transcripts WHERE category IS NOT NULL AND category != '' GROUP BY category ORDER BY count DESC")
        .all<{ category: string; count: number }>();
      return jsonResponse(results);
    }

    if (request.method === 'GET' && (path === 'transcripts' || path === '')) {
      const around = url.searchParams.get('around');
      if (around) {
        const current = await env.DB
          .prepare('SELECT id, created_at FROM transcripts WHERE id = ?')
          .bind(Number.parseInt(around, 10))
          .first<{ id: number; created_at: string }>();
        if (!current) return handleError(new Error('Transcript not found'), 404);
        const newerWhere = 'created_at > ? OR (created_at = ? AND id > ?)';
        const olderWhere = 'created_at < ? OR (created_at = ? AND id < ?)';
        const [prev, next, newer, total] = await Promise.all([
          env.DB.prepare(`SELECT id FROM transcripts WHERE ${newerWhere} ORDER BY created_at ASC, id ASC LIMIT 1`)
            .bind(current.created_at, current.created_at, current.id).first<{ id: number }>(),
          env.DB.prepare(`SELECT id FROM transcripts WHERE ${olderWhere} ORDER BY created_at DESC, id DESC LIMIT 1`)
            .bind(current.created_at, current.created_at, current.id).first<{ id: number }>(),
          env.DB.prepare(`SELECT COUNT(*) AS n FROM transcripts WHERE ${newerWhere}`)
            .bind(current.created_at, current.created_at, current.id).first<{ n: number }>(),
          env.DB.prepare('SELECT COUNT(*) AS total FROM transcripts').first<{ total: number }>(),
        ]);
        return jsonResponse({
          prev: prev?.id ?? null,
          next: next?.id ?? null,
          index: newer?.n ?? 0,
          total: total?.total ?? 0,
        });
      }
      await ensureShorts(env.DB);
      const requestedVideoId = url.searchParams.get('video_id');
      const page = requestedVideoId ? null : listPage(url.searchParams);
      const statement = requestedVideoId
        ? env.DB.prepare('SELECT * FROM transcripts WHERE video_id = ?').bind(requestedVideoId)
        : page
          ? env.DB.prepare(`SELECT ${LIST_COLUMNS} FROM transcripts ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).bind(page.limit, page.offset)
          : env.DB.prepare('SELECT * FROM transcripts ORDER BY created_at DESC');
      const [{ results }, count] = await Promise.all([
        statement.all<Transcript>(),
        page ? env.DB.prepare("SELECT COUNT(*) AS total, COALESCE(SUM(is_short = 1 OR video_id LIKE 'tiktok:%'), 0) AS shorts FROM transcripts").first<{ total: number; shorts: number }>() : null,
      ]);
      const body = JSON.stringify({
        success: true,
        data: results.map(listItem),
        ...(count ? { total: count.total, shorts: count.shorts } : {}),
      });
      const etag = `"${await sha256Hex(body)}"`;
      const headers = { ETag: etag, 'Cache-Control': 'private, no-cache' };
      if (request.headers.get('If-None-Match')?.replace(/^W\//, '') === etag) return new Response(null, { status: 304, headers });
      return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json' } });
    }

    if (request.method === 'GET' && /^transcripts\/\d+\/source$/.test(path)) {
      return transcriptSourceResponse(env, path.split('/')[1]);
    }

    if (request.method === 'GET' && path.startsWith('transcripts/')) {
      const parts = path.split('/');
      if (parts.length === 2) {
        const id = parts[1];
        const result = await env.DB
          .prepare('SELECT * FROM transcripts WHERE id = ?')
          .bind(id)
          .first<Transcript>();
        
        if (!result) {
          return handleError(new Error('Transcript not found'), 404);
        }
        return jsonResponse(result);
      }
    }

    if (request.method === 'GET' && path.startsWith('transcript/') && path.endsWith('/content')) {
      const parts = path.split('/');
      const id = parts[1];
      const result = await env.DB
        .prepare('SELECT srt_path FROM transcripts WHERE id = ?')
        .bind(id)
        .first<{ srt_path: string }>();
      
      if (!result) {
        return handleError(new Error('Transcript not found'), 404);
      }

      const content = await env.TRANSCRIPTS.get(result.srt_path);
      if (!content) {
        return handleError(new Error('Content file not found'), 404);
      }

      return new Response(content.body, {
        headers: { 'Content-Type': 'text/plain' },
      });
    }

    if (request.method === 'GET' && /^speak\/[^/]+$/.test(path)) {
      const id = path.split('/')[1];
      const result = await env.DB
        .prepare('SELECT srt_path FROM transcripts WHERE id = ?')
        .bind(id)
        .first<{ srt_path: string }>();
      if (!result) return handleError(new Error('Transcript not found'), 404);

      const content = await env.TRANSCRIPTS.get(result.srt_path);
      if (!content) return handleError(new Error('Content file not found'), 404);
      const text = spokenSummary(await content.text());
      if (!text) return handleError(new Error('No summary text to read aloud'), 422);

      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 16);
      const key = `tts/${id}-${hash}.mp3`;
      const cached = await env.TRANSCRIPTS.get(key);
      let audio: Uint8Array;
      if (cached) {
        audio = new Uint8Array(await cached.arrayBuffer());
      } else {
        let parts: Uint8Array[];
        try {
          parts = await speak(env, text);
        } catch (error: any) {
          return handleError(new Error(`Deepgram speech generation failed: ${error.message}`), 502);
        }
        audio = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
        let offset = 0;
        for (const part of parts) {
          audio.set(part, offset);
          offset += part.length;
        }
        await env.TRANSCRIPTS.put(key, audio, { httpMetadata: { contentType: 'audio/mpeg' } });
      }

      const headers = {
        'Content-Type': 'audio/mpeg',
        'Content-Length': String(audio.length),
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable',
      };
      const range = request.headers.get('Range')?.match(/^bytes=(\d*)-(\d*)$/);
      if (range && (range[1] || range[2])) {
        const start = range[1] ? Number(range[1]) : Math.max(0, audio.length - Number(range[2]));
        const end = range[1] && range[2] ? Math.min(Number(range[2]), audio.length - 1) : audio.length - 1;
        if (start > end || start >= audio.length) {
          return new Response(null, { status: 416, headers: { ...headers, 'Content-Length': '0', 'Content-Range': `bytes */${audio.length}` } });
        }
        return new Response(audio.slice(start, end + 1), {
          status: 206,
          headers: { ...headers, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${audio.length}` },
        });
      }
      return new Response(audio, { headers });
    }

    if (request.method === 'POST' && path === 'whisper') {
      const formData = await request.formData();
      const audioField = formData.get('audio') as File;
      if (!audioField || audioField.size === 0) {
        return handleError(new Error('Audio file is required'), 400);
      }
      const audioBuffer = await audioField.arrayBuffer();
      try {
        const audioB64 = audioBase64(audioBuffer);
        const result = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
          audio: audioB64,
        }, gatewayOptions('transcription') as any) as WhisperResponse;
        return jsonResponse({ text: result.text });
      } catch (e: any) {
        return handleError(new Error(`Whisper failed: ${e.message}`), 500);
      }
    }

    if (request.method === 'POST' && path === 'transcribe') {
      await ensureShorts(env.DB);
      const contentType = request.headers.get('content-type') || '';
      
      if (contentType.includes('application/json')) {
        const body = await request.json();
        const { url: videoUrl, title, srt_content, markdown_content } = body;

        if (!videoUrl) {
          return handleError(new Error('URL is required'), 400);
        }

        let parsed = parseVideoUrl(videoUrl);
        if (!parsed) {
          return handleError(new Error('Unsupported video URL'), 400);
        }
        if (parsed.platform === 'x' && !/\*\*Type:\*\*\s*Video/.test(markdown_content || '')) {
          const id = hashUrl(videoUrl);
          parsed = { platform: 'article', id, prefixedId: `article:${id}` };
        }

        const videoId = parsed.prefixedId;

        const existing = await env.DB
          .prepare('SELECT id, title FROM transcripts WHERE video_id = ?')
          .bind(videoId)
          .first<{ id: number; title: string }>();

        if (existing) {
          return jsonResponse({
            id: existing.id,
            video_id: videoId,
            title: existing.title,
            already_exists: true,
            view_url: `https://chromescribe.yeoux.net/transcript.html?id=${existing.id}`,
            message: `Already transcribed: "${existing.title}". Delete it first to retranscribe.`,
          }, 200);
        }

        if (markdown_content) {
          const wordCount = markdown_content.split(/\s+/).filter(w => w.length > 0).length;

          const mdTitleMatch = markdown_content.match(/^#\s+(.+)$/m);
          let mdTitle = mdTitleMatch ? mdTitleMatch[1].trim() : null;

          const srtPath = `content/${parsed.id}.md`;
          await env.TRANSCRIPTS.put(srtPath, markdown_content);

          let videoTitle = title || mdTitle || `Video ${parsed.id}`;
          let videoChannel =
            parsed.platform === 'tiktok' ? 'TikTok' :
            parsed.platform === 'x' ? 'X' :
            parsed.platform === 'article' ? 'Article' : 'YouTube';
          let noembedThumbnail: string | undefined;

          try {
            if (parsed.platform === 'x') {
            } else
            if (parsed.platform === 'article') {
              try {
                videoChannel = new URL(videoUrl).hostname.replace(/^www\./, '');
              } catch {}
              videoTitle = mdTitle || title || videoTitle;
            } else if (parsed.platform === 'tiktok') {
              const infoRes = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(videoUrl)}`);
              if (infoRes.ok) {
                const info = await infoRes.json() as any;
                videoTitle = info.title || videoTitle;
                videoChannel = info.author_name || videoChannel;
                noembedThumbnail = info.thumbnail_url;
              }
            } else {
              const infoRes = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(videoUrl)}`);
              if (infoRes.ok) {
                const info = await infoRes.json() as any;
                if (!info.error) {
                  const genericTitle = !mdTitle || /^(Video Transcript|Untitled|Video [A-Za-z0-9_-]+)$/i.test(mdTitle);
                  if (genericTitle || title) {
                    videoTitle = info.title || videoTitle;
                  }
                  videoChannel = info.author_name || videoChannel;
                  noembedThumbnail = info.thumbnail_url;
                }
              }
            }
          } catch (e) {}

          const result = await env.DB
            .prepare(`
              INSERT INTO transcripts (video_id, title, channel, duration, srt_path, word_count, thumbnail_url, is_short)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `)
            .bind(
              videoId,
              videoTitle,
              videoChannel,
              Math.round(wordCount / 2.5),
              srtPath,
              wordCount,
              getThumbnailUrl(parsed, noembedThumbnail),
              isShortUrl(videoUrl) ? 1 : 0
            )
            .run();

          const transcriptId = result.meta?.last_row_id;
          return jsonResponse({
            id: transcriptId,
            video_id: videoId,
            title: videoTitle,
            view_url: `https://chromescribe.yeoux.net/transcript.html?id=${transcriptId}`,
          }, 201);
        }

        return jsonResponse({
          video_id: videoId,
          message: 'Download locally with yt-dlp and upload the audio.',
          instructions: {
            step1: `yt-dlp -x --audio-format mp3 -o "audio.mp3" "${videoUrl}"`,
            step2: 'Upload the audio file to /api/upload for transcription',
          }
        });
      }

      if (contentType.includes('multipart/form-data')) {
        let formData;
        try {
          formData = await request.formData();
        } catch (e: any) {
          return handleError(new Error(`FormData parsing failed: ${e.message}`), 400);
        }
        
        const audioField = formData.get('audio');
        const videoUrlField = formData.get('url');
        const titleField = formData.get('title');
        
        console.log('audioField:', audioField);
        console.log('audioField type:', typeof audioField);
        console.log('audioField constructor:', audioField?.constructor?.name);
        console.log('audioField instanceof File:', audioField instanceof File);
        
        if (!audioField) {
          return handleError(new Error('Audio file is required'), 400);
        }
        
        if (typeof audioField !== 'object') {
          return handleError(new Error(`Audio data must be an object, got: ${typeof audioField}`), 400);
        }
        
        const audioFile = audioField as File;
        
        if (audioFile.size === 0) {
          return handleError(new Error('Audio file is empty'), 400);
        }
        
        const audioData = audioField as File;
        const videoUrl = videoUrlField ? String(videoUrlField) : '';
        const title = titleField ? String(titleField) : 'Untitled';
        
        let videoId: string;
        let parsedUpload: ParsedVideo | null = null;
        if (videoUrl) {
          parsedUpload = parseVideoUrl(videoUrl);
          videoId = parsedUpload ? parsedUpload.prefixedId : `audio-${Date.now()}`;
        } else {
          videoId = `audio-${Date.now()}`;
        }
        console.log('Video ID:', videoId);

        if (!audioData) {
          return handleError(new Error('Audio file required'), 400);
        }

        let audioBuffer: ArrayBuffer;
        if (typeof audioData === 'string') {
          const binary = atob(audioData);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          audioBuffer = bytes.buffer;
        } else {
          audioBuffer = await (audioData as File).arrayBuffer();
        }

        console.log('Checking duplicate for videoId:', videoId);
        if (videoId && !videoId.startsWith('audio-')) {
          const existing = await env.DB
            .prepare('SELECT id, title FROM transcripts WHERE video_id = ?')
            .bind(videoId)
            .first<{ id: number; title: string }>();
          if (existing) {
            return jsonResponse({
              id: existing.id,
              video_id: videoId,
              title: existing.title,
              already_exists: true,
              view_url: `https://chromescribe.yeoux.net/transcript.html?id=${existing.id}`,
              message: `Already transcribed: "${existing.title}". Delete it first to retranscribe.`,
            }, 200);
          }
        }
        console.log('No duplicate found, proceeding with transcription');

        console.log(`Transcribing audio with Cloudflare AI, buffer size: ${audioBuffer.byteLength}`);
        let transcript: WhisperResponse;
        try {
          const audioB64 = audioBase64(audioBuffer);
          transcript = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
            audio: audioB64,
          }, gatewayOptions('transcription') as any) as WhisperResponse;
          console.log('Transcription complete, text length:', transcript.text?.length);
        } catch (e: any) {
          console.error('Transcription error:', e);
          return handleError(new Error(`Transcription failed: ${e.message}`), 500);
        }

        const wordCount = transcript.text.split(/\s+/).filter(w => w.length > 0).length;
        const srtContent = transcript.segments ? whisperToSRT(transcript.segments) : '';
        
        const markdownContent = `# ${title}

**Source:** ${videoUrl || 'Audio upload'}
**Date:** ${new Date().toISOString().split('T')[0]}
**Type:** Video Transcription

---

## Full Transcript

${srtContent || transcript.text}

---

*Transcribed with Cloudflare Workers AI*
`;

        const srtPath = `content/${parsedUpload ? parsedUpload.id : videoId}.md`;
        await env.TRANSCRIPTS.put(srtPath, markdownContent);

        let videoTitle = title;
        let videoChannel = parsedUpload?.platform === 'tiktok' ? 'TikTok' : 'YouTube';
        let noembedThumb: string | undefined;

        if (videoUrl) {
          try {
            if (parsedUpload?.platform === 'tiktok') {
              const infoRes = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(videoUrl)}`);
              if (infoRes.ok) {
                const info = await infoRes.json() as any;
                videoTitle = info.title || videoTitle;
                videoChannel = info.author_name || videoChannel;
                noembedThumb = info.thumbnail_url;
              }
            } else {
              const infoRes = await fetch(`https://noembed.com/embed?url=${encodeURIComponent(videoUrl)}`);
              if (infoRes.ok) {
                const info = await infoRes.json() as any;
                if (!info.error) {
                  videoTitle = info.title || videoTitle;
                  videoChannel = info.author_name || videoChannel;
                  noembedThumb = info.thumbnail_url;
                }
              }
            }
          } catch (e) {
            console.log('Failed to get video info:', e);
          }
        }

        const thumbnailUrl = parsedUpload
          ? getThumbnailUrl(parsedUpload, noembedThumb)
          : null;
        const result = await env.DB
          .prepare(`
            INSERT INTO transcripts (video_id, title, channel, duration, srt_path, word_count, thumbnail_url, is_short)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .bind(
            videoId,
            videoTitle,
            videoChannel,
            Math.round(wordCount / 2.5),
            srtPath,
            wordCount,
            thumbnailUrl,
            isShortUrl(videoUrl) ? 1 : 0
          )
          .run();

        const transcriptId = result.meta?.last_row_id;
        let enrichedMarkdown = markdownContent;
        let finalWordCount = wordCount;
        let summarized = false;
        let classified = false;
        let category: string | null = null;
        let tags: string[] = [];
        const enrichmentErrors: string[] = [];

        if (transcriptId) {
          try {
            enrichedMarkdown = await summarizeContent(markdownContent, env.AI, { video_id: videoId, duration: Math.round(wordCount / 2.5) });
            await env.TRANSCRIPTS.put(srtPath, enrichedMarkdown);
            const enrichedWordCount = enrichedMarkdown.split(/\s+/).filter(w => w.length > 0).length;
            finalWordCount = enrichedWordCount;
            await env.DB
              .prepare('UPDATE transcripts SET word_count = ? WHERE id = ?')
              .bind(enrichedWordCount, transcriptId)
              .run();
            summarized = true;
          } catch (e: any) {
            console.error('Automatic summarization failed:', e);
            enrichmentErrors.push(`Summarization: ${e.message}`);
          }

          try {
            const { results: catRows } = await env.DB
              .prepare("SELECT DISTINCT category FROM transcripts WHERE category IS NOT NULL AND category != ''")
              .all<{ category: string }>();
            const existingCats = catRows.map(row => row.category).join(', ') || '(none yet)';
            const classification = await classifyContent(
              enrichedMarkdown,
              existingCats,
              env.AI,
            );
            category = classification.category;
            tags = classification.tags;
            await env.DB
              .prepare('UPDATE transcripts SET category = ?, tags = ? WHERE id = ?')
              .bind(category, JSON.stringify(tags), transcriptId)
              .run();
            classified = true;
          } catch (e: any) {
            console.error('Automatic classification failed:', e);
            enrichmentErrors.push(`Classification: ${e.message}`);
          }
        }

        return jsonResponse({
          id: transcriptId,
          video_id: videoId,
          title: videoTitle,
          channel: videoChannel,
          word_count: finalWordCount,
          transcript_preview: transcript.text.substring(0, 500),
          summarized,
          classified,
          category,
          tags,
          enrichment_errors: enrichmentErrors,
          view_url: `https://chromescribe.yeoux.net/transcript.html?id=${transcriptId}`,
        }, 201);
      }

      return handleError(new Error('Invalid request'), 400);
    }

    if (request.method === 'DELETE' && path.startsWith('transcripts/')) {
      const parts = path.split('/');
      if (parts.length === 2) {
        const id = parts[1];
        
        const transcript = await env.DB
          .prepare('SELECT srt_path FROM transcripts WHERE id = ?')
          .bind(id)
          .first<{ srt_path: string }>();

        if (!transcript) {
          return handleError(new Error('Transcript not found'), 404);
        }

        await env.TRANSCRIPTS.delete(transcript.srt_path);

        await env.DB
          .prepare('DELETE FROM transcripts WHERE id = ?')
          .bind(id)
          .run();

        return jsonResponse({ deleted: true });
      }
    }

    if (request.method === 'PUT' && path.startsWith('transcripts/')) {
      const parts = path.split('/');
      if (parts.length === 2) {
        const id = parts[1];

        const existing = await env.DB
          .prepare('SELECT srt_path, video_id FROM transcripts WHERE id = ?')
          .bind(id)
          .first<{ srt_path: string; video_id: string }>();

        if (!existing) {
          return handleError(new Error('Transcript not found'), 404);
        }

        const body = await request.json() as any;
        const { markdown_content, title, category, tags } = body;

        if (markdown_content) {
          await env.TRANSCRIPTS.put(existing.srt_path, markdown_content);
          const wordCount = markdown_content.split(/\s+/).filter((w: string) => w.length > 0).length;
          await env.DB
            .prepare('UPDATE transcripts SET word_count = ? WHERE id = ?')
            .bind(wordCount, id)
            .run();
        }

        if (title) {
          await env.DB
            .prepare('UPDATE transcripts SET title = ? WHERE id = ?')
            .bind(title, id)
            .run();
        }

        if (category !== undefined) {
          await env.DB
            .prepare('UPDATE transcripts SET category = ? WHERE id = ?')
            .bind(category, id)
            .run();
        }

        if (tags !== undefined) {
          const tagsJson = Array.isArray(tags) ? JSON.stringify(tags) : tags;
          await env.DB
            .prepare('UPDATE transcripts SET tags = ? WHERE id = ?')
            .bind(tagsJson, id)
            .run();
        }

        return jsonResponse({ id, updated: true });
      }
    }

    if (request.method === 'POST' && path.startsWith('transcripts/') && path.endsWith('/analyze')) {
      const parts = path.split('/');
      if (parts.length === 3) {
        try {
          return jsonResponse(await analyzeTranscript(env, parts[1]));
        } catch (e: any) {
          return handleError(e, e instanceof AnalysisError ? e.status : 502);
        }
      }
    }

    if (request.method === 'POST' && path.startsWith('transcripts/') && path.endsWith('/summarize')) {
      const parts = path.split('/');
      if (parts.length === 3) {
        const id = parts[1];

        const existing = await env.DB
          .prepare('SELECT srt_path, video_id, duration FROM transcripts WHERE id = ?')
          .bind(id)
          .first<{ srt_path: string; video_id: string; duration: number }>();
        if (!existing) {
          return handleError(new Error('Transcript not found'), 404);
        }

        const content = await env.TRANSCRIPTS.get(existing.srt_path);
        if (!content) {
          return handleError(new Error('Content file not found'), 404);
        }
        const rawMarkdown = await content.text();

        let newMarkdown: string;
        try {
          newMarkdown = await summarizeContent(rawMarkdown, env.AI, existing);
        } catch (e: any) {
          return handleError(new Error(`Summarization failed: ${e.message}`), 502);
        }

        await env.TRANSCRIPTS.put(existing.srt_path, newMarkdown);
        const wordCount = newMarkdown.split(/\s+/).filter(w => w.length > 0).length;
        await env.DB
          .prepare('UPDATE transcripts SET word_count = ? WHERE id = ?')
          .bind(wordCount, id)
          .run();

        return jsonResponse({ id, summarized: true, word_count: wordCount });
      }
    }

    if (request.method === 'POST' && path.startsWith('transcripts/') && path.endsWith('/classify')) {
      const parts = path.split('/');
      if (parts.length === 3) {
        const id = parts[1];

        const existing = await env.DB
          .prepare('SELECT srt_path FROM transcripts WHERE id = ?')
          .bind(id)
          .first<{ srt_path: string }>();
        if (!existing) {
          return handleError(new Error('Transcript not found'), 404);
        }

        let forbiddenCategory = '';
        if ((request.headers.get('content-type') || '').includes('application/json')) {
          const body = await request.json() as any;
          forbiddenCategory = typeof body?.exclude_category === 'string' ? body.exclude_category.trim() : '';
        }

        const content = await env.TRANSCRIPTS.get(existing.srt_path);
        if (!content) {
          return handleError(new Error('Content file not found'), 404);
        }
        const rawMarkdown = await content.text();

        const { results: catRows } = await env.DB
          .prepare("SELECT DISTINCT category FROM transcripts WHERE category IS NOT NULL AND category != ''")
          .all<{ category: string }>();
        const existingCats = catRows
          .map(r => r.category)
          .filter(category => !forbiddenCategory || category.toLowerCase() !== forbiddenCategory.toLowerCase())
          .join(', ') || '(none yet)';

        let classification: { category: string; tags: string[] };
        try {
          classification = await classifyContent(rawMarkdown, existingCats, env.AI, forbiddenCategory);
        } catch (e: any) {
          return handleError(new Error(`Classification failed: ${e.message}`), 502);
        }

        await env.DB
          .prepare('UPDATE transcripts SET category = ?, tags = ? WHERE id = ?')
          .bind(classification.category, JSON.stringify(classification.tags), id)
          .run();

        return jsonResponse({ id, classified: true, category: classification.category, tags: classification.tags });
      }
    }



    if (request.method === 'POST' && path === 'queue') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return handleError(new Error('Invalid JSON body'), 400);
      }
      const sharedUrl =
        body && typeof (body as any).url === 'string' ? (body as any).url : '';

      const result = await enqueueSharedUrl(env.DB, sharedUrl);
      if (result.error) return handleError(new Error(result.error), result.status);
      return jsonResponse(result.data, result.status);
    }

    if (request.method === 'GET' && path === 'queue') {
      const result = await listPendingQueue(env.DB, url.searchParams);
      if (result.error) return handleError(new Error(result.error), result.status);
      return jsonResponse(result.data);
    }

    if (request.method === 'GET' && path === 'queue/all') {
      const result = await listAllQueue(env.DB, url.searchParams);
      if (result.error) return handleError(new Error(result.error), result.status);
      return jsonResponse(result.data);
    }

    if (['PUT', 'DELETE'].includes(request.method) && path.startsWith('queue/')) {
      const id = path.slice('queue/'.length);
      if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) < 1) {
        return handleError(new Error('Invalid queue id'), 400);
      }
      let result;
      if (request.method === 'DELETE') {
        result = await deleteQueue(env.DB, Number(id));
      } else {
        let body: unknown;
        try {
          body = await request.json();
        } catch {
          return handleError(new Error('Invalid JSON body'), 400);
        }
        result = await updateQueue(env.DB, Number(id), body);
      }
      if (result.error) return handleError(new Error(result.error), result.status);
      return jsonResponse(result.data, result.status);
    }

    if (request.method === 'GET' && path === 'search') {
      const query = url.searchParams.get('q') || '';
      
      if (!query) {
        return handleError(new Error('Search query required'), 400);
      }

      const { results } = await env.DB
        .prepare(`
          SELECT * FROM transcripts 
          WHERE title LIKE ? OR channel LIKE ? OR video_id LIKE ?
          ORDER BY created_at DESC
        `)
        .bind(`%${query}%`, `%${query}%`, `%${query}%`)
        .all<Transcript>();

      return jsonResponse(results);
    }

    return handleError(new Error('Endpoint not found'), 404);

  } catch (error: any) {
    return handleError(error);
  }
};

export default {
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    await repairMissingSummaries(env);
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { Allow: 'GET, POST, PUT, PATCH, DELETE, OPTIONS' } });
    }

    if (url.pathname.startsWith('/api/')) {
      const denied = await accessGate(request, env);
      if (denied) return denied;
      const updaterResponse = await handleAndroidUpdates(request, env);
      if (updaterResponse) return updaterResponse;
      return handleApi(request, env);
    }

    if (/^\/reports\/[a-f0-9]{12}$/.test(url.pathname)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
      const object = await env.TRANSCRIPTS.get(`${url.pathname.slice(1)}.html`);
      if (!object) return new Response('Report not found', { status: 404 });
      return new Response(request.method === 'HEAD' ? null : object.body, { headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'none'; script-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox allow-popups allow-popups-to-escape-sandbox;",
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      } });
    }

    const CSP_HEADER = "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.youtube.com; frame-src https: data:; connect-src 'self' https://chromescribe.yeoux.net https://*.youtube.com https://img.youtube.com; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com;";

    const HTML_HEADERS = {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': CSP_HEADER,
    };

    if (url.pathname === '/' || url.pathname === '/index.html') {
      const object = await env.TRANSCRIPTS.get('index.html');
      if (object) {
        return new Response(object.body, {
          headers: HTML_HEADERS,
        });
      }
    }

    if (url.pathname === '/transcript.html') {
      const object = await env.TRANSCRIPTS.get('transcript.html');
      if (object) {
        return new Response(object.body, {
          headers: HTML_HEADERS,
        });
      }
    }

    if (url.pathname === '/settings.html') {
      const object = await env.TRANSCRIPTS.get('settings.html');
      if (object) {
        return new Response(object.body, {
          headers: HTML_HEADERS,
        });
      }
    }

    if (url.pathname === '/stats.html') {
      const object = await env.TRANSCRIPTS.get('stats.html');
      if (object) {
        return new Response(object.body, {
          headers: HTML_HEADERS,
        });
      }
    }

    if (url.pathname === '/subscriptions.html') {
      const object = await env.TRANSCRIPTS.get('subscriptions.html');
      if (object) {
        return new Response(object.body, {
          headers: HTML_HEADERS,
        });
      }
    }

    if (url.pathname === '/queue.html') {
      const object = await env.TRANSCRIPTS.get('queue.html');
      if (!object) return new Response('Not found', { status: 404 });
      return new Response(object.body, { headers: HTML_HEADERS });
    }

    if (url.pathname === '/reports.html') {
      const object = await env.TRANSCRIPTS.get('reports.html');
      if (object) return new Response(object.body, { headers: HTML_HEADERS });
    }

    const staticFile = await env.TRANSCRIPTS.get(url.pathname.slice(1));
    if (staticFile) {
      const ext = url.pathname.split('.').pop();
      const contentTypes: Record<string, string> = {
        'css': 'text/css',
        'js': 'application/javascript',
        'json': 'application/json',
        'png': 'image/png',
        'jpg': 'image/jpeg',
        'svg': 'image/svg+xml',
        'ico': 'image/x-icon',
      };
      return new Response(staticFile.body, {
        headers: { 'Content-Type': contentTypes[ext || ''] || 'text/plain' },
      });
    }

    return new Response('Not found', { status: 404 });
  }
};
