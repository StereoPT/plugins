export type Briefing =
  | { status: 'idle' }
  | {
      status: 'running';
      agentId?: string;
      startedAt: number;
      // What the briefer's latest tool call is doing, as one line.
      activity?: string;
      sources: string[];
    }
  | { status: 'done'; text: string; sources: string[]; writtenAt: number }
  | { status: 'failed'; message: string };

export type Challenge =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; text: string }
  | { status: 'failed'; message: string };

// The briefing as kept between sessions, one for the day it was written.
export type Saved = {
  date: string;
  text: string;
  sources: string[];
  writtenAt: number;
};

// A challenge chosen before and the theme it was built from, kept so the next
// ones differ from it.
export type PastChallenge = { text: string; theme: string };

// The challenge as kept between sessions: the one chosen last and its day, with
// the theme it came from and the ones chosen before it, the last one included.
export type ChallengeStore = {
  date: string;
  text: string;
  theme?: string;
  history?: PastChallenge[];
};

// The input of a Read, Glob or Grep call, as far as the pane describes it.
export type ToolInput = { file_path?: string; pattern?: string; path?: string };

// One tool call from the briefer's transcript.
export type ToolUse = { tool: string; input: Record<string, unknown> };

// One part of the briefing: a `## ` heading and the text under it. The text
// before the first heading has no heading.
export type Section = { heading?: string; body: string };

// 'other' is a file whose frontmatter has no known type.
export type MemoryType = 'user' | 'feedback' | 'project' | 'reference' | 'other';

// One memory file: its frontmatter and when it was last changed.
export type Memory = {
  file: string;
  name: string;
  description: string;
  type: MemoryType;
  mtimeMs: number;
};

// One session of the project, as the habits pane lists it.
export type Session = {
  id: string;
  // The name the person gave it, else the one Claude chose, else the start of
  // its id.
  name: string;
  mtimeMs: number;
};

// One turn of a session: what the person asked, and the tools that ran
// after it as one line.
export type Turn = { prompt: string; tools: string };

// A session reduced to what the person asked and which tools ran.
export type Reduction = {
  prompts: number;
  toolCalls: number;
  tools: { name: string; count: number }[];
  // The files the tools read or changed, the most touched first.
  files: string[];
  turns: Turn[];
};

// The session the pane shows in full; its id is empty for none.
export type Selected = { id: string; reduction: Reduction };

// One task a session carried out, described in general terms.
export type Task = {
  title: string;
  goal: string;
  steps: string[];
  // What would be different the next time the task is done.
  varies: string;
  tools: string[];
  files: string[];
};

// The description of the tasks of the session the pane shows.
export type Summary =
  | { status: 'idle' }
  | { status: 'running'; id: string }
  | { status: 'done'; id: string; tasks: Task[]; writtenAt: number }
  // The model would not describe this session.
  | { status: 'skipped'; id: string; reason: string }
  | { status: 'failed'; id: string; message: string };

// A session that could not be described, and why.
export type Failure = { id: string; name: string; message: string };

// Describing every session in the list.
export type Batch =
  | { status: 'idle' }
  | {
      status: 'running';
      // How many sessions need a description, how many are done, and how many
      // already had one.
      total: number;
      done: number;
      skipped: number;
      // How many of the sessions done the model would not describe.
      unanswered: number;
      failed: Failure[];
      // Whether Stop was pressed: the sessions now running finish, no more start.
      isStopping: boolean;
    }
  | {
      status: 'done';
      total: number;
      done: number;
      skipped: number;
      unanswered: number;
      failed: Failure[];
      isStopped: boolean;
    };

export type SuggestionKind = 'skill' | 'agent' | 'hook' | 'rule' | 'automation';

// Something the sessions suggest turning into a reusable piece.
export type Suggestion = {
  // The name as letters, digits and dashes; what a decision is kept under.
  key: string;
  name: string;
  kind: SuggestionKind;
  summary: string;
  // What repeats across the sessions, and how they differed.
  why: string;
  steps: string[];
  // What the person would give each time.
  inputs: string;
  sessions: { id: string; name: string }[];
};

// The suggestions the model made after looking across the sessions.
export type Analysis =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; suggestions: Suggestion[]; writtenAt: number; sessionCount: number }
  | { status: 'failed'; message: string };

// What the person decided on each suggestion, by its key.
export type Decisions = Record<string, 'accepted' | 'ignored'>;

declare module 'claude-code' {
  interface PluginState {
    'obsidian': {
      briefing: Briefing;
      // The clock the pane reads while a briefing runs; redraws the counter.
      now: number;
      // Whether the "Files opened" list under the briefing is unfolded.
      filesOpen: boolean;
      // The Challenge of the Day shown in its box under the briefing.
      challenge: Challenge;
      // The memory files the /memories pane lists.
      memories: Memory[];
      // The file of the memory the /memories pane shows in full; empty for
      // none.
      selectedMemory: string;
      // The file whose delete the pane is asking to confirm; empty for none.
      confirmingDelete: string;
      // The sessions of the last days, newest first, the current one left out.
      habitSessions: Shaped<Session[]>;
      // The session the pane shows reduced.
      habitSelected: Shaped<Selected>;
      // The tasks the model found in the selected session.
      habitSummary: Shaped<Summary>;
      // The progress of describing every session.
      habitBatch: Shaped<Batch>;
      // How each session stands: described, or skipped.
      habitDescribed: Shaped<Record<string, 'done' | 'skipped'>>;
      // The suggestions the model made across the sessions.
      habitAnalysis: Shaped<Analysis>;
      // Which suggestions were accepted or ignored.
      habitDecisions: Shaped<Decisions>;
      // The key of the suggestion whose details are open; empty for none.
      habitOpenSuggestion: Shaped<string>;
    };
  }
}
