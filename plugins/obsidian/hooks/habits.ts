import type { EngineInterface } from 'claude-code';

import type { Session } from '../types';

import { DAY_MS, WINDOW_DAYS, MIN_PROMPTS, MINUTE_MS } from './constants';

// The titles a session file names: one chosen by the person (/rename) and one
// chosen by Claude. Each is the last one the file holds.
type Titles = { custom?: string; auto?: string };

// The folder Claude keeps a project's sessions in: the project's root with
// every character other than a letter or digit turned into a dash.
export const projectDirFor = (home: string, root: string): string =>
  `${home}/.claude/projects/${root.replace(/[^a-zA-Z0-9]/g, '-')}`;

// What grep prints for the titles of session files, as each file's titles
// keyed by session id. A line reads `<path>.jsonl:"aiTitle":"<title>"`, and a
// later line replaces an earlier one for the same file.
export const parseTitles = (stdout: string): Map<string, Titles> => {
  const titles = new Map<string, Titles>();
  for (const line of stdout.split('\n')) {
    const match = line.match(/([^/:]+)\.jsonl:"(customTitle|aiTitle)":("(?:[^"\\]|\\.)*")$/);
    if (match === null) continue;
    const [, id = '', key, quoted = '""'] = match;
    const title = JSON.parse(quoted) as string;
    const found = titles.get(id) ?? {};
    if (key === 'customTitle') found.custom = title;
    else found.auto = title;
    titles.set(id, found);
  }

  return titles;
};

// A title as one style: dashes and underscores between words become spaces,
// runs of spaces become one, and the first letter is a capital. Capitals
// inside the title stay as they are.
export const normalizeTitle = (title: string): string => {
  const text = title.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

// The title a session is listed under, or empty when it has none.
export const sessionTitle = (titles?: Titles): string =>
  normalizeTitle(titles?.custom ?? '') || normalizeTitle(titles?.auto ?? '');

// The name a session is listed under: its title, else the label from its
// first prompt, else the start of its id.
export const sessionName = (
  id: string,
  titles?: Titles,
  label = '',
): string => sessionTitle(titles) || label || id.slice(0, 8);

// The session files changed within the last days, other than the current
// session's, newest first.
export const recentFiles = (
  entries: { name: string; kind: string; mtimeMs: number }[],
  now: number,
  currentId: string,
): { id: string; mtimeMs: number }[] =>
  entries
    .filter((f) => f.kind === 'file' && f.name.endsWith('.jsonl'))
    .map((f) => ({ id: f.name.replace(/\.jsonl$/, ''), mtimeMs: f.mtimeMs }))
    .filter((f) => f.id !== currentId && f.mtimeMs >= now - WINDOW_DAYS * DAY_MS)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

// Whether the start of a user entry's text is the person's own: a typed
// prompt or a slash command other than /clear. Text the engine added, such as
// a command's output or its caveat, starts with a tag of its own.
export const isTyped = (start: string): boolean =>
  !start.startsWith('<') ||
  (/^<command-(message|name)>/.test(start) &&
    !start.includes('<command-name>/clear'));

// What grep prints for the user entries of session files, as how many prompts
// the person gave in each, keyed by session id. A line reads
// `<path>.jsonl:"message":{"role":"user","content":"<start of the text>`.
export const countPrompts = (stdout: string): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const line of stdout.split('\n')) {
    const match = line.match(/([^/:]+)\.jsonl:"message":\{"role":"user","content":"(.*)$/);
    if (match === null) continue;
    const id = match[1] ?? '';
    counts.set(id, (counts.get(id) ?? 0) + (isTyped(match[2] ?? '') ? 1 : 0));
  }

  return counts;
};

// How long ago a session was last active, in the largest whole unit: "5m",
// "3h" or "2d". The window is a couple of weeks, so days are the largest.
export const formatAge = (now: number, mtimeMs: number): string => {
  const minutes = Math.max(0, Math.floor((now - mtimeMs) / MINUTE_MS));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;

  return `${Math.floor(minutes / (24 * 60))}d`;
};

// How many characters of a first prompt a session is named by.
const LABEL_CHARS = 40;

// What grep prints for the first prompt lines of a session file, as the name
// for a session with no title: the first thing the person typed, or the
// command they ran. Lines the engine added itself (isMeta), /clear and text
// that is not the person's are passed over. Empty when there is none.
export const promptLabel = (stdout: string): string => {
  for (const line of stdout.split('\n')) {
    let entry: { isMeta?: boolean; message?: { content?: unknown } };
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const text = entry.message?.content;
    if (entry.isMeta === true || typeof text !== 'string') continue;

    const command = text.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/)?.[1];
    let label = '';
    if (command !== undefined) {
      if (command === '/clear') continue;
      const args = text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? '';
      label = `${command} ${args}`;
    } else if (!text.trimStart().startsWith('<')) {
      label = text.replace(/^\s*hey chat[.,!]?\s*/i, '');
    }
    label = label.replace(/\s+/g, ' ').trim();
    if (label === '') continue;

    label = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;

    return label.length > LABEL_CHARS
      ? `${label.slice(0, LABEL_CHARS - 1).trimEnd()}…`
      : label;
  }

  return '';
};

