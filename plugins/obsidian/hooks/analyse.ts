import { atom, read, update } from 'claude-code';
import type { EngineInterface } from 'claude-code';

import type { Analysis, Decisions, Session, Suggestion, SuggestionKind, Task } from '../types';

import { describeAll, readDescription } from './summarise';

// Read by the pane and written here: declared again in each file that uses
// them, as the validator reads an atom only from the file that uses it.
const analysis = atom(
  { plugin: 'obsidian', key: 'habitAnalysis' } as const,
  { status: 'idle' } as Analysis,
  { shape: 'analysis-1' },
);

const decisions = atom(
  { plugin: 'obsidian', key: 'habitDecisions' } as const,
  {} as Decisions,
  { shape: 'decisions-1' },
);

const MODEL = 'sonnet';
const ANALYSIS_KEY = 'analysis';
const DECISIONS_KEY = 'decisions';

const KINDS: SuggestionKind[] = ['skill', 'agent', 'hook', 'rule', 'automation'];

// What the model is told. The descriptions it reads were written without any
// judgement; the judging happens here, over all of them at once.
export const ANALYSIS_SYSTEM = `You look across the descriptions of many working sessions between one person and Claude Code, all in one project, to find work worth turning into something reusable. Each session is described as a few tasks, each with its goal, its steps, what changed from one run to the next, and the files involved.

Look for two things:
1. Work that recurs: the same kind of task in two or more sessions, even when the wording, the details or the order of the steps differ. A session counts once however many times it did the task.
2. Work done once that is long, mechanical and clearly defined, where the person would plainly want it done the same way again.

For each one, choose the kind of thing that fits:
- skill: a repeatable procedure Claude follows when asked, with steps and a few inputs. This is the most common.
- agent: a job handed to a separate worker with its own focus, such as research, review or a broad search, where only the result is needed back.
- hook: something that should happen by itself every time a certain event occurs, such as after each edit or before each commit.
- rule: a preference or correction the person gives again and again, best kept as a standing instruction in CLAUDE.md or memory and not as a procedure.
- automation: something that needs no Claude at all once it is set up, such as a script or a scheduled job.

Rules:
- Use only what the descriptions say. Do not invent steps, sessions or reasons. If you cannot point to the sessions that show a pattern, leave it out.
- Do not suggest anything the person already has: the existing skills, agents and commands are listed first.
- Leave out tasks that are short, or that need fresh judgement each time and have no steps worth fixing.
- Name each one generally, as it would repeat: in the imperative for a skill ("Archive a month of daily notes"), never with a date or a detail that belongs to one run.
- "summary": one or two sentences on what it would do. "why": the evidence, meaning what repeats across the sessions and how the sessions differed. "steps": the steps it would run, at most 8, each short. "inputs": what the person would give each time, or "nothing". "sessions": the labels of the sessions it comes from (S1, S2, and so on), only those that really show it.
- Give at most 15 suggestions. Fewer is better than weak ones. Return an empty list if nothing earns a place.

Reply with JSON only, no other text, in this form:
{"suggestions":[{"name":"","kind":"skill","summary":"","why":"","steps":[""],"inputs":"","sessions":["S1"]}]}`;

// One session as the model reads it: a label, its day and name, and its tasks.
const describeEntry = (label: string, day: string, name: string, tasks: Task[]): string => {
  const lines = tasks.map((task) => {
    const parts = [
      `${task.title}${task.goal === '' ? '' : ` — ${task.goal}`}`,
      task.steps.length > 0 && `Steps: ${task.steps.join('; ')}.`,
      task.varies !== '' && task.varies !== 'nothing' && `Varies: ${task.varies}.`,
      task.files.length > 0 && `Files: ${task.files.join(', ')}.`,
    ];

    return `- ${parts.filter(Boolean).join(' ')}`;
  });

  return `${label} · ${day} · ${name}\n${lines.join('\n')}`;
};

