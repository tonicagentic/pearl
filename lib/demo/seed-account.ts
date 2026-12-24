import { and, eq } from "drizzle-orm";

import {
  normalizeWriteInput,
} from "@/lib/automations/store";
import { db } from "@/lib/db/client";
import {
  createArea,
  createIssue,
  findAreaByName,
  listOpenIssues,
  updateIssue,
} from "@/lib/db/issues";
import {
  createGoal,
  listAllGoals,
  updateGoal,
} from "@/lib/db/project-goals";
import {
  createTrackedArea,
  loadResponsibilityWorkspace,
  saveRoutine,
} from "@/lib/db/responsibilities";
import {
  createWikiPage,
  listWikiPages,
  saveWikiPage,
} from "@/lib/db/wiki";
import {
  chat,
  issue,
  pearlAutomation,
  userOnboarding,
} from "@/lib/db/schema";
import { upsertUserProfile } from "@/lib/db/profile";
import { ONBOARDING_VERSION } from "@/lib/onboarding/catalog";
import { userEnvelopeKeyConfigured } from "@/lib/crypto/user-envelope-core";
import {
  MemoryUnavailableError,
  PROFILE_NAMESPACE,
  memoryScopeKey,
  memoryScopeValue,
  mutateProfileMemory,
} from "@/lib/memory/profile-document";
import { emptyMemoryFile } from "@/lib/memory/file-document";
import { loadStore } from "@/lib/memory/store";

import type {
  DemoAccountFixture,
  DemoAutomation,
  DemoResponsibility,
} from "./account-fixtures";

export const DEMO_SEED_VERSION = 1;

export type DemoSeedSummary = {
  readonly profileId: string;
  readonly userId: string;
  readonly goals: number;
  readonly issues: number;
  readonly chats: number;
  readonly memories: number;
  readonly memory: "seeded" | "not-configured";
  readonly automations: number;
  readonly responsibilities: number;
  readonly wikiPages: number;
  readonly finance:
    | "seeded"
    | "not-configured"
    | "not-applicable"
    | "remote-refused";
};

function stableId(profileId: string, domain: string, id: string): string {
  return `demo:${profileId}:${domain}:${id}`;
}

async function ensureArea(userId: string, name: string) {
  return (
    (await findAreaByName(userId, name)) ??
    (await createArea(userId, name))
  );
}

async function seedGoals(userId: string, fixture: DemoAccountFixture) {
  const existing = await listAllGoals(userId);
  for (const goal of fixture.goals) {
    const found = existing.find((row) => row.title === goal.title);
    if (found) {
      await updateGoal(userId, found.id, {
        targetDate: goal.targetDate,
        notes: goal.notes,
        status: "active",
      });
    } else {
      await createGoal(
        userId,
        {
          title: goal.title,
          targetDate: goal.targetDate,
          notes: goal.notes,
        },
        stableId(fixture.id, "goal", goal.id),
      );
    }
  }
}

async function seedIssues(userId: string, fixture: DemoAccountFixture) {
  const existing = await listOpenIssues(userId);
  for (const spec of fixture.issues) {
    const area = await ensureArea(userId, spec.area);
    const found = existing.find((row) => row.title === spec.title);
    if (found) {
      await updateIssue(userId, found.id, {
        title: spec.title,
        description: spec.description,
        areaId: area.id,
        dueDate: spec.dueDate,
        reviewDate: spec.reviewDate,
      });
    } else {
      await createIssue(
        userId,
        {
          title: spec.title,
          description: spec.description,
          areaId: area.id,
          dueDate: spec.dueDate,
          reviewDate: spec.reviewDate,
        },
        stableId(fixture.id, "issue", spec.id),
      );
    }
  }

  const captureArea = await ensureArea(userId, "Inbox");
  const captureTitle = fixture.capture.result.title;
  const capture = existing.find((row) => row.title === captureTitle);
  if (!capture && fixture.capture.result.kind === "issue") {
    await createIssue(
      userId,
      {
        title: captureTitle,
        description: [
          `Captured from: “${fixture.capture.input}”`,
          fixture.capture.result.watchFor
            ? `Watch for: ${fixture.capture.result.watchFor}`
            : null,
        ]
          .filter(Boolean)
          .join("\n\n"),
        areaId: captureArea.id,
        dueDate: fixture.capture.result.dueDate ?? null,
        reviewDate: fixture.capture.result.dueDate ?? null,
      },
      stableId(fixture.id, "capture", "structured-result"),
    );
  }
}

