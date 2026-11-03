import { atom, update } from 'claude-code';
import type { EngineInterface } from 'claude-code';

import type { Batch, Session, Summary, Task } from '../types';

import { isTyped, projectDir } from './habits';
import { shortPath } from './reduce';

// Declared again in the pane and in register.tsx, which read it: the validator
// reads an atom only from the file that uses it.
const summary = atom(
  { plugin: 'obsidian', key: 'habitSummary' } as const,
  { status: 'idle' } as Summary,
  { shape: 'summary-1' },
);

// The progress of describing every session, read by the pane and written here.
const batch = atom(
  { plugin: 'obsidian', key: 'habitBatch' } as const,
  { status: 'idle' } as Batch,
  { shape: 'batch-1' },
);

// How each session stands, for the list to mark: described, or skipped because
// the model would not describe it.
const described = atom(
  { plugin: 'obsidian', key: 'habitDescribed' } as const,
  {} as Record<string, 'done' | 'skipped'>,
  { shape: 'described-2' },
);

// How much of each kind of line the model is given, and of the whole
// transcript. A long paste or a long reply is cut, not left out.
const USER_CHARS = 600;
const CLAUDE_CHARS = 400;
const COMMAND_CHARS = 200;
const TRANSCRIPT_CHARS = 120_000;

const MODEL = 'sonnet';

// What the model is told: describe the tasks, do not judge them. The summary
// is what a later pass reads across sessions, so it names tasks in general
// terms and says what changed from one run to the next.
export const SUMMARY_SYSTEM = `You read the transcript of one working session between a person and Claude Code, and describe the tasks that were carried out in it. Your description is read later, together with the descriptions of many other sessions, to find work the person repeats. You do not judge whether anything should be automated.

The transcript has one line per event:
USER: what the person typed or the command they ran
CLAUDE: what Claude said in reply
RAN: a shell command Claude ran
[Read], [Edit], [Write]: a file Claude read or changed

Write one entry for each distinct task: something the person wanted done, from the request to the result. A session often holds several. Leave out small talk, questions about how something works, and a task that was started and dropped. Do not split one task into its sub-steps.

For each task give:
- "title": a short phrase in the imperative that names the task in general terms, as it would repeat in another session ("Archive a month of daily notes", not "Archive October 2026"). Never put a date, a name or a number that belongs to this one run in the title.
- "goal": one sentence on what the person wanted.
- "steps": the steps Claude took, in order, in plain language. At most 8, each one short. Name the commands, tools and kinds of file involved.
- "varies": what the person had to say or provide that would be different the next time: the month, the project, the file, a choice. Write "nothing" when nothing would be.
- "tools": the tools used, from the transcript.
- "files": the files or folders involved, as patterns where they follow one ("INBOX/2026-10-*.md", not each file).

Only state what the transcript shows. Do not invent steps or reasons. If the transcript holds no task, return an empty list.

Reply with JSON only, no other text, in this form:
{"tasks":[{"title":"","goal":"","steps":[""],"varies":"","tools":[""],"files":[""]}]}`;

// Text that looks like a key or a token is replaced before the model sees it:
// the prompts and the shell commands of a session can hold one.
export const redact = (text: string): string =>
  text
    .replace(
      /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]+)?)/g,
      '[redacted]',
    )
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [redacted]')
    .replace(
      /\b((?:api[_-]?key|access[_-]?token|auth[_-]?token|token|secret|password|passwd)["']?\s*[=:]\s*["']?)[^\s"'&]{6,}/gi,
      '$1[redacted]',
    );

// The text of a JSON string as grep printed it, without its quotes.
const unquote = (raw: string): string => {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw;
  }
};

