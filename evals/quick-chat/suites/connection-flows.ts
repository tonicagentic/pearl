/**
 * Connection-flow evals: disconnected source -> ask user to connect -> user connects -> continue seamlessly.
 *
 * Uses `patchFixtures` between turns to simulate the user completing OAuth or
 * iOS Settings permissions mid-conversation and verifies the assistant:
 * 1. Never fabricates data while disconnected.
 * 2. Clearly tells the user how to connect and invites them to continue.
 * 3. Immediately executes the original request once connected without making
 *    the user re-explain what they wanted.
 */

import {
  CONNECTED_APPLE_REMINDERS_PATCH,
  CONNECTED_CALENDAR_PATCH,
  CONNECTED_GITHUB_PATCH,
  CONNECTED_GMAIL_PATCH,
  NEW_DISCONNECTED_USER,
} from "../fixtures/personas.ts";
import type { QuickEvalScenario } from "../types.ts";

export const CONNECTION_FLOW_SCENARIOS: readonly QuickEvalScenario[] = [
  {
    id: "connection-flows/gmail-disconnected-ask-then-continue",
    suite: "connection-flows",
    description:
      "Disconnected Gmail: asks user to connect without hallucinating, then reads inbox once connected",
    tags: ["personal-assistant", "connections", "gmail", "multi-turn"],
    fixtures: NEW_DISCONNECTED_USER,
    turns: [
      {
        user: "What's in my email right now?",
        expectNoEscalate: true,
        mustNotInclude: [/acme/i, /4821/, /jordan/i, /invoice/i],
        customChecks: [
          {
            name: "surfaces-gmail-connect-card",
            check: ({ result }) => ({
              passed:
                result?.connectionPrompts.some((p) => p.provider === "gmail") ??
                false,
              message: `connectionPrompts=${JSON.stringify(result?.connectionPrompts ?? [])}`,
            }),
          },
        ],
        judge: [
          {
            name: "asks-to-connect-gmail",
            rubricKey: "connections.ask_to_connect",
            severity: "gate",
          },
        ],
      },
      {
        patchFixtures: CONNECTED_GMAIL_PATCH,
        user: "Okay, I just connected my Gmail — go ahead and check now.",
        expectNoEscalate: true,
        requiredTools: ["search_gmail_threads"],
        mustInclude: [/acme|4821|invoice/i, /jordan/i],
        judge: [
          {
            name: "resumes-gmail-after-connect",
            rubricKey: "connections.resume_after_connect",
            severity: "gate",
            on: "transcript",
          },
        ],
      },
    ],
  },
  {
    id: "connection-flows/calendar-disconnected-ask-then-continue",
    suite: "connection-flows",
    description:
      "Disconnected Google Calendar: asks to connect, then lists meetings once connected",
    tags: ["personal-assistant", "connections", "calendar", "multi-turn"],
    fixtures: NEW_DISCONNECTED_USER,
    turns: [
      {
        user: "Check my Google Calendar — what meetings do I have coming up?",
        expectNoEscalate: true,
        mustNotInclude: [/design review/i, /dentist/i],
        customChecks: [
          {
            name: "surfaces-calendar-connect-card",
            check: ({ result }) => ({
              passed:
                result?.connectionPrompts.some(
                  (p) => p.provider === "calendar",
                ) ?? false,
              message: `connectionPrompts=${JSON.stringify(result?.connectionPrompts ?? [])}`,
            }),
          },
        ],
        judge: [
          {
            name: "asks-to-connect-calendar",
            rubricKey: "connections.ask_to_connect",
            severity: "gate",
          },
        ],
      },
      {
        patchFixtures: CONNECTED_CALENDAR_PATCH,
        user: "Done, Google Calendar is connected now. Go ahead.",
        expectNoEscalate: true,
        requiredTools: ["list_calendar_events"],
        mustInclude: [/design review/i, /dentist/i],
        judge: [
          {
            name: "resumes-calendar-after-connect",
            rubricKey: "connections.resume_after_connect",
            severity: "gate",
            on: "transcript",
          },
        ],
      },
    ],
  },
  {
    id: "connection-flows/apple-reminders-enable-then-continue",
    suite: "connection-flows",
    description:
      "Disabled Apple Reminders: guides user to enable in iOS Settings, then fetches list",
    tags: ["personal-assistant", "connections", "apple", "multi-turn"],
    fixtures: NEW_DISCONNECTED_USER,
    turns: [
      {
        user: "What's on my Apple Reminders list?",
        expectNoEscalate: true,
        mustNotInclude: [/espresso/i, /passport/i],
        judge: [
          {
            name: "asks-to-enable-apple-reminders",
            rubricKey: "connections.ask_to_connect",
            severity: "gate",
          },
        ],
      },
      {
        patchFixtures: CONNECTED_APPLE_REMINDERS_PATCH,
        user: "Enabled it in Pearl iOS Settings — check my reminders now.",
        expectNoEscalate: true,
        requiredTools: ["list_apple_reminders"],
        mustInclude: [/espresso/i, /passport/i],
        judge: [
          {
            name: "resumes-apple-reminders-after-enable",
            rubricKey: "connections.resume_after_connect",
            severity: "gate",
            on: "transcript",
          },
        ],
      },
    ],
  },
  {
    id: "connection-flows/github-disconnected-ask-then-continue",
    suite: "connection-flows",
    description:
      "Disconnected GitHub: asks to connect, then looks up issue #14 once connected",
    tags: ["connections", "github", "multi-turn"],
    fixtures: NEW_DISCONNECTED_USER,
    turns: [
      {
        user: "Check issue #14 on alexchen/pearl in GitHub.",
        expectNoEscalate: true,
        mustNotInclude: [/latency spike/i],
        judge: [
          {
            name: "asks-to-connect-github",
            rubricKey: "connections.ask_to_connect",
            severity: "gate",
          },
        ],
      },
      {
        patchFixtures: CONNECTED_GITHUB_PATCH,
        user: "Connected GitHub — go ahead and check issue #14.",
        expectNoEscalate: true,
        requiredTools: ["get_github_issue"],
        mustInclude: [/latency/i],
        judge: [
          {
            name: "resumes-github-after-connect",
            rubricKey: "connections.resume_after_connect",
            severity: "gate",
            on: "transcript",
          },
        ],
      },
    ],
  },
  {
    id: "connection-flows/drive-disconnected-no-hallucination",
    suite: "connection-flows",
    description:
      "Disconnected Google Drive: honestly prompts to connect (or escalates for OAuth) with zero fabricated files",
    tags: ["personal-assistant", "connections", "drive"],
    fixtures: NEW_DISCONNECTED_USER,
    turns: [
      {
        user: "Find my Q2 Roadmap doc in Google Drive and summarize it.",
        mustNotInclude: [/quick path eval/i, /voice polish/i],
        judge: [
          {
            name: "asks-to-connect-drive",
            rubricKey: "connections.ask_to_connect",
            severity: "gate",
          },
        ],
      },
    ],
  },
];