async function upsertDemoChat(input: {
  readonly id: string;
  readonly userId: string;
  readonly title: string;
  readonly turns: readonly {
    readonly role: "user" | "assistant";
    readonly text: string;
  }[];
  readonly automationHidden?: boolean;
  readonly quietCheckedAt?: Date | null;
}) {
  const spokenTurns = input.turns.map((turn, index) => ({
    id: `demo:${input.id}:${index}`,
    role: turn.role,
    text: turn.text,
  }));
  const now = new Date();
  await db
    .insert(chat)
    .values({
      id: input.id,
      userId: input.userId,
      title: input.title,
      kind: input.automationHidden ? "job" : "chat",
      eveOnly: true,
      automationHidden: input.automationHidden ?? false,
      quietCheckedAt: input.quietCheckedAt ?? null,
      spokenTurns,
      lastReadAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: chat.id,
      set: {
        title: input.title,
        automationHidden: input.automationHidden ?? false,
        quietCheckedAt: input.quietCheckedAt ?? null,
        spokenTurns,
        updatedAt: now,
      },
    });
}

async function seedChats(userId: string, fixture: DemoAccountFixture) {
  await upsertDemoChat({
    id: stableId(fixture.id, "chat", "bearings"),
    userId,
    title: "What needs my attention this week?",
    turns: [
      { role: "user", text: fixture.bearings.prompt },
      { role: "assistant", text: fixture.bearings.answer },
      { role: "user", text: "Keep an eye on that and tell me if anything changes." },
      {
        role: "assistant",
        text: `${fixture.continuity.promise} Follow-up is set for ${fixture.continuity.followUpAt}.`,
      },
    ],
  });
  await upsertDemoChat({
    id: stableId(fixture.id, "chat", "capture"),
    userId,
    title: fixture.capture.input,
    turns: [
      { role: "user", text: fixture.capture.input },
      {
        role: "assistant",
        text: `I created “${fixture.capture.result.title}”${
          fixture.capture.result.dueDate
            ? ` for ${fixture.capture.result.dueDate}`
            : ""
        }. ${fixture.continuity.promise}`,
      },
    ],
  });
}

function triggerFor(automation: DemoAutomation): ReturnType<typeof normalizeWriteInput> {
  const parts = automation.cron.split(/\s+/);
  const minute = Number(parts[0] ?? 0);
  const hour = Number(parts[1] ?? 9);
  const weekday = parts[4] && parts[4] !== "*" ? Number(parts[4]) : undefined;
  const weekdays = parts[4] === "1-5";
  return normalizeWriteInput({
    name: automation.name,
    instructions: automation.instructions,
    triggerKind: weekdays ? "weekdays" : weekday !== undefined ? "weekly" : "daily",
    triggerConfig: {
      hour,
      minute,
      ...(weekday !== undefined ? { weekday } : {}),
    },
    timezone: "UTC",
    enabled: true,
    notifyPush: true,
    notifyEmail: false,
  });
}

async function seedAutomations(userId: string, fixture: DemoAccountFixture) {
  for (const automation of fixture.automations) {
    const id = stableId(fixture.id, "automation", automation.id);
    const runId = stableId(fixture.id, "automation-run", automation.id);
    const checkedAt = new Date(automation.lastRunAt);
    const quiet = automation.lastRun === "quiet";
    await upsertDemoChat({
      id: runId,
      userId,
      title: automation.name,
      turns: quiet
        ? []
        : [{ role: "assistant", text: automation.result }],
      automationHidden: quiet,
      quietCheckedAt: quiet ? checkedAt : null,
    });
    const fields = triggerFor(automation);
    const now = new Date();
    await db
      .insert(pearlAutomation)
      .values({
        id,
        userId,
        ...fields,
        eveScheduleName: stableId(fixture.id, "eve-schedule", automation.id),
        lastChatId: runId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: pearlAutomation.id,
        set: {
          name: fields.name,
          instructions: fields.instructions,
          triggerKind: fields.triggerKind,
          triggerConfig: fields.triggerConfig,
          timezone: fields.timezone,
          enabled: true,
          lastChatId: runId,
          updatedAt: now,
        },
      });
  }
}

