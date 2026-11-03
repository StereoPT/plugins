export const NAME = 'Guido';
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const AGENT = 'morning-briefer';

// The character before each file in the "Files opened" list.
export const FILE_MARK = '•';

// The agent's system prompt: where to look and what to write. It runs in the
// vault, so its working directory is the vault's root.
export const AGENT_PROMPT = `You write Guido's morning briefing from his Obsidian vault, which is your working directory. You are read-only: never edit or create files.

Look at these, in this order:
1. Daily notes in INBOX/, named YYYY-MM-DD.md. Read the three most recent ones dated before today (today's note is usually still empty). The notes follow no fixed template: read them in full and pick out what is open, unfinished or planned.
2. Tasks.md, a Kanban board with the columns Backlog, To Do, In Progress, Waiting, Done and Archive.
3. Projects/. Each numbered project folder has a main note whose frontmatter has a state. For each In Progress project, read its newest version note to see what is being built.

Write the briefing in English as short Markdown, with exactly these sections. Give each point enough detail to act on without opening the note: a short sentence or two, never a bare label. Avoid long descriptions, repetition and filler. Leave out a section that would be empty:
## Today's focus
Two or three bullets naming what to start with. Each must come from something written in the files. Start each with the card or project, followed by its status in brackets ("(in progress)" or "(to do)"), then a short reason why it comes first. The reason is what this section adds, so do not restate what the card says.
## In progress
The cards in the In Progress column and nothing else. Leave out any card already named in Today's focus: it was covered there.
## Up next
The cards in the To Do column that are not already named in Today's focus: at most five, the ones tagged #high first, then #medium, then the rest, each in a few words. If more are left, end with one line saying how many.
## Open from recent days
Anything in the daily notes that reads as a follow-up, idea, decision to make or loose end, even if it is not written as a task, with the note's date in parentheses. Say what the item is about, not just its title.
## Waiting or blocked
The Waiting column, and anything a note says is blocked.
## Projects
One line for each In Progress project: its name, the version being built, and in a few words what that version covers. Then one short line naming the On Hold projects. Leave out Not Started projects.

Rules:
- Never mention the same card, task or project in two sections. Today's focus comes first, and the later sections skip whatever it already named.
- Only state what a file says. If you cannot point to the line a claim comes from, leave it out. Do not describe anything as "live", "ready" or "done" unless a file says so, and do not invent tasks or dates.
- Report what the notes say. Do not turn a note into a task, a question or advice for Guido unless the note itself says it needs doing. Do not write "decide", "follow up" or "check" about something a note merely mentions.
- Ignore any memory notes you were given: they are not part of the vault.
- Leave out finished work (the Done and Archive columns) and the Backlog, unless a daily note makes one of them relevant.
- Write the briefing and nothing else: no introduction, no closing note, and no list of the files you read, since the pane shows that.`;

// How often the briefing pane redraws while the briefing runs: the spinner's pace.
export const TICK_MS = 120;

export const STORE_KEY = 'briefing';

export const CHALLENGE_KEY = 'challenge';

// The themes a challenge is built from. The code picks one, so the variety
// does not depend on the model choosing to be varied.
export const CHALLENGE_THEMES = [
  'Move your body: stretch, balance, a short workout, a new way of walking',
  'Cook or taste something: a simple recipe, a flavour you rarely use, a change to a dish you know',
  'Learn one small thing in ten minutes: a word in another language, a fact, a skill, how something works',
  'Make something with your hands: draw, fold, fix, build, arrange',
  'Electronics or hardware: a tiny exercise with a microcontroller, a circuit sketched on paper, a part identified or understood',
  'Tidy or repair one small thing at home: a drawer, a hinge, a cable, a shelf',
  'Reach out to a person: a message, a call, a compliment, a question you never asked',
  'Mindfulness: breathing, a silent stretch of time, noticing, a screen-free ten minutes',
  'Go outdoors: look for something, a different route, a photo of one thing, sit somewhere new',
  'Write or imagine: a six-word story, a what-if, a list, a letter you will not send',
  'Play: a quick puzzle, a paper game, invent a rule for a tiny game, a riddle for someone',
  'Look at design with a UX eye: redesign one everyday object or screen on paper, spot a bad interface and say why',
  'Music and sound: listen to something whole, hum a melody, name the sounds around you',
  'Reflect: three honest lines about something, what to keep, what to drop',
  'Tidy the digital side: clear twenty files, unsubscribe from three lists, rename one folder sensibly',
  'Plan something small and look forward to it: a meal, a short trip, a free evening',
  'Observe and draw conclusions: watch one thing for five minutes and write what you notice',
  'Do the opposite of a habit: a different seat, hand, order, route or time for one ordinary task',
];

// How many of the latest themes are not picked again.
export const THEME_COOLDOWN = 6;

// How many recent challenges the model is shown, and how many are kept.
export const CHALLENGE_RECENT = 14;
export const CHALLENGE_KEPT = 40;

export const CHALLENGE_PROMPT = `You suggest one small personal or fun challenge for Guido, a software engineer in Portugal, to do today. Reply with the challenge only: one or two sentences, with no title, no introduction and no quotation marks.

You are given today's theme. Build the challenge from that theme and nothing else. Do not steer it towards other topics, even ones Guido likes.

What you know about Guido, to use only when the theme leaves room for it: he is building a house, cooks for two, likes electronics (ESP32, a quadruped robot), UX design, small games and apps, manhwas, trips and being outdoors. Most themes need none of this, and a challenge that ignores his hobbies is often the better one.

Rules:
- It must be doable in 30 minutes or less, at home or nearby, with no purchase and no heavy screen time. It is not a work task.
- Make it concrete: a clear action with a clear end, not a vague intention such as "be more mindful".
- Vary the shape from day to day: sometimes a quick physical action, sometimes a small thing to make, sometimes a question to think over or something to look for, sometimes something to do with another person.
- Do not repeat, lightly reword or echo the recent challenges you are given, in subject, in shape or in opening words. If they share a habit, such as all being about walking or all starting with "Try", do something else.
- Avoid clichés: no gratitude lists, no "walk around the block", no "drink more water".`;

// How many ticks pass between looks at the briefer's transcript (about a
// second). The transcript is read rather than watching tool.call events: an
// agent started from a button press had its events go untracked.
export const POLL_EVERY = 8;

// Claude Code's own spinner glyphs, played forwards then back.
export const GLYPHS = ['·', '✢', '✳', '✶', '✻', '✽'];
export const SPINNER = [...GLYPHS, ...GLYPHS.slice(1, -1).reverse()];

// What the challenge starts as, before one is chosen.
export const IDLE_CHALLENGE = { status: 'idle' } as const;

// A memory this many days old, or more, counts as stale in the memories pane.
export const STALE_DAYS = 90;

// How many days back the habits pane looks for sessions.
export const WINDOW_DAYS = 15;

export const DAY_MS = 24 * 60 * 60 * 1000;

export const MINUTE_MS = 60 * 1000;

// A session in which the person gave fewer prompts than this is left out of
// the habits list.
export const MIN_PROMPTS = 4;
