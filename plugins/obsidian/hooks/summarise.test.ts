import { test, expect } from 'claude-code/testing';

import { buildTranscript, cleanTasks, parseTasks, redact } from './summarise';

const user = (text: string) => `"message":{"role":"user","content":"${text}"`;
const claude = (text: string) => `"role":"assistant","content":[{"type":"text","text":"${text}"`;
const bash = (id: string, command: string) =>
  `"type":"tool_use","id":"${id}","name":"Bash","input":{"command":"${command}"`;
const file = (id: string, name: string, path: string) =>
  `"type":"tool_use","id":"${id}","name":"${name}","input":{"file_path":"${path}"`;

test('buildTranscript puts what was said and done in order, once each', () => {
  const out = [
    user('<local-command-caveat>x'),
    user('Hey Chat.\\nArchive October'),
    claude('I will read the notes first.'),
    bash('a', 'ls INBOX'),
    bash('a', 'ls INBOX'),
    claude('I will read the notes first.'),
    file('b', 'Read', '/h/v/INBOX/2026-10-02.md'),
    file('c', 'Write', '/h/v/ARCHIVE/10.md'),
    user('<local-command-stdout>ok'),
  ].join('\n');

  expect(buildTranscript(out, '/h/v', '/h')).toBe(
    [
      'USER: Archive October',
      'CLAUDE: I will read the notes first.',
      'RAN: ls INBOX',
      '[Read] INBOX/2026-10-02.md',
      '[Write] ARCHIVE/10.md',
    ].join('\n'),
  );
});

test('buildTranscript names a command with its arguments and cuts long text', () => {
  const out = [
    user('<command-name>/obsidian:plan-meals</command-name><command-args>current week</command-args>'),
    claude('a'.repeat(900)),
  ].join('\n');
  const lines = buildTranscript(out).split('\n');

  expect(lines[0]).toBe('USER: /obsidian:plan-meals current week');
  expect(lines[1]?.length).toBe('CLAUDE: '.length + 400);
});

test('redact hides keys, tokens and secrets', () => {
  expect(redact('use sk-abcdefghijklmnopqrstuvwx now')).toBe('use [redacted] now');
  expect(redact('curl -H "Authorization: Bearer abcdef1234567890xyz"')).toContain('Bearer [redacted]');
  expect(redact('API_KEY=supersecret123 npm run')).toBe('API_KEY=[redacted] npm run');
  expect(redact('ls INBOX')).toBe('ls INBOX');
});

test('parseTasks reads the model reply, with or without a code fence', () => {
  const reply = '{"tasks":[{"title":"Archive a month","goal":"g","steps":["a","b"],"varies":"the month","tools":["Bash"],"files":["INBOX/*.md"]}]}';

  expect(parseTasks(reply)).toEqual([
    { title: 'Archive a month', goal: 'g', steps: ['a', 'b'], varies: 'the month', tools: ['Bash'], files: ['INBOX/*.md'] },
  ]);
  expect(parseTasks(`\`\`\`json\n${reply}\n\`\`\``)?.length).toBe(1);
  expect(parseTasks('{"tasks":[]}')).toEqual([]);
  expect(parseTasks('no json here')).toBeUndefined();
  expect(parseTasks('{ broken')).toBeUndefined();
});

test('cleanTasks passes over what is not a task and fills what is missing', () => {
  expect(cleanTasks([null, 3, { goal: 'no title' }, { title: ' Do it ', steps: ['a', 4, ''] }])).toEqual([
    { title: 'Do it', goal: '', steps: ['a'], varies: '', tools: [], files: [] },
  ]);
  expect(cleanTasks('nope')).toEqual([]);
});
