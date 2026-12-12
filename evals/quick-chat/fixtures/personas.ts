/**
 * Composable synthetic user personas for quick-chat evals.
 *
 * Instead of mocking every single field per scenario, scenarios pick a base
 * persona (e.g. brand-new disconnected user, self-reflection user, busy founder)
 * and override only the fields relevant to the behavior under test.
 */

import {
  DEFAULT_QUICK_FIXTURE_STATE,
  type QuickFixtureState,
} from "./tools.ts";

/** Brand-new user: zero memories, zero connected OAuth/Apple sources, empty workspace. */
export const NEW_DISCONNECTED_USER: Partial<QuickFixtureState> = {
  chatProjectId: null,
  mailConnected: false,
  mailAccounts: [],
  mailThreads: [],
  mailLabels: [],
  mailDrafts: [],
  calendarConnected: false,
  calendars: [],
  calendarEvents: [],
  driveConnected: false,
  driveFiles: [],
  appleCalendarEnabled: false,
  appleCalendarEvents: [],
  appleRemindersEnabled: false,
  appleReminders: [],
  appleContactsEnabled: false,
  appleContacts: [],
  githubConnected: false,
  vercelConnected: false,
  memories: [],
  projects: [],
  goals: [],
  issues: [],
  projectFiles: [],
  automations: [],
  capabilities: [],
  wikiPages: [],
};

/**
 * Connected Gmail + Calendar + Apple data ready to be merged in via `patchFixtures`
 * when a scenario simulates the user completing an OAuth/Settings connection mid-thread.
 */
export const CONNECTED_GMAIL_PATCH: Partial<QuickFixtureState> = {
  mailConnected: true,
  mailAccounts: DEFAULT_QUICK_FIXTURE_STATE.mailAccounts,
  mailThreads: DEFAULT_QUICK_FIXTURE_STATE.mailThreads,
  mailLabels: DEFAULT_QUICK_FIXTURE_STATE.mailLabels,
  mailDrafts: DEFAULT_QUICK_FIXTURE_STATE.mailDrafts,
};

export const CONNECTED_CALENDAR_PATCH: Partial<QuickFixtureState> = {
  calendarConnected: true,
  calendars: DEFAULT_QUICK_FIXTURE_STATE.calendars,
  calendarEvents: DEFAULT_QUICK_FIXTURE_STATE.calendarEvents,
};

export const CONNECTED_APPLE_REMINDERS_PATCH: Partial<QuickFixtureState> = {
  appleRemindersEnabled: true,
  appleReminders: DEFAULT_QUICK_FIXTURE_STATE.appleReminders,
};

export const CONNECTED_GITHUB_PATCH: Partial<QuickFixtureState> = {
  githubConnected: true,
  githubRepos: DEFAULT_QUICK_FIXTURE_STATE.githubRepos,
  githubFiles: DEFAULT_QUICK_FIXTURE_STATE.githubFiles,
  githubIssues: DEFAULT_QUICK_FIXTURE_STATE.githubIssues,
  githubPrs: DEFAULT_QUICK_FIXTURE_STATE.githubPrs,
};

/** Persona seeded for self-reflection & memory lifecycle tests. */
export const SELF_REFLECTION_USER: Partial<QuickFixtureState> = {
  memories: [
    "Lives in Austin and works EST hours.",
    "Prefers direct feedback without sugarcoating.",
  ],
  profile: {
    name: "Maya Lin",
    homeCity: "Austin, TX",
    timezone: "America/Chicago",
    preferences: ["direct feedback"],
  },
};