// What the model reads: the names that already exist, then every described
// session with its tasks. A session with no tasks is left out.
export const buildDigest = (
  entries: { label: string; day: string; name: string; tasks: Task[] }[],
  existing: string[],
): string =>
  [
    `Existing skills, agents and commands (do not suggest these): ${existing.length > 0 ? existing.join(', ') : 'none'}`,
    '',
    'Sessions:',
    '',
    ...entries
      .filter((entry) => entry.tasks.length > 0)
      .map((entry) => describeEntry(entry.label, entry.day, entry.name, entry.tasks)),
  ].join('\n\n');

// A name as the key a decision is kept under: letters and digits only, so the
// same suggestion named a little differently on another run is still the one.
export const suggestionKey = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const strings = (value: unknown, max: number): string[] =>
  Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
        .map((item) => item.trim())
        .slice(0, max)
    : [];

// The suggestions in a value parsed from the model's reply or read from the
// store. `labels` maps a session label to the session. One that names no known
// session is dropped, since it could not be traced. The most-seen come first.
export const cleanSuggestions = (
  value: unknown,
  labels: Map<string, { id: string; name: string }>,
): Suggestion[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();

  return value
    .flatMap((item): Suggestion[] => {
      if (typeof item !== 'object' || item === null) return [];
      const one = item as Record<string, unknown>;
      if (typeof one.name !== 'string' || suggestionKey(one.name) === '') return [];
      const key = suggestionKey(one.name);
      if (seen.has(key)) return [];

      const sessions = [...new Set(strings(one.sessions, 60))]
        .map((label) => labels.get(label))
        .filter((s): s is { id: string; name: string } => s !== undefined);
      if (sessions.length === 0) return [];
      seen.add(key);

      return [
        {
          key,
          name: one.name.trim(),
          kind: KINDS.find((k) => k === one.kind) ?? 'skill',
          summary: typeof one.summary === 'string' ? one.summary.trim() : '',
          why: typeof one.why === 'string' ? one.why.trim() : '',
          steps: strings(one.steps, 8),
          inputs: typeof one.inputs === 'string' ? one.inputs.trim() : '',
          sessions,
        },
      ];
    })
    .sort((a, b) => b.sessions.length - a.sessions.length || a.name.localeCompare(b.name));
};

// The suggestions in the model's reply, which is JSON, possibly inside a code
// fence. Undefined when there is no JSON object in it.
export const parseSuggestions = (
  text: string,
  labels: Map<string, { id: string; name: string }>,
): Suggestion[] | undefined => {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return undefined;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as { suggestions?: unknown };

    return cleanSuggestions(parsed.suggestions, labels);
  } catch {
    return undefined;
  }
};

// The names of the skills, agents and commands the person already has: those
// of the project and of the home folder, and those of installed plugins.
export async function existingAutomations($: EngineInterface): Promise<string[]> {
  const home = (await $.process.run(['printenv', 'HOME'])).stdout.trim();
  const root = await $.session.root();
  const names = new Set<string>();

  for (const dir of [`${root}/.claude/skills`, `${home}/.claude/skills`]) {
    for (const entry of await $.fs.list(dir).catch(() => [])) {
      if (!entry.name.startsWith('.')) names.add(entry.name);
    }
  }
  for (const dir of [
    `${root}/.claude/agents`,
    `${home}/.claude/agents`,
    `${root}/.claude/commands`,
    `${home}/.claude/commands`,
  ]) {
    for (const entry of await $.fs.list(dir).catch(() => [])) {
      if (entry.name.endsWith('.md')) names.add(entry.name.replace(/\.md$/, ''));
    }
  }
  const found = await $.process
    .run(['find', `${home}/.claude/plugins/cache`, '-name', 'SKILL.md'])
    .catch(() => ({ stdout: '' }));
  for (const path of found.stdout.split('\n')) {
    const name = path.split('/').at(-2);
    if (name !== undefined && path.endsWith('SKILL.md')) names.add(name);
  }

  return [...names].sort();
}