const oneLine = (text: string, max: number): string => {
  const flat = redact(text).replace(/\s+/g, ' ').trim();

  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

// What grep prints for one session file, as the transcript the model reads.
// A line is one of:
//   "message":{"role":"user","content":"<text>"
//   "role":"assistant","content":[{"type":"text","text":"<text>"
//   "type":"tool_use","id":"<id>","name":"Bash","input":{"command":"<command>"
//   "type":"tool_use","id":"<id>","name":"<tool>","input":{"file_path":"<path>"
// The file holds some of these twice, so a reply and a tool call count once.
export const buildTranscript = (
  stdout: string,
  root = '',
  home = '',
): string => {
  const seen = new Set<string>();
  const lines: string[] = [];

  for (const line of stdout.split('\n')) {
    let out: string | undefined;
    let match: RegExpMatchArray | null;

    if ((match = line.match(/^"message":\{"role":"user","content":"(.*)"$/))) {
      const text = unquote(match[1] ?? '');
      if (isTyped(text)) out = `USER: ${userText(text)}`;
    } else if (
      (match = line.match(/^"role":"assistant","content":\[\{"type":"text","text":"(.*)"$/))
    ) {
      const text = unquote(match[1] ?? '');
      if (!seen.has(`c:${text}`)) {
        seen.add(`c:${text}`);
        out = `CLAUDE: ${oneLine(text, CLAUDE_CHARS)}`;
      }
    } else if (
      (match = line.match(/^"type":"tool_use","id":"([^"]*)","name":"Bash","input":\{"command":"(.*)"$/))
    ) {
      const id = match[1] ?? '';
      if (!seen.has(id)) {
        seen.add(id);
        out = `RAN: ${oneLine(unquote(match[2] ?? ''), COMMAND_CHARS)}`;
      }
    } else if (
      (match = line.match(/^"type":"tool_use","id":"([^"]*)","name":"([^"]*)","input":\{"file_path":"(.*)"$/))
    ) {
      const id = match[1] ?? '';
      if (!seen.has(id)) {
        seen.add(id);
        out = `[${match[2] ?? ''}] ${shortPath(unquote(match[3] ?? ''), root, home)}`;
      }
    }
    if (out !== undefined) lines.push(out);
  }

  let total = 0;
  const kept: string[] = [];
  for (const line of lines) {
    total += line.length + 1;
    if (total > TRANSCRIPT_CHARS) {
      kept.push('[The rest of the transcript was cut for length.]');
      break;
    }
    kept.push(line);
  }

  return kept.join('\n');
};

// A typed prompt as the model reads it: a command with its arguments, or the
// text without the "Hey Chat." opener.
const userText = (text: string): string => {
  const command = text.match(/<command-name>\s*([^<]*?)\s*<\/command-name>/)?.[1];
  if (command !== undefined) {
    const args = text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? '';

    return oneLine(`${command} ${args}`, USER_CHARS);
  }

  return oneLine(text.replace(/^\s*hey chat[.,!]?\s*/i, ''), USER_CHARS);
};

const strings = (value: unknown, max: number): string[] =>
  Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
        .slice(0, max)
    : [];

// The tasks in a value that was parsed from the model's reply or read from the
// store. Anything that is not a task is passed over, so a reply that drifted
// from the form still gives what it can.
export const cleanTasks = (value: unknown): Task[] => {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item): Task[] => {
    if (typeof item !== 'object' || item === null) return [];
    const task = item as Record<string, unknown>;
    if (typeof task.title !== 'string' || task.title.trim() === '') return [];

    return [
      {
        title: task.title.trim(),
        goal: typeof task.goal === 'string' ? task.goal.trim() : '',
        steps: strings(task.steps, 8),
        varies: typeof task.varies === 'string' ? task.varies.trim() : '',
        tools: strings(task.tools, 12),
        files: strings(task.files, 12),
      },
    ];
  });
};

// The tasks in the model's reply, which is JSON, possibly inside a code fence.
// Undefined when there is no JSON object in it.
export const parseTasks = (text: string): Task[] | undefined => {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return undefined;
  try {
    return cleanTasks((JSON.parse(text.slice(start, end + 1)) as { tasks?: unknown }).tasks);
  } catch {
    return undefined;
  }
};

const storeKey = (id: string): string => `summary-${id}`;

// The description kept for a session, or undefined when there is none or the
// session was skipped.
export async function readDescription(
  $: EngineInterface,
  id: string,
): Promise<{ tasks: Task[]; writtenAt: number } | undefined> {
  const kept = (await $.store.get(storeKey(id)).catch(() => undefined)) as
    | { tasks?: unknown; writtenAt?: unknown; skipped?: unknown }
    | undefined;
  if (typeof kept?.writtenAt !== 'number' || typeof kept.skipped === 'string') return undefined;

  return { tasks: cleanTasks(kept.tasks), writtenAt: kept.writtenAt };
}

// Reads which of the sessions have a description kept, or were skipped.
export async function loadDescribed($: EngineInterface, sessions: Session[]): Promise<void> {
  const marks: Record<string, 'done' | 'skipped'> = {};
  for (const s of sessions) {
    const kept = (await $.store.get(storeKey(s.id)).catch(() => undefined)) as
      | { writtenAt?: unknown; skipped?: unknown }
      | undefined;
    if (typeof kept?.writtenAt !== 'number') continue;
    marks[s.id] = typeof kept.skipped === 'string' ? 'skipped' : 'done';
  }
  await update($, described, () => marks);
}

// Marks a session as described, or as skipped.
async function mark($: EngineInterface, id: string, how: 'done' | 'skipped'): Promise<void> {
  await update($, described, (marks) => ({ ...marks, [id]: how }));
}

// Shows the summary kept for a session, or none when nothing is kept.
export async function showStoredSummary($: EngineInterface, id: string): Promise<void> {
  const kept = (await $.store.get(storeKey(id)).catch(() => undefined)) as
    | { tasks?: unknown; writtenAt?: unknown; skipped?: unknown }
    | undefined;
  await update($, summary, (): Summary => {
    if (typeof kept?.writtenAt !== 'number') return { status: 'idle' };
    if (typeof kept.skipped === 'string') return { status: 'skipped', id, reason: kept.skipped };

    return { status: 'done', id, tasks: cleanTasks(kept.tasks), writtenAt: kept.writtenAt };
  });
}

// The tasks of one session, described by the model from its transcript and
// kept so a later pass can use them. Resolves the tasks, or why there are none.
// It touches no pane state: the single button and the batch both call it.
export async function describeSession(
  $: EngineInterface,
  id: string,
): Promise<{ tasks: Task[]; writtenAt: number } | { skipped: string } | { message: string }> {
  try {
    const dir = await projectDir($);
    const home = (await $.process.run(['printenv', 'HOME'])).stdout.trim();
    const root = await $.session.root();
    const { stdout } = await $.process.run([
      'grep',
      '-E',
      '-o',
      '"message":\\{"role":"user","content":"([^"\\\\]|\\\\.)*"|"role":"assistant","content":\\[\\{"type":"text","text":"([^"\\\\]|\\\\.)*"|"type":"tool_use","id":"[^"]*","name":"Bash","input":\\{"command":"([^"\\\\]|\\\\.)*"|"type":"tool_use","id":"[^"]*","name":"[^"]*","input":\\{"file_path":"[^"]*"',
      `${dir}/${id}.jsonl`,
    ]);
    const transcript = buildTranscript(stdout, root, home);
    if (transcript === '') return { message: 'The session has nothing to describe.' };

    // Describing is plain extraction, so the model is asked to think little: a
    // reply that spent its whole cap on thinking comes back empty. One more try
    // covers the odd empty one.
    const ask = () =>
      $.model.complete({
        model: MODEL,
        system: SUMMARY_SYSTEM,
        prompt: `Transcript:\n\n${transcript}`,
        maxTokens: 8000,
        effort: 'low',
        timeoutMs: 180_000,
      });
    let reply = await ask();
    if (!reply.isAnswered && reply.reason === 'empty-reply') reply = await ask();
    if (!reply.isAnswered) {
      // A reply with no words at all is the model declining to answer, which
      // happens when a session's content trips a safety stop. It is kept as
      // skipped, so the batch does not ask again each time. The person can
      // still try again from the session.
      if (reply.reason === 'empty-reply' && reply.usage.output_tokens === 0) {
        const skipped = 'The model stopped without answering, which it does when a session touches something it will not describe.';
        await $.store.set(storeKey(id), { skipped, writtenAt: await $.clock.now() });

        return { skipped };
      }

      return { message: `The model gave no answer (${reply.reason}).` };
    }

    const tasks = parseTasks(reply.text);
    if (tasks === undefined) return { message: 'The reply was not in the form asked for.' };

    const writtenAt = await $.clock.now();
    await $.store.set(storeKey(id), { tasks, writtenAt });

    return { tasks, writtenAt };
  } catch (error) {
    return { message: `Could not describe the session: ${String(error)}` };
  }
}

// Describes the tasks of the session the pane shows.
export async function summariseSession($: EngineInterface, id: string): Promise<void> {
  await update($, summary, (): Summary => ({ status: 'running', id }));
  const result = await describeSession($, id);
  if (!('message' in result)) await mark($, id, 'skipped' in result ? 'skipped' : 'done');
  await update($, summary, (current): Summary =>
    current.status === 'running' && current.id === id
      ? 'message' in result
        ? { status: 'failed', id, message: result.message }
        : 'skipped' in result
          ? { status: 'skipped', id, reason: result.skipped }
          : { status: 'done', id, tasks: result.tasks, writtenAt: result.writtenAt }
      : current,
  );
}

// How many sessions are described at once.
const PARALLEL = 4;

// Set by the Stop button; the batch looks at it before it takes the next
// session. A reload of the module clears it.
let isStopping = false;

// Whether this module is describing sessions now. State saved before a reload
// can say "running" for a batch that died with the old module.
let isRunning = false;

// Clears a batch the module is no longer running.
export async function resetBatch($: EngineInterface): Promise<void> {
  if (!isRunning) await update($, batch, (): Batch => ({ status: 'idle' }));
}

// Describes every session in the list that has no description kept, a few at a
// time. Resolves false when it was stopped or one was already running. A session already described is not sent again, so pressing the button
// after a failure or after new sessions came in does only what is missing.
export async function describeAll($: EngineInterface, sessions: Session[]): Promise<boolean> {
  if (isRunning) return false;
  isRunning = true;
  isStopping = false;

  const missing: Session[] = [];
  for (const s of sessions) {
    const kept = (await $.store.get(storeKey(s.id)).catch(() => undefined)) as
      | { writtenAt?: unknown }
      | undefined;
    if (typeof kept?.writtenAt !== 'number') missing.push(s);
  }
  const skipped = sessions.length - missing.length;
  await update($, batch, (): Batch => ({
    status: 'running',
    total: missing.length,
    done: 0,
    skipped,
    unanswered: 0,
    failed: [],
    isStopping: false,
  }));

  const queue = [...missing];
  const work = async (): Promise<void> => {
    for (let s = queue.shift(); s !== undefined; s = queue.shift()) {
      if (isStopping) return;
      const session = s;
      const result = await describeSession($, session.id);
      if (!('message' in result)) await mark($, session.id, 'skipped' in result ? 'skipped' : 'done');
      await update($, batch, (current): Batch =>
        current.status === 'running'
          ? {
              ...current,
              done: current.done + 1,
              unanswered: 'skipped' in result ? current.unanswered + 1 : current.unanswered,
              failed:
                'message' in result
                  ? [...current.failed, { id: session.id, name: session.name, message: result.message }]
                  : current.failed,
            }
          : current,
      );
    }
  };
  try {
    await Promise.all(Array.from({ length: PARALLEL }, work));
  } finally {
    isRunning = false;
  }

  await update($, batch, (current): Batch =>
    current.status === 'running'
      ? {
          status: 'done',
          total: current.total,
          done: current.done,
          skipped: current.skipped,
          unanswered: current.unanswered,
          failed: current.failed,
          isStopped: isStopping,
        }
      : current,
  );

  return !isStopping;
}

// Asks the batch to stop after the sessions now being described.
export async function stopBatch($: EngineInterface): Promise<void> {
  isStopping = true;
  await update($, batch, (current): Batch =>
    current.status === 'running' ? { ...current, isStopping: true } : current,
  );
}
