import { atom, read, update } from 'claude-code';
import type { EngineInterface, RenderInput } from 'claude-code';

import type { Analysis, Batch, Decisions, Selected, Session, Summary } from '../types';

import { WINDOW_DAYS } from './constants';
import { formatAge, loadSessions, progressBar, projectDir } from './habits';
import { loadReduction } from './reduce';
import { analyseAll, decide } from './analyse';
import { loadDescribed, showStoredSummary, stopBatch, summariseSession } from './summarise';

// The values the pane reads, declared again here: the validator reads an atom
// only from the file that uses it.
const sessions = atom({ plugin: 'obsidian', key: 'habitSessions' } as const, [] as Session[], {
  shape: 'sessions-1',
});

// The session shown reduced; its id is empty for none.
const selected = atom(
  { plugin: 'obsidian', key: 'habitSelected' } as const,
  { id: '', reduction: { prompts: 0, toolCalls: 0, tools: [], files: [], turns: [] } } as Selected,
  { shape: 'selected-2' },
);

// The tasks the model found in the selected session.
const summary = atom(
  { plugin: 'obsidian', key: 'habitSummary' } as const,
  { status: 'idle' } as Summary,
  { shape: 'summary-1' },
);

// How each session stands: described, or skipped.
const described = atom(
  { plugin: 'obsidian', key: 'habitDescribed' } as const,
  {} as Record<string, 'done' | 'skipped'>,
  { shape: 'described-2' },
);

// The progress of describing every session.
const batch = atom(
  { plugin: 'obsidian', key: 'habitBatch' } as const,
  { status: 'idle' } as Batch,
  { shape: 'batch-1' },
);

// The suggestions the model made across the sessions, and what was decided.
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

// The key of the suggestion whose details are open; empty for none.
const openSuggestion = atom(
  { plugin: 'obsidian', key: 'habitOpenSuggestion' } as const,
  '',
  { shape: 'open-suggestion-1' },
);

// How many sessions a suggestion names before it says "and N more".
const SESSIONS_SHOWN = 4;

// How many failed sessions the Analyze box names.
const FAILURES_SHOWN = 5;

const NONE: Selected = {
  id: '',
  reduction: { prompts: 0, toolCalls: 0, tools: [], files: [], turns: [] },
};

