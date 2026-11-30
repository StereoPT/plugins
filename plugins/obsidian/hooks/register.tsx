import { atom, update } from 'claude-code';
import type { Register } from 'claude-code';

import type { Memory, Selected, Session, Summary } from '../types';

import { loadAnalysis } from './analyse';
import { loadSessions } from './habits';
import { renderHabitsPane } from './habits-pane';
import { loadMemories } from './memories';
import { renderMemoriesPane } from './memories-pane';
import { loadDescribed, resetBatch } from './summarise';

const MEMORIES_PANE = 'memories';
const HABITS_PANE = 'habits';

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

  on('ui.render', { component: 'Pane', requestId: MEMORIES_PANE }, ($, e) =>
    renderMemoriesPane($, e),
  );

  on('ui.render', { component: 'Pane', requestId: HABITS_PANE }, ($, e) =>
    renderHabitsPane($, e),
  );
};
