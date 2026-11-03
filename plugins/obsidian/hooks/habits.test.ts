import { test, expect } from 'claude-code/testing';

import { progressBar, countPrompts, promptLabel, formatAge, normalizeTitle, parseTitles, projectDirFor, recentFiles, sessionName } from './habits';

const DAY = 24 * 60 * 60 * 1000;

test('projectDirFor turns every other character into a dash', () => {
  expect(projectDirFor('/Users/a', '/Users/a/Obsidian/My Vault')).toBe(
    '/Users/a/.claude/projects/-Users-a-Obsidian-My-Vault',
  );
});

test('parseTitles keeps the last title of each kind per file', () => {
  const out = [
    '/p/one.jsonl:"aiTitle":"First"',
    '/p/one.jsonl:"aiTitle":"Second \\"quoted\\""',
    '/p/one.jsonl:"customTitle":"torn"',
    '/p/two.jsonl:"aiTitle":"Only auto"',
  ].join('\n');

  expect(parseTitles(out).get('one')).toEqual({ custom: 'torn', auto: 'Second "quoted"' });
  expect(parseTitles(out).get('two')).toEqual({ auto: 'Only auto' });
});

test('normalizeTitle gives every title one style', () => {
  expect(normalizeTitle('quadruped-robot-stage-notes')).toBe('Quadruped robot stage notes');
  expect(normalizeTitle('torn')).toBe('Torn');
  expect(normalizeTitle('3D House')).toBe('3D House');
  expect(normalizeTitle('November cleanup')).toBe('November cleanup');
  expect(normalizeTitle('  recover_lost--capcut  projects ')).toBe('Recover lost capcut projects');
  expect(normalizeTitle('')).toBe('');
});

test('promptLabel names a session by its command or first typed prompt', () => {
  const line = (content: string, isMeta?: boolean) =>
    JSON.stringify({ isMeta, message: { content } });
  const plan = '<command-message>x</command-message>\n<command-name>/obsidian:plan-meals</command-name>\n<command-args>current week</command-args>';

  expect(promptLabel(line(plan))).toBe('/obsidian:plan-meals current week');
  expect(promptLabel(line('Hey Chat.\nCan you edit one of my project notes?'))).toBe('Can you edit one of my project notes?');
  expect(promptLabel(line('<command-name>/clear</command-name>') + '\n' + line('Fix the build please'))).toBe('Fix the build please');
  expect(promptLabel([line('caveat', true), 'not json', line('<local-command-stdout>x</local-command-stdout>')].join('\n'))).toBe('');
  expect(promptLabel(line('a'.repeat(60))).length).toBe(40);
  expect(promptLabel('')).toBe('');
});

test('sessionName falls back to the label, then the id', () => {
  expect(sessionName('abcdef123456', undefined, '/plan')).toBe('/plan');
  expect(sessionName('abcdef123456', { auto: 'Theirs' }, '/plan')).toBe('Theirs');
});

test('sessionName prefers the custom title, then the auto one, then the id', () => {
  expect(sessionName('abcdef123456', { custom: 'my-title', auto: 'theirs' })).toBe('My title');
  expect(sessionName('abcdef123456', { auto: 'theirs' })).toBe('Theirs');
  expect(sessionName('abcdef123456')).toBe('abcdef12');
});

test('recentFiles drops old files, the current session and other files', () => {
  const now = 100 * DAY;
  const entries = [
    { name: 'a.jsonl', kind: 'file', mtimeMs: now - 1 * DAY },
    { name: 'b.jsonl', kind: 'file', mtimeMs: now - 3 * DAY },
    { name: 'old.jsonl', kind: 'file', mtimeMs: now - 40 * DAY },
    { name: 'cur.jsonl', kind: 'file', mtimeMs: now },
    { name: 'memory', kind: 'dir', mtimeMs: now },
    { name: 'notes.md', kind: 'file', mtimeMs: now },
  ];

  expect(recentFiles(entries, now, 'cur').map((f) => f.id)).toEqual(['a', 'b']);
});

test('formatAge uses the largest whole unit', () => {
  const now = 1000 * DAY;
  const age = (ms: number) => formatAge(now, now - ms);
  expect([0, 5 * 60 * 1000, 3 * 3600 * 1000, 2 * DAY, 13 * DAY].map(age)).toEqual(['0m', '5m', '3h', '2d', '13d']);
});

test('countPrompts counts what the person typed, commands included, not /clear', () => {
  const user = (id: string, start: string) => `/p/${id}.jsonl:"message":{"role":"user","content":"${start}`;
  const out = [
    user('one', 'Fix the build'),
    user('one', '<command-message>obsidian:plan-meals</command-message>\\n<command-name>/obsidian:plan-meals</command-name>'),
    user('one', '<command-name>/clear</command-name>\\n<command-message>clear'),
    user('one', '<local-command-caveat>The command below was run'),
    user('one', '<local-command-stdout>ok'),
    user('two', '<local-command-stdout>ok'),
    'noise',
  ].join('\n');

  expect(countPrompts(out)).toEqual(new Map([['one', 2], ['two', 0]]));
});

test('progressBar fills in proportion and never reads as done early', () => {
  expect(progressBar(0, 10, 10)).toBe('░░░░░░░░░░');
  expect(progressBar(5, 10, 10)).toBe('█████░░░░░');
  expect(progressBar(1, 100, 10)).toBe('█░░░░░░░░░');
  expect(progressBar(99, 100, 10)).toBe('█████████░');
  expect(progressBar(10, 10, 10)).toBe('██████████');
  expect(progressBar(0, 0, 10)).toBe('');
});