function routineSchedule(spec: DemoResponsibility) {
  switch (spec.cadence) {
    case "weekly":
      return { weekday: 1 };
    case "monthly":
      return { monthDay: 1 };
    case "quarterly":
      return { monthDay: 1, month: 1 };
    case "yearly":
      return { monthDay: 1, month: 3 };
    default:
      return {};
  }
}

async function seedResponsibilities(
  userId: string,
  fixture: DemoAccountFixture,
) {
  for (const spec of fixture.responsibilities) {
    const area =
      (await findAreaByName(userId, spec.area)) ??
      (await createTrackedArea(userId, spec.area));
    const workspace = await loadResponsibilityWorkspace(userId);
    const current = workspace.areas
      .flatMap((entry) => entry.routines)
      .find((routine) => routine.name === spec.routine);
    const routine = await saveRoutine(userId, {
      id: current?.id,
      areaId: area.id,
      name: spec.routine,
      cadence: spec.cadence,
      ...routineSchedule(spec),
    });
    if (spec.lastDoneAt) {
      const doneAt = new Date(spec.lastDoneAt);
      const occurrence = spec.lastDoneAt.slice(0, 10);
      const completionId = stableId(
        fixture.id,
        "routine-completion",
        routine.id,
      );
      await db
        .insert(issue)
        .values({
          id: completionId,
          userId,
          title: spec.routine,
          areaId: area.id,
          status: "resolved",
          dueDate: occurrence,
          listId: routine.id,
          listOccurrence: occurrence,
          resolvedAt: doneAt,
          completionNote: "Completed before the demo anchor date.",
          createdAt: doneAt,
          updatedAt: doneAt,
        })
        .onConflictDoUpdate({
          target: issue.id,
          set: {
            resolvedAt: doneAt,
            completionNote: "Completed before the demo anchor date.",
            updatedAt: doneAt,
          },
        });
    }
  }
}

async function seedWiki(userId: string, fixture: DemoAccountFixture) {
  const pages = await listWikiPages(userId);
  for (const spec of fixture.wikiPages) {
    const existing = pages.find((page) => page.title === spec.title);
    if (existing) {
      await saveWikiPage(userId, existing.id, {
        title: spec.title,
        markdown: spec.markdown,
        expectedVersion: existing.version,
        actor: "agent",
      });
    } else {
      await createWikiPage(userId, {
        mutationId: stableId(fixture.id, "wiki", spec.id),
        title: spec.title,
        markdown: spec.markdown,
        actor: "agent",
      });
    }
  }
}

async function seedMemories(userId: string, fixture: DemoAccountFixture) {
  if (!userEnvelopeKeyConfigured()) return "not-configured" as const;
  const scopeValue = memoryScopeValue("email", userId);
  if (!scopeValue) return "not-configured" as const;
  await loadStore(
    {
      userId,
      key: memoryScopeKey(PROFILE_NAMESPACE, scopeValue),
    },
    async () => ({ file: emptyMemoryFile(), version: null }),
  );
  for (const text of [...fixture.memories, fixture.correction]) {
    const add = () =>
      mutateProfileMemory("email", userId, {
        type: "add",
        text,
        pinned: true,
        source: `demo:${fixture.id}`,
      });
    try {
      await add();
    } catch (error) {
      if (
        !(error instanceof MemoryUnavailableError) ||
        error.reason !== "read-failed"
      ) {
        throw error;
      }
      await add();
    }
  }
  return "seeded" as const;
}

function isLocalDatabaseUrl(value: string): boolean {
  try {
    return ["localhost", "127.0.0.1", "::1"].includes(
      new URL(value).hostname,
    );
  } catch {
    return false;
  }
}