// Reads the last analysis and the decisions kept for this project.
export async function loadAnalysis($: EngineInterface): Promise<void> {
  const kept = (await $.store.get(ANALYSIS_KEY).catch(() => undefined)) as
    | { suggestions?: unknown; writtenAt?: unknown; sessionCount?: unknown }
    | undefined;
  const choices = (await $.store.get(DECISIONS_KEY).catch(() => undefined)) as
    | Record<string, unknown>
    | undefined;

  const checked: Decisions = {};
  for (const [key, how] of Object.entries(choices ?? {})) {
    if (how === 'accepted' || how === 'ignored') checked[key] = how;
  }
  await update($, decisions, () => checked);
  await update($, analysis, (): Analysis =>
    kept !== undefined && typeof kept.writtenAt === 'number' && Array.isArray(kept.suggestions)
      ? {
          status: 'done',
          suggestions: kept.suggestions as Suggestion[],
          writtenAt: kept.writtenAt,
          sessionCount: typeof kept.sessionCount === 'number' ? kept.sessionCount : 0,
        }
      : { status: 'idle' },
  );
}

// Whether the analysis is running now: a second press does nothing.
let isRunning = false;

// Reads every description kept for the sessions, in one call to the model, and
// keeps its suggestions.
export async function runAnalysis($: EngineInterface, sessions: Session[]): Promise<void> {
  if (isRunning) return;
  isRunning = true;
  await update($, analysis, (): Analysis => ({ status: 'running' }));
  const fail = (message: string) =>
    update($, analysis, (): Analysis => ({ status: 'failed', message }));

  try {
    const labels = new Map<string, { id: string; name: string }>();
    const entries: { label: string; day: string; name: string; tasks: Task[] }[] = [];
    for (const session of sessions) {
      const kept = await readDescription($, session.id);
      if (kept === undefined) continue;
      const label = `S${entries.length + 1}`;
      labels.set(label, { id: session.id, name: session.name });
      entries.push({
        label,
        day: new Date(session.mtimeMs).toISOString().slice(0, 10),
        name: session.name,
        tasks: kept.tasks,
      });
    }
    if (entries.every((entry) => entry.tasks.length === 0)) {
      await fail('No session is described yet, so there is nothing to look across.');
      return;
    }

    const reply = await $.model.complete({
      model: MODEL,
      system: ANALYSIS_SYSTEM,
      prompt: buildDigest(entries, await existingAutomations($)),
      maxTokens: 16000,
      effort: 'medium',
      timeoutMs: 300_000,
    });
    if (!reply.isAnswered) {
      const spent = reply.reason === 'empty-reply' ? `, ${reply.usage.output_tokens} output tokens` : '';
      await fail(`The model gave no answer (${reply.reason}${spent}).`);
      return;
    }

    const suggestions = parseSuggestions(reply.text, labels);
    if (suggestions === undefined) {
      await fail('The reply was not in the form asked for.');
      return;
    }

    const writtenAt = await $.clock.now();
    const sessionCount = entries.filter((entry) => entry.tasks.length > 0).length;
    await $.store.set(ANALYSIS_KEY, { suggestions, writtenAt, sessionCount });
    await update($, analysis, (): Analysis => ({ status: 'done', suggestions, writtenAt, sessionCount }));
  } catch (error) {
    await fail(`Could not analyse the sessions: ${String(error)}`);
  } finally {
    isRunning = false;
  }
}

// What the Analyze button does: describe the sessions that have no description,
// then look across all of them. Stopping the first part skips the second.
export async function analyseAll($: EngineInterface, sessions: Session[]): Promise<void> {
  const completed = await describeAll($, sessions);
  if (completed) await runAnalysis($, sessions);
}

// Keeps a decision on a suggestion, or clears it when `how` is undefined.
export async function decide(
  $: EngineInterface,
  key: string,
  how: 'accepted' | 'ignored' | undefined,
): Promise<void> {
  const next = { ...(await read($, decisions)) };
  if (how === undefined) delete next[key];
  else next[key] = how;
  await update($, decisions, () => next);
  await $.store.set(DECISIONS_KEY, next);
}
