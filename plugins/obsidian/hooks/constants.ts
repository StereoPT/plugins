// A memory this many days old, or more, counts as stale in the memories pane.
export const STALE_DAYS = 90;

// How many days back the habits pane looks for sessions.
export const WINDOW_DAYS = 15;

export const DAY_MS = 24 * 60 * 60 * 1000;

export const MINUTE_MS = 60 * 1000;

// A session in which the person gave fewer prompts than this is left out of
// the habits list.
export const MIN_PROMPTS = 4;