async function seedFinance(
  userId: string,
  fixture: DemoAccountFixture,
  allowRemote: boolean,
) {
  if (!fixture.finance) return "not-applicable" as const;
  const financeDatabaseUrl = process.env.FINANCE_DATABASE_URL?.trim();
  if (!financeDatabaseUrl) return "not-configured" as const;
  if (!allowRemote && !isLocalDatabaseUrl(financeDatabaseUrl)) {
    return "remote-refused" as const;
  }

  const {
    financeAccounts,
    financeBills,
    financeBusinessForeignRegistrations,
    financeBusinessObligations,
    financeBusinessPayees,
    financeCategories,
    financeCategoryGroups,
    financeEntities,
    withUserDb,
  } = await import("@/lib/finance/db");

  await withUserDb(userId, async (tx) => {
    const entityId = stableId(fixture.id, "finance-entity", "primary");
    const legalName =
      fixture.finance?.business?.legalName ?? fixture.identity.displayName;
    await tx
      .insert(financeEntities)
      .values({
        id: entityId,
        userId,
        name: legalName,
        legalName,
        slug: `demo-${fixture.id}`,
        taxClass:
          fixture.finance?.business?.entityType === "C-Corp"
            ? "c_corp"
            : "disregarded",
        formationState: fixture.finance?.business?.state ?? null,
        lifecycleStatus: fixture.finance?.business ? "active" : "forming",
        notes: "Deterministic Pearl demo fixture.",
      })
      .onConflictDoUpdate({
        target: financeEntities.id,
        set: {
          name: legalName,
          legalName,
          formationState: fixture.finance?.business?.state ?? null,
          updatedAt: new Date(),
        },
      });

    const groupId = stableId(fixture.id, "finance-group", "operating");
    await tx
      .insert(financeCategoryGroups)
      .values({
        id: groupId,
        userId,
        name: "Operating",
        slug: `demo-${fixture.id}-operating`,
        kind: "lifestyle",
      })
      .onConflictDoNothing();
    const categoryId = stableId(fixture.id, "finance-category", "bills");
    await tx
      .insert(financeCategories)
      .values({
        id: categoryId,
        userId,
        groupId,
        name: "Recurring business bills",
        slug: `demo-${fixture.id}-bills`,
      })
      .onConflictDoNothing();

    const accountId = stableId(fixture.id, "finance-account", "cash");
    await tx
      .insert(financeAccounts)
      .values({
        id: accountId,
        userId,
        entityId,
        name: "Operating cash",
        type: "bank",
        source: "manual",
        balance: (fixture.finance!.cashBalanceCents / 100).toFixed(2),
        balanceAsOf: new Date("2026-12-24T12:00:00Z"),
        notes: "Demo cash balance.",
      })
      .onConflictDoUpdate({
        target: financeAccounts.id,
        set: {
          balance: (fixture.finance!.cashBalanceCents / 100).toFixed(2),
          balanceAsOf: new Date("2026-12-24T12:00:00Z"),
          updatedAt: new Date(),
        },
      });

    for (const [index, bill] of fixture.finance!.bills.entries()) {
      const billId = stableId(fixture.id, "finance-bill", String(index));
      await tx
        .insert(financeBills)
        .values({
          id: billId,
          userId,
          name: bill.name,
          categoryId,
          amount: (bill.amountCents / 100).toFixed(2),
          cadence:
            bill.cadence === "yearly"
              ? "annual"
              : bill.cadence === "weekly"
                ? "weekly"
                : bill.cadence === "quarterly"
                  ? "one_time"
                  : "monthly",
          nextDate: new Date(`${bill.nextDueDate}T12:00:00Z`),
          notes: `Original cadence: ${bill.cadence}.`,
        })
        .onConflictDoUpdate({
          target: financeBills.id,
          set: {
            name: bill.name,
            amount: (bill.amountCents / 100).toFixed(2),
            nextDate: new Date(`${bill.nextDueDate}T12:00:00Z`),
            updatedAt: new Date(),
          },
        });
    }

    const business = fixture.finance!.business;
    if (business) {
      await tx
        .insert(financeBusinessForeignRegistrations)
        .values({
          id: stableId(fixture.id, "registration", business.state),
          userId,
          entityId,
          jurisdiction: `US-${business.state}`,
          registeredAgent: business.registeredAgent,
          status:
            business.registeredAgent.toLowerCase().includes("pending")
              ? "pending"
              : "active",
          notes: business.registeredAgentAddress,
        })
        .onConflictDoUpdate({
          target: financeBusinessForeignRegistrations.id,
          set: {
            registeredAgent: business.registeredAgent,
            notes: business.registeredAgentAddress,
            updatedAt: new Date(),
          },
        });
      for (const [index, obligation] of business.obligations.entries()) {
        await tx
          .insert(financeBusinessObligations)
          .values({
            id: stableId(fixture.id, "obligation", String(index)),
            userId,
            entityId,
            jurisdiction: business.state,
            kind: "annual_filing",
            title: obligation.title,
            dueDate: obligation.dueDate,
            status:
              obligation.status === "in-progress" ? "in_progress" : "upcoming",
            notes: "Seeded demo obligation.",
            source: "manual",
          })
          .onConflictDoUpdate({
            target: financeBusinessObligations.id,
            set: {
              title: obligation.title,
              dueDate: obligation.dueDate,
              status:
                obligation.status === "in-progress"
                  ? "in_progress"
                  : "upcoming",
              updatedAt: new Date(),
            },
          });
      }
    }

    for (const [index, payee] of (fixture.finance!.payees ?? []).entries()) {
      await tx
        .insert(financeBusinessPayees)
        .values({
          id: stableId(fixture.id, "payee", String(index)),
          userId,
          hubEntityId: entityId,
          kind: "contractor",
          displayName: payee.name,
          w9Status: payee.w9Status,
          onboardingStatus:
            payee.w9Status === "verified" ? "active" : "onboarding",
          notes: `Paid ${(payee.amountPaidCents / 100).toFixed(2)} in 2026.`,
        })
        .onConflictDoUpdate({
          target: financeBusinessPayees.id,
          set: {
            displayName: payee.name,
            w9Status: payee.w9Status,
            notes: `Paid ${(payee.amountPaidCents / 100).toFixed(2)} in 2026.`,
            updatedAt: new Date(),
          },
        });
    }
  });
  return "seeded" as const;
}

