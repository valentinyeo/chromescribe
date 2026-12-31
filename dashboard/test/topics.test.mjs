import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoryTopic, channelTopics } from '../src/topics.mjs';

test('categories fall into the topic a reader would look under', () => {
  for (const [category, topic] of [
    ['Content Creation', 'YouTube & Content'], ['AI Content Creation', 'AI Content Creation'], ['AI Video', 'AI Content Creation'],
    ['AI SEO', 'Business & Marketing'], ['Business Strategy', 'Business & Marketing'], ['Nutrition & Diet', 'Health'],
    ['Claude Code', 'AI Coding & Engineering'], ['Programming', 'AI Coding & Engineering'], ['AI Models', 'AI News & Tech'],
    ['Consumer Tech', 'AI News & Tech'], ['Personal Development', 'Other'], ['Geopolitics', 'Other'],
  ]) assert.equal(categoryTopic(category), topic, category);
});

test('a channel takes the topic with most videos across its categories, and Other without any', () => {
  const topicOf = channelTopics([
    { channel: 'Mixed', category: 'AI Models', n: 4 },
    { channel: 'Mixed', category: 'AI Coding', n: 3 },
    { channel: 'Mixed', category: 'Claude Code', n: 2 },
    { channel: 'Doctor', category: 'Health Research', n: 1 },
    { channel: 'Coach', category: 'Personal Development', n: 7 },
  ]);
  assert.equal(topicOf('Mixed'), 'AI Coding & Engineering');
  assert.equal(topicOf('Doctor'), 'Health');
  assert.equal(topicOf('Coach'), 'Other');
  assert.equal(topicOf('New channel'), 'Other');
});