// Draws the habits pane: the project's recent sessions, or one session
// reduced to what was asked and which tools ran.
export async function renderHabitsPane(
  $: EngineInterface,
  e: RenderInput<'Pane'>,
) {
  const { Box, Text, Button } = $.ui.resolve(e);
  const list = await read($, sessions);
  const current = await read($, selected);
  const taskSummary = await read($, summary);
  const marks = await read($, described);
  const progress = await read($, batch);
  const found = await read($, analysis);
  const choices = await read($, decisions);
  const openKey = await read($, openSuggestion);
  const session = list.find((s) => s.id === current.id);
  const now = await $.clock.now();
  const rows = e.viewport?.rows ?? 24;

  const header = (
    <Box flexDirection="column">
      <Box flexDirection="row" justifyContent="space-between">
        <Text bold>Habits</Text>
        <Button
          label="Refresh"
          variant="primary"
          onPress={() => {
            void loadSessions($).then(async (found) => {
              await update($, sessions, () => found);
              await loadDescribed($, found);
            });
          }}
        />
      </Box>
      <Text dimColor>
        {list.length === 0
          ? 'No recent sessions found.'
          : `${list.length} sessions · last ${WINDOW_DAYS} days · ${list.filter((s) => marks[s.id] === 'done').length} described`}
      </Text>
    </Box>
  );

  if (session !== undefined) {
    const { reduction } = current;
    // The tools take a line each, and the rest of the pane about 12 lines.
    const room = Math.max(1, rows - 12 - reduction.tools.length);

    return (
      <Box flexDirection="column" gap={1}>
        {header}
        <Box
          flexDirection="column"
          gap={1}
          borderStyle="round"
          borderColor="claude"
          paddingX={1}
        >
          <Box flexDirection="column">
            <Box flexDirection="row" justifyContent="space-between">
              <Text bold color="claude">
                {session.name}
              </Text>
              <Button
                label="Back"
                plain
                dimColor
                onPress={() => {
                  void update($, selected, () => NONE);
                  void update($, summary, () => ({ status: 'idle' }));
                }}
              />
            </Box>
            <Text dimColor>
              {`last active ${formatAge(now, session.mtimeMs)} ago · ${reduction.prompts} prompts · ${reduction.toolCalls} tool calls`}
            </Text>
          </Box>
          {reduction.tools.length > 0 && (
            <Box flexDirection="column">
              <Text bold>Tools</Text>
              {reduction.tools.map((t: { name: string; count: number }) => (
                <Box key={t.name} flexDirection="row" justifyContent="space-between">
                  <Text>{t.name}</Text>
                  <Text dimColor>{`×${t.count}`}</Text>
                </Box>
              ))}
            </Box>
          )}
          {reduction.files.length > 0 && (
            <Box flexDirection="column">
              <Text bold>{`Files touched (${reduction.files.length})`}</Text>
              {reduction.files.slice(0, room).map((path: string) => (
                <Text key={path}>{path}</Text>
              ))}
              {reduction.files.length > room && (
                <Text dimColor>{`and ${reduction.files.length - room} more files`}</Text>
              )}
            </Box>
          )}
        </Box>
        <Box
          flexDirection="column"
          gap={1}
          borderStyle="round"
          borderColor="claude"
          paddingX={1}
        >
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold color="claude">Tasks</Text>
            {taskSummary.status === 'running' ? (
              <Text color="claude">Reading the session…</Text>
            ) : (
              <Button
                label={taskSummary.status === 'done' ? 'Describe again' : 'Describe tasks'}
                variant="secondary"
                onPress={() => {
                  void summariseSession($, session.id);
                }}
              />
            )}
          </Box>
          {taskSummary.status === 'skipped' && (
            <Text dimColor>{`Skipped: ${taskSummary.reason}`}</Text>
          )}
          {taskSummary.status === 'failed' && (
            <Text color="red">{taskSummary.message}</Text>
          )}
          {taskSummary.status === 'done' && taskSummary.tasks.length === 0 && (
            <Text dimColor>No tasks found in this session.</Text>
          )}
          {taskSummary.status === 'done' &&
            taskSummary.tasks.map((task, i) => (
              <Box key={String(i)} flexDirection="column">
                <Text bold color="claude">{task.title}</Text>
                {task.goal !== '' && <Text dimColor>{task.goal}</Text>}
                {task.steps.map((step, n) => (
                  <Text key={String(n)}>{`${n + 1}. ${step}`}</Text>
                ))}
                {task.varies !== '' && (
                  <Text dimColor>{`Varies: ${task.varies}`}</Text>
                )}
                {task.files.length > 0 && (
                  <Text dimColor>{`Files: ${task.files.join(', ')}`}</Text>
                )}
              </Box>
            ))}
        </Box>
      </Box>
    );
  }

  const room = Math.max(1, rows - 9);

  return (
    <Box flexDirection="column" gap={1}>
      {header}
      {list.length > 0 && (
        <Box
          flexDirection="column"
          borderStyle="round"
          borderColor="claude"
          paddingX={1}
        >
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold color="claude">Analyze</Text>
            {progress.status === 'running' ? (
              <Button
                label={progress.isStopping ? 'Stopping…' : 'Stop'}
                variant="secondary"
                onPress={() => {
                  void stopBatch($);
                }}
              />
            ) : found.status === 'running' ? (
              <Text color="claude">Looking across the sessions…</Text>
            ) : (
              <Button
                label="Analyze"
                variant="primary"
                onPress={() => {
                  void analyseAll($, list);
                }}
              />
            )}
          </Box>
          <Text dimColor>
            {progress.status === 'idle' && 'Describes the tasks in every session, then looks across them for what could be reused.'}
            {progress.status === 'running' &&
              [
                progress.total === 0 && 'Every session is already described.',
                progress.skipped > 0 && `${progress.skipped} already described`,
                progress.unanswered > 0 && `${progress.unanswered} skipped`,
                progress.failed.length > 0 && `${progress.failed.length} failed`,
              ]
                .filter(Boolean)
                .join(' · ')}
            {progress.status === 'done' &&
              [
                progress.total === 0
                  ? 'Every session is already described.'
                  : `${progress.isStopped ? 'Stopped after' : 'Described'} ${progress.done - progress.failed.length - progress.unanswered} of ${progress.total} sessions`,
                progress.skipped > 0 && `${progress.skipped} already described`,
                progress.unanswered > 0 && `${progress.unanswered} skipped`,
                progress.failed.length > 0 && `${progress.failed.length} failed`,
              ]
                .filter(Boolean)
                .join(' · ')}
          </Text>
          {progress.status === 'running' && progress.total > 0 && (
            <Box flexDirection="row" gap={1}>
              <Text color="claude">
                {progressBar(progress.done, progress.total, Math.max(10, Math.min(40, (e.viewport?.columns ?? 60) - 14)))}
              </Text>
              <Text dimColor>{`${Math.floor((progress.done / progress.total) * 100)}%`}</Text>
            </Box>
          )}
          {progress.status !== 'idle' &&
            progress.failed.slice(0, FAILURES_SHOWN).map((f) => (
              <Text key={f.id} color="red">{`${f.name}: ${f.message}`}</Text>
            ))}
          {progress.status !== 'idle' && progress.failed.length > FAILURES_SHOWN && (
            <Text dimColor>{`and ${progress.failed.length - FAILURES_SHOWN} more failed`}</Text>
          )}
        </Box>
      )}
      {found.status === 'failed' && <Text color="red">{found.message}</Text>}
      {found.status === 'done' && (
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="row" justifyContent="space-between">
            <Text bold color="claude">
              {`Suggestions (${found.suggestions.filter((s) => choices[s.key] !== 'ignored').length})`}
            </Text>
            <Text dimColor>
              {[
                `from ${found.sessionCount} sessions`,
                found.suggestions.some((s) => choices[s.key] === 'ignored') &&
                  `${found.suggestions.filter((s) => choices[s.key] === 'ignored').length} ignored`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </Box>
          {found.suggestions.length === 0 && (
            <Text dimColor>Nothing in these sessions stood out as worth reusing.</Text>
          )}
          {found.suggestions
            .filter((s) => choices[s.key] !== 'ignored')
            .map((s) => (
              <Box
                key={s.key}
                flexDirection="column"
                gap={1}
                borderStyle="round"
                borderColor="claude"
                paddingX={1}
              >
                <Box flexDirection="column">
                  <Box flexDirection="row" justifyContent="space-between">
                    <Text bold color="claude">{s.name}</Text>
                    <Text dimColor>
                      {`${s.kind} · ${s.sessions.length} ${s.sessions.length === 1 ? 'session' : 'sessions'}`}
                    </Text>
                  </Box>
                  {s.summary !== '' && <Text>{s.summary}</Text>}
                </Box>
                {s.why !== '' && <Text dimColor>{s.why}</Text>}
                {openKey === s.key && (
                  <Box flexDirection="column">
                    {s.steps.map((step, n) => (
                      <Text key={String(n)}>{`${n + 1}. ${step}`}</Text>
                    ))}
                    {s.inputs !== '' && <Text dimColor>{`You provide: ${s.inputs}`}</Text>}
                    <Text dimColor>
                      {`From: ${s.sessions.slice(0, SESSIONS_SHOWN).map((x) => x.name).join(', ')}${s.sessions.length > SESSIONS_SHOWN ? ` and ${s.sessions.length - SESSIONS_SHOWN} more` : ''}`}
                    </Text>
                  </Box>
                )}
                <Box flexDirection="row" justifyContent="space-between">
                  <Button
                    label={openKey === s.key ? '▾ Details' : '▸ Details'}
                    plain
                    dimColor
                    onPress={() => {
                      void update($, openSuggestion, (key) => (key === s.key ? '' : s.key));
                    }}
                  />
                  {choices[s.key] === 'accepted' ? (
                    <Box flexDirection="row" gap={1}>
                      <Text color="green">✓ Accepted</Text>
                      <Button
                        label="Undo"
                        plain
                        dimColor
                        onPress={() => {
                          void decide($, s.key, undefined);
                        }}
                      />
                    </Box>
                  ) : (
                    <Box flexDirection="row" gap={1}>
                      <Button
                        label="Accept"
                        variant="primary"
                        onPress={() => {
                          void decide($, s.key, 'accepted');
                        }}
                      />
                      <Button
                        label="Ignore"
                        variant="secondary"
                        onPress={() => {
                          void decide($, s.key, 'ignored');
                        }}
                      />
                    </Box>
                  )}
                </Box>
              </Box>
            ))}
        </Box>
      )}
      {list.length > 0 && (
        <Box
          flexDirection="column"
          borderStyle="round"
          borderColor="claude"
          paddingX={1}
        >
          <Box marginBottom={1}>
            <Text bold color="claude">
              {`Sessions (${list.length})`}
            </Text>
          </Box>
          {list.slice(0, room).map((s) => (
            <Box key={s.id} flexDirection="row" justifyContent="space-between">
              <Box flexDirection="row" gap={1}>
                {marks[s.id] === 'skipped' ? (
                  <Text dimColor>–</Text>
                ) : (
                  <Text color="green">{marks[s.id] === 'done' ? '✓' : ' '}</Text>
                )}
              <Button
                label={s.name}
                plain
                onPress={() => {
                  void projectDir($)
                    .then((dir) => loadReduction($, `${dir}/${s.id}.jsonl`))
                    .then((reduction) =>
                      update($, selected, () => ({ id: s.id, reduction })),
                    )
                    .then(() => showStoredSummary($, s.id));
                }}
              />
              </Box>
              <Text dimColor>{formatAge(now, s.mtimeMs)}</Text>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}
