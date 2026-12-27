import { parseChannelInput } from './channels-lib.mjs';
import { parseSharedUrl } from './queue-lib.mjs';
import { extractSourceUrl } from './source-lib.mjs';

export const CREATOR_IDS_MAX = 60;

const SOURCE_HEAD_BYTES = 4096;
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function parseCreatorIds(value) {
  const ids = (value || '').split(',');
  return ids.length <= CREATOR_IDS_MAX && ids.every(id => /^\d{1,15}$/.test(id)) ? ids.map(Number) : null;
}

async function videoSource(env, row) {
  if (YOUTUBE_ID_RE.test(row.video_id)) {
    return { platform: 'youtube', url: `https://www.youtube.com/watch?v=${row.video_id}`, handle: null };
  }
  if (/^(?:article|x):/.test(row.video_id)) return null;
  const object = await env.TRANSCRIPTS.get(row.srt_path, { range: { offset: 0, length: SOURCE_HEAD_BYTES } });
  const source = object ? parseSharedUrl(extractSourceUrl(await object.text())) : null;
  if (source?.platform === 'youtube') return { ...source, handle: null };
  if (source?.platform !== 'tiktok') return null;
  return { platform: 'tiktok', url: source.url, handle: source.url.match(/\/(@[^/]+)\/video\//)?.[1].toLowerCase() || null };
}

function findChannel(channels, source, channelName) {
  if (source.handle) return channels.find(channel => channel.id === `tiktok:${source.handle}`);
  const name = (channelName || '').trim().toLowerCase();
  return name ? channels.find(channel => channel.platform === source.platform && channel.name.toLowerCase() === name) : undefined;
}

export async function listCreators(env, ids) {
  const [{ results: rows }, { results: channels }] = await Promise.all([
    env.DB.prepare(`SELECT id, video_id, channel, srt_path FROM transcripts WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all(),
    env.DB.prepare('SELECT id, handle, name, platform, paused FROM channels').all(),
  ]);
  const creators = await Promise.all(rows.map(async row => {
    const source = await videoSource(env, row);
    if (!source) return null;
    const channel = findChannel(channels, source, row.channel);
    return {
      transcript_id: row.id,
      key: source.handle ? `tiktok:${source.handle}` : `${source.platform}:${(row.channel || row.id).toString().toLowerCase()}`,
      name: channel?.name || source.handle || row.channel,
      channel_id: channel?.id || null,
      subscribed: !!channel && !channel.paused,
    };
  }));
  return creators.filter(Boolean);
}

async function lookUpCreator(source) {
  if (source.handle) return parseChannelInput(`tiktok:${source.handle}`);
  const endpoint = source.platform === 'tiktok' ? 'https://www.tiktok.com/oembed?url=' : 'https://www.youtube.com/oembed?format=json&url=';
  const response = await fetch(endpoint + encodeURIComponent(source.url), { signal: AbortSignal.timeout(15000) });
  if (!response.ok) return null;
  return parseChannelInput((await response.json()).author_url);
}

export async function subscribeToCreator(env, id, addChannel) {
  const row = await env.DB.prepare('SELECT id, video_id, channel, srt_path FROM transcripts WHERE id = ?').bind(id).first();
  if (!row) return { status: 404, error: 'Transcript not found' };
  const source = await videoSource(env, row);
  if (!source) return { status: 400, error: 'Only YouTube and TikTok creators can be subscribed to' };
  const creator = await lookUpCreator(source).catch(() => null);
  if (!creator) return { status: 502, error: 'Could not find the creator of this video. It may be private or deleted.' };
  const known = creator.id ? null : await env.DB
    .prepare('SELECT id FROM channels WHERE platform = ? AND LOWER(handle) = LOWER(?)')
    .bind(creator.platform, creator.handle).first();
  const channel = await addChannel(known ? { ...creator, id: known.id } : creator);
  if (channel.paused) await env.DB.prepare('UPDATE channels SET paused = 0 WHERE id = ?').bind(channel.id).run();
  if (!source.handle && channel.name !== row.channel) {
    await env.DB.prepare('UPDATE transcripts SET channel = ? WHERE id = ?').bind(channel.name, row.id).run();
  }
  return { status: 200, data: { ...channel, paused: 0 } };
}
