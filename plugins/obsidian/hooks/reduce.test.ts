import { test, expect } from 'claude-code/testing';

import { compactTools, reduceSession, shortPath, turnLabel } from './reduce';

const user = (start: string) => `"message":{"role":"user","content":"${start}`;
const call = (id: string, name: string, path?: string) =>
  `"type":"tool_use","id":"${id}","name":"${name}"${path === undefined ? '' : `,"input":{"file_path":"${path}"`}`;

test('turnLabel names a typed prompt or a command, cut short', () => {
  expect(turnLabel('Hey Chat.\\nFix the build')).toBe('Fix the build');
  expect(
    turnLabel('<command-message>x</command-message>\\n<command-name>/obsidian:plan-meals</command-name>\\n<command-args>current week</command-args>'),
  ).toBe('/obsidian:plan-meals current week');
  expect(turnLabel('a'.repeat(200)).length).toBe(80);
  expect(turnLabel('Hey Chat.')).toBe('(no text)');
});

test('compactTools writes a run of the same tool once with its count', () => {
  expect(compactTools(['Read', 'Bash', 'Bash', 'Bash', 'Edit'])).toBe('Read → Bash ×3 → Edit');
  expect(compactTools([])).toBe('');
});

test('reduceSession groups tool calls under the prompt that came before them', () => {
  const out = [
    user('<local-command-caveat>x'),
    user('Hey Chat.\\nClean up November'),
    call('a', 'Read'),
    call('b', 'Bash'),
    call('a', 'Read'),
    call('b', 'Bash'),
    call('c', 'Bash'),
    user('<local-command-stdout>ok'),
    user('Now archive it'),
    call('d', 'Edit'),
  ].join('\n');

  expect(reduceSession(out)).toEqual({
    prompts: 2,
    toolCalls: 4,
    files: [],
    tools: [
      { name: 'Bash', count: 2 },
      { name: 'Read', count: 1 },
      { name: 'Edit', count: 1 },
    ],
    turns: [
      { prompt: 'Clean up November', tools: 'Read → Bash ×2' },
      { prompt: 'Now archive it', tools: 'Edit' },
    ],
  });
});

test('reduceSession keeps tool calls that come before any prompt', () => {
  const reduced = reduceSession(call('a', 'Read'));
  expect(reduced.prompts).toBe(0);
  expect(reduced.toolCalls).toBe(1);
});

test('shortPath is relative to the project, or to the home folder', () => {
  expect(shortPath('/h/v/INBOX/a.md', '/h/v', '/h')).toBe('INBOX/a.md');
  expect(shortPath('/h/.claude/m.md', '/h/v', '/h')).toBe('~/.claude/m.md');
  expect(shortPath('/h/.claude/projects/-h-v/memory/a.md', '/h/v', '/h')).toBe('memory/a.md');
  expect(shortPath('/etc/hosts', '/h/v', '/h')).toBe('/etc/hosts');
});

test('reduceSession counts the files touched, taking a path from either copy of a call, the most touched first', () => {
  const out = [
    user('Tidy up'),
    call('a', 'Edit'),
    call('a', 'Edit', '/h/v/Tasks.md'),
    call('b', 'Edit', '/h/v/Tasks.md'),
    call('c', 'Read', '/h/v/Tasks.md'),
    call('d', 'Write', '/h/.claude/m.md'),
    call('e', 'Bash'),
  ].join('\n');

  expect(reduceSession(out, '/h/v', '/h').files).toEqual([
    'Tasks.md',
    '~/.claude/m.md',
  ]);
});
