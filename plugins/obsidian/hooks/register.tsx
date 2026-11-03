import { atom, read, update } from 'claude-code';
import type { Register } from 'claude-code';

import type { Briefing, Memory, Saved, Selected, Session, Summary } from '../types';

import { loadAnalysis } from './analyse';
import { registerCommand, showBriefing, stopTicker } from './briefing';
import { renderBriefingPane } from './briefing-pane';
import { AGENT, STORE_KEY } from './constants';
import { loadSessions } from './habits';
import { renderHabitsPane } from './habits-pane';
import { loadMemories } from './memories';
import { renderMemoriesPane } from './memories-pane';
import { loadDescribed, resetBatch } from './summarise';
import { isoDate } from './utils';

const BRIEFING_PANE = 'briefing';
const MEMORIES_PANE = 'memories';
const HABITS_PANE = 'habits';

const briefing = atom(
  { plugin: 'obsidian', key: 'briefing' } as const,
  { status: 'idle' } as Briefing,
);

const selectedMemory = atom(
  { plugin: 'obsidian', key: 'selectedMemory' } as const,
  '',
);

const confirmingDelete = atom(
  { plugin: 'obsidian', key: 'confirmingDelete' } as const,
  '',
);

const memories = atom(
  { plugin: 'obsidian', key: 'memories' } as const,
  [] as Memory[],
);

const habitSessions = atom(
  { plugin: 'obsidian', key: 'habitSessions' } as const,
  [] as Session[],
  { shape: 'sessions-1' },
);

const habitSelected = atom(
  { plugin: 'obsidian', key: 'habitSelected' } as const,
  { id: '', reduction: { prompts: 0, toolCalls: 0, tools: [], files: [], turns: [] } } as Selected,
  { shape: 'selected-2' },
);

const habitSummary = atom(
  { plugin: 'obsidian', key: 'habitSummary' } as const,
  { status: 'idle' } as Summary,
  { shape: 'summary-1' },
);

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    await registerCommand($);
    await $.command.register({
      name: 'memories',
      description: "Review and clean up Claude's memory files",
    });
    await $.command.register({
      name: 'habits',
      description: 'Find what you keep doing by hand in this project',
    });

    return next(e);
  });

  // Keep the model from delegating to the briefer on its own: only /briefing
  // runs it.
  on('agent.offer', async ($, e, next) =>
    e.agent.endsWith(`:${AGENT}`) ? { isOffered: false } : next(e),
  );

  on('command.run', { command: 'briefing' }, async ($) => {
    await $.ui.open({ id: BRIEFING_PANE, title: 'Morning' });

    return { text: await showBriefing($, false) };
  });

  on('command.run', { command: 'memories' }, async ($) => {
    const found = await loadMemories($);
    await update($, memories, () => found);
    await update($, selectedMemory, () => '');
    await update($, confirmingDelete, () => '');
    await $.ui.open({ id: MEMORIES_PANE, title: 'Memories' });

    return { text: `Opened the memories pane: ${found.length} memories.` };
  });

  on('command.run', { command: 'habits' }, async ($) => {
    const found = await loadSessions($);
    await update($, habitSessions, () => found);
    await loadDescribed($, found);
    await loadAnalysis($);
    await update($, habitSummary, () => ({ status: 'idle' }));
    await resetBatch($);
    await update($, habitSelected, () => ({
      id: '',
      reduction: { prompts: 0, toolCalls: 0, tools: [], files: [], turns: [] },
    }));
    await $.ui.open({ id: HABITS_PANE, title: 'Habits' });

    return { text: `Opened the habits pane: ${found.length} sessions.` };
  });

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) return next(e);
    const current = await read($, briefing);
    if (current.status !== 'running' || current.agentId !== e.agentId) {
      return next(e);
    }
    stopTicker();
    if (e.reason !== 'answer' || e.answer.trim() === '') {
      await update($, briefing, () => ({
        status: 'failed',
        message: `The agent ended with: ${e.reason}.`,
      }));
      return next(e);
    }

    const writtenAt = await $.clock.now();
    const text = e.answer;
    const sources = current.sources;
    await $.store.set(STORE_KEY, {
      date: isoDate(new Date(writtenAt)),
      text,
      sources,
      writtenAt,
    } satisfies Saved);
    await update($, briefing, () => ({
      status: 'done',
      text,
      sources,
      writtenAt,
    }));

    return next(e);
  });

  on('ui.render', { component: 'Pane', requestId: BRIEFING_PANE }, ($, e) =>
    renderBriefingPane($, e),
  );

  on('ui.render', { component: 'Pane', requestId: MEMORIES_PANE }, ($, e) =>
    renderMemoriesPane($, e),
  );

  on('ui.render', { component: 'Pane', requestId: HABITS_PANE }, ($, e) =>
    renderHabitsPane($, e),
  );
};
