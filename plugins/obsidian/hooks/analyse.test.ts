import { test, expect } from 'claude-code/testing';

import { buildDigest, cleanSuggestions, parseSuggestions, suggestionKey } from './analyse';

const labels = new Map([
  ['S1', { id: 'a', name: 'One' }],
  ['S2', { id: 'b', name: 'Two' }],
  ['S3', { id: 'c', name: 'Three' }],
]);

test('suggestionKey keeps letters and digits', () => {
  expect(suggestionKey('Archive a month of daily notes!')).toBe('archive-a-month-of-daily-notes');
  expect(suggestionKey('  --  ')).toBe('');
});

test('buildDigest lists the existing names, then each session with its tasks', () => {
  const digest = buildDigest(
    [
      {
        label: 'S1',
        day: '2026-10-23',
        name: 'One',
        tasks: [{ title: 'Archive notes', goal: 'Condense a month', steps: ['read', 'write'], varies: 'the month', tools: [], files: ['INBOX/*.md'] }],
      },
      { label: 'S2', day: '2026-10-24', name: 'Empty', tasks: [] },
    ],
    ['plan-meals', 'new-project'],
  );

  expect(digest).toContain('do not suggest these): plan-meals, new-project');
  expect(digest).toContain('S1 · 2026-10-23 · One\n- Archive notes — Condense a month Steps: read; write. Varies: the month. Files: INBOX/*.md.');
  expect(digest).not.toContain('S2');
});

test('cleanSuggestions drops what cannot be traced, merges repeats and puts the most-seen first', () => {
  const found = cleanSuggestions(
    [
      { name: 'Rare one', kind: 'agent', sessions: ['S1'] },
      { name: 'Archive notes', kind: 'nonsense', summary: ' s ', steps: ['a', 3], sessions: ['S1', 'S2', 'S2', 'S9'] },
      { name: 'Archive Notes', sessions: ['S3'] },
      { name: 'No sessions', sessions: ['S9'] },
      { sessions: ['S1'] },
      'junk',
    ],
    labels,
  );

  expect(found.map((s) => s.key)).toEqual(['archive-notes', 'rare-one']);
  expect(found[0]).toMatchObject({
    kind: 'skill',
    summary: 's',
    steps: ['a'],
    sessions: [{ id: 'a', name: 'One' }, { id: 'b', name: 'Two' }],
  });
  expect(found[1]?.kind).toBe('agent');
});

test('parseSuggestions reads the reply with or without a code fence', () => {
  const reply = '{"suggestions":[{"name":"Plan meals","kind":"skill","sessions":["S1","S3"]}]}';

  expect(parseSuggestions(reply, labels)?.[0]?.sessions.length).toBe(2);
  expect(parseSuggestions(`\`\`\`json\n${reply}\n\`\`\``, labels)?.length).toBe(1);
  expect(parseSuggestions('{"suggestions":[]}', labels)).toEqual([]);
  expect(parseSuggestions('nothing', labels)).toBeUndefined();
});