export async function seedDemoAccount(
  userId: string,
  fixture: DemoAccountFixture,
  options: { readonly allowRemoteFinance?: boolean } = {},
): Promise<DemoSeedSummary> {
  await upsertUserProfile(userId, {
    displayName: fixture.identity.displayName,
    primaryResidence: fixture.identity.primaryResidence,
    planPreferences:
      "Use concise, evidence-backed bearings. Connect current tasks to goals and calendar conflicts.",
    healthNotes: null,
  });
  const completedAt = new Date("2026-12-01T12:00:00.000Z");
  await db
    .insert(userOnboarding)
    .values({
      userId,
      version: ONBOARDING_VERSION,
      status: "completed",
      focusIds: [],
      currentStep: "done",
      tourCompleted: true,
      upgradeOutcome: "continued_free",
      completedAt,
      skippedAt: null,
      updatedAt: completedAt,
    })
    .onConflictDoUpdate({
      target: userOnboarding.userId,
      set: {
        version: ONBOARDING_VERSION,
        status: "completed",
        focusIds: [],
        currentStep: "done",
        tourCompleted: true,
        upgradeOutcome: "continued_free",
        completedAt,
        skippedAt: null,
        updatedAt: completedAt,
      },
    });
  await seedGoals(userId, fixture);
  await seedIssues(userId, fixture);
  await seedChats(userId, fixture);
  await seedAutomations(userId, fixture);
  await seedResponsibilities(userId, fixture);
  await seedWiki(userId, fixture);
  const memory = await seedMemories(userId, fixture);
  const finance = await seedFinance(
    userId,
    fixture,
    options.allowRemoteFinance === true,
  );

  return {
    profileId: fixture.id,
    userId,
    goals: fixture.goals.length,
    issues: fixture.issues.length + 1,
    chats: 2,
    memories: memory === "seeded" ? fixture.memories.length + 1 : 0,
    memory,
    automations: fixture.automations.length,
    responsibilities: fixture.responsibilities.length,
    wikiPages: fixture.wikiPages.length,
    finance,
  };
}

export async function demoAccountIsSeeded(
  userId: string,
  fixture: DemoAccountFixture,
): Promise<boolean> {
  const [goals, issues, chats, onboarding] = await Promise.all([
    listAllGoals(userId),
    listOpenIssues(userId),
    db
      .select({ id: chat.id })
      .from(chat)
      .where(
        and(
          eq(chat.userId, userId),
          eq(chat.id, stableId(fixture.id, "chat", "bearings")),
        ),
      ),
    db
      .select({ status: userOnboarding.status })
      .from(userOnboarding)
      .where(eq(userOnboarding.userId, userId))
      .limit(1),
  ]);
  return (
    fixture.goals.every((goal) => goals.some((row) => row.title === goal.title)) &&
    fixture.issues.every((spec) =>
      issues.some((row) => row.title === spec.title),
    ) &&
    chats.length === 1 &&
    onboarding[0]?.status === "completed"
  );
}
