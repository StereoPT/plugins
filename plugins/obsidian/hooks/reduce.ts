import type { EngineInterface } from 'claude-code';

import type { Reduction } from '../types';

import { isTyped } from './habits';

// How many characters of a prompt a turn keeps.
const PROMPT_CHARS = 80;

// The text of a prompt as grep printed it, inside a JSON string: line breaks
// become spaces and escaped quotes and backslashes are what they stand for.
const unescape = (text: string): string =>
  text
    .replace(/\\[nrt]/g, ' ')
    .replace(/\\(["\\/])/g, '$1');

// What a turn is called: the command the person ran with its arguments, or
// what they typed without the "Hey Chat." opener, cut short.
export const turnLabel = (start: string): string => {
  const text = unescape(start);
  const command = text.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/)?.[1];
  let label: string;
  if (command !== undefined) {
    const args = text.match(/<command-args>([\s\S]*?)(?:<\/command-args>|$)/)?.[1] ?? '';
    label = `${command} ${args}`;
  } else {
    label = text.replace(/^\s*hey chat[.,!]?\s*/i, '');
  }
  label = label.replace(/\s+/g, ' ').trim();
  if (label === '') return '(no text)';
  label = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;

  return label.length > PROMPT_CHARS
    ? `${label.slice(0, PROMPT_CHARS - 1).trimEnd()}…`
    : label;
};

// The tool names of a turn as one line, a run of the same tool written once
// with its count: "Read → Bash ×3 → Edit".
export const compactTools = (tools: string[]): string => {
  const runs: { name: string; count: number }[] = [];
  for (const name of tools) {
    const last = runs.at(-1);
    if (last?.name === name) last.count += 1;
    else runs.push({ name, count: 1 });
  }

  return runs
    .map((run) => (run.count > 1 ? `${run.name} ×${run.count}` : run.name))
    .join(' → ');
};

// A path as the pane shows it: relative to the project's root, or to the home
// folder when it lies outside the project. A memory file under
// ~/.claude/projects/<project>/memory/ shows as memory/<file>.
export const shortPath = (path: string, root: string, home: string): string => {
  if (path.startsWith(`${root}/`)) return path.slice(root.length + 1);
  const memory = path.match(/^[^]*?\/\.claude\/projects\/[^/]+\/memory\/(.*)$/);
  if (memory !== null && path.startsWith(`${home}/`)) return `memory/${memory[1]}`;
  if (path.startsWith(`${home}/`)) return `~/${path.slice(home.length + 1)}`;

  return path;
};

// What grep prints for one session file, as the session reduced to what the
// person asked, which tools ran after each ask, and which files they touched.
// A line is either the start of a user entry,
// `"message":{"role":"user","content":"<start of the text>`, or a tool call,
// `"type":"tool_use","id":"<id>","name":"<tool>"` with, for the tools that
// take a file, `,"input":{"file_path":"<path>"`. The file holds each tool call
// twice and only one copy may carry the path, so a call counts once by its id
// and takes the path from whichever copy has it.
export const reduceSession = (
  stdout: string,
  root = '',
  home = '',
): Reduction => {
  const calls = new Map<string, { name: string; path?: string }>();
  const turns: { prompt: string; tools: string[] }[] = [];

  for (const line of stdout.split('\n')) {
    const call = line.match(
      /^"type":"tool_use","id":"([^"]*)","name":"([^"]*)"(?:,"input":\{"file_path":"([^"]*)")?$/,
    );
    if (call !== null) {
      const [, id = '', name = '', path] = call;
      const known = calls.get(id);
      if (known !== undefined) {
        known.path ??= path;
        continue;
      }
      calls.set(id, { name, path });
      if (turns.length === 0) turns.push({ prompt: '(before the first prompt)', tools: [] });
      turns.at(-1)?.tools.push(name);
      continue;
    }

    const user = line.match(/^"message":\{"role":"user","content":"(.*)$/);
    const start = user?.[1] ?? '';
    if (user !== null && isTyped(start)) {
      turns.push({ prompt: turnLabel(start), tools: [] });
    }
  }

  const counts = new Map<string, number>();
  const files = new Map<string, number>();
  for (const { name, path } of calls.values()) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
    if (path === undefined) continue;
    const key = shortPath(path, root, home);
    files.set(key, (files.get(key) ?? 0) + 1);
  }

  return {
    prompts: turns.filter((t) => t.prompt !== '(before the first prompt)').length,
    toolCalls: calls.size,
    tools: [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    files: [...files.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([path]) => path),
    turns: turns.map((t) => ({ prompt: t.prompt, tools: compactTools(t.tools) })),
  };
};

// One session file reduced, found by grep so a file of tens of megabytes is
// never read whole.
export async function loadReduction(
  $: EngineInterface,
  file: string,
): Promise<Reduction> {
  const home = (await $.process.run(['printenv', 'HOME'])).stdout.trim();
  const root = await $.session.root();
  const { stdout } = await $.process
    .run([
      'grep',
      '-E',
      '-o',
      // The system grep allows a repeat of 255 at most.
      '"message":\\{"role":"user","content":"[^"]{0,255}|"type":"tool_use","id":"[^"]*","name":"[^"]*"(,"input":\\{"file_path":"[^"]*")?',
      file,
    ])
    .catch(() => ({ stdout: '' }));

  return reduceSession(stdout, root, home);
}