// The name a session with no title is listed under, found by grep so a file
// of tens of megabytes is never read whole.
export async function loadPromptLabel(
  $: EngineInterface,
  file: string,
): Promise<string> {
  const { stdout } = await $.process.run([
    'grep',
    '-m',
    '10',
    '-E',
    '"type":"user".*"message":\\{"role":"user","content":"',
    file,
  ]).catch(() => ({ stdout: '' }));

  return promptLabel(stdout);
}

// The folder the session's project keeps its sessions in.
export async function projectDir($: EngineInterface): Promise<string> {
  const home = (await $.process.run(['printenv', 'HOME'])).stdout.trim();

  return projectDirFor(home, await $.session.root());
}

// The sessions of the last days in the session's project, other than the
// current one. A missing folder leaves nothing in the list.
export async function loadSessions($: EngineInterface): Promise<Session[]> {
  const dir = await projectDir($);
  const entries = await $.fs.list(dir).catch(() => []);
  const files = recentFiles(entries, await $.clock.now(), await $.session.id());
  if (files.length === 0) return [];

  // A session of a few prompts is a stub, a /clear or a quick question: left
  // out. grep prints only the start of each user entry, so the files are never
  // read whole. A file with no user entry at all counts as no prompts.
  const counted = await $.process.run([
    'grep',
    '-E',
    '-o',
    '"message":\\{"role":"user","content":"[^"]{0,120}',
    ...files.map((f) => `${dir}/${f.id}.jsonl`),
  ]).catch(() => ({ stdout: '' }));
  const counts = countPrompts(counted.stdout);
  const kept = files.filter((f) => (counts.get(f.id) ?? 0) >= MIN_PROMPTS);
  if (kept.length === 0) return [];

  // Session files run to tens of megabytes: grep reads them, and only the
  // title lines come back.
  const { stdout } = await $.process.run([
    'grep',
    '-E',
    '-o',
    '"(customTitle|aiTitle)":"([^"\\\\]|\\\\.)*"',
    ...kept.map((f) => `${dir}/${f.id}.jsonl`),
  ]);
  const titles = parseTitles(stdout);

  return Promise.all(
    kept.map(async (f) => {
      const found = titles.get(f.id);
      const label =
        sessionTitle(found) === ''
          ? await loadPromptLabel($, `${dir}/${f.id}.jsonl`)
          : '';

      return {
        id: f.id,
        name: sessionName(f.id, found, label),
        mtimeMs: f.mtimeMs,
      };
    }),
  );
}

// A progress bar `width` characters wide, filled in proportion to done of
// total. An unfinished bar shows at least one filled and one empty cell, so it
// never reads as empty or as complete too soon.
export const progressBar = (done: number, total: number, width: number): string => {
  if (total <= 0 || width <= 0) return '';
  const filled =
    done >= total
      ? width
      : Math.min(width - 1, Math.max(done > 0 ? 1 : 0, Math.floor((done / total) * width)));

  return `${'█'.repeat(filled)}${'░'.repeat(width - filled)}`;
};
