const TOPICS = [
  ['AI Content Creation', /\bAI (content|video)\b/i],
  ['YouTube & Content', /\b(content|video|youtube|creators?)\b/i],
  ['Business & Marketing', /\b(business|marketing|entrepreneurship|seo|saas|startup|finance)\b/i],
  ['Health', /\b(health|nutrition|fitness|sports science|medicine|longevity)\b/i],
  ['AI Coding & Engineering', /\b(coding|code|engineering|programming|architecture|infrastructure|web development|developer|rag)\b/i],
  ['AI News & Tech', /\b(ai|tech|technology|cybersecurity|software)\b/i],
];
const OTHER = 'Other';

export function categoryTopic(category) {
  return TOPICS.find(([, pattern]) => pattern.test(category))?.[0] ?? OTHER;
}

export function channelTopics(rows) {
  const totals = new Map();
  for (const { channel, category, n } of rows) {
    const topics = totals.get(channel) ?? new Map();
    const topic = categoryTopic(category);
    totals.set(channel, topics.set(topic, (topics.get(topic) ?? 0) + n));
  }
  const names = [...TOPICS.map(([name]) => name), OTHER];
  return channel => {
    const topics = totals.get(channel);
    if (!topics) return OTHER;
    return names.reduce((best, name) => (topics.get(name) ?? 0) > (topics.get(best) ?? 0) ? name : best);
  };
}
