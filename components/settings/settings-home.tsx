"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useChatShell } from "@/app/_components/chat-shell-context";
import { signOutOfPearl } from "@/components/auth/sign-out";
import { DemoProfileSwitcher } from "@/components/demo-profile-switcher";
import { AiTraceSharingSetting } from "@/components/settings/ai-trace-sharing-setting";
import {
  getThemePreference,
  setThemePreference,
  subscribeThemePreference,
  THEME_PREFERENCE_OPTIONS,
  type ThemePreference,
} from "@/components/theme-preference";
import { Button } from "@/components/ui/button";
import {
  BotIcon,
  ChevronRightIcon,
  CoinsIcon,
  ComputerIcon,
  LandmarkIcon,
  Link2Icon,
  Loader2Icon,
  LogOutIcon,
  MoonIcon,
  NotebookPenIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from "@/components/ui/icons";
import { cn } from "@/lib/utils";

const PRIVACY_URL = "https://pearl.diy/privacy";
const TERMS_URL = "https://pearl.diy/terms";

export function SettingsHome() {
  const router = useRouter();
  const { requestSignIn, setupStatus, viewer } = useChatShell();
  const traceSharingAccount = viewer && !viewer.isAnonymous &&
    (setupStatus.authMode === "vercel" || setupStatus.authMode === "email") &&
    setupStatus.storageMode === "database"
    ? viewer.id
    : null;
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const theme = useSyncExternalStore(
    subscribeThemePreference,
    getThemePreference,
    () => "system" as ThemePreference,
  );

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      </header>

      {viewer && setupStatus.authMode !== "local-dev" ? (
        <div className="rounded-lg border bg-card px-4 py-3">
          <p className="truncate text-sm font-medium">{viewer.name}</p>
          <p className="truncate text-xs text-muted-foreground">{viewer.email}</p>
        </div>
      ) : (
        <div className="rounded-lg border bg-card px-4 py-3">
          <p className="text-sm font-medium">
            {setupStatus.authMode === "local-dev" ? "Local development" : "Signed out"}
          </p>
          <p className="text-xs text-muted-foreground">
            {setupStatus.authMode === "local-dev"
              ? "Browser storage"
              : "Sign in to manage your account."}
          </p>
          {setupStatus.authMode !== "local-dev" ? (
            <Button className="mt-3" onClick={() => requestSignIn()} size="sm" type="button">
              Sign in
            </Button>
          ) : null}
        </div>
      )}

      <DemoProfileSwitcher />

      <SettingsSection title="Subscription & usage">
        <SettingsLink
          detail="Plan, billing, and spend"
          href="/settings/usage"
          icon={CoinsIcon}
          label="Plan and usage"
        />
      </SettingsSection>

      <SettingsSection title="Preferences">
        <SettingsLink
          detail="Color, accessories, and motion"
          href="/settings/character"
          icon={SparklesIcon}
          label="Customize Pearl"
        />
        <div className="flex items-center gap-3 px-4 py-3">
          <MoonIcon className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <p className="text-sm">Appearance</p>
            <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label="Appearance">
              {THEME_PREFERENCE_OPTIONS.map((option) => {
                const selected = theme === option.value;
                return (
                  <button
                    aria-checked={selected}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs transition-colors",
                      selected
                        ? "border-foreground bg-foreground text-background"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                    key={option.value}
                    onClick={() => setThemePreference(option.value)}
                    role="radio"
                    type="button"
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="Personalization & agent">
        <SettingsLink
          detail="Name, birthday, and personal context"
          href="/settings/identity"
          icon={NotebookPenIcon}
          label="Personal profile"
        />
        <SettingsLink
          detail="Clothing sizes for shopping fit suggestions"
          href="/settings/shop"
          icon={NotebookPenIcon}
          label="Sizing profile"
        />
        <SettingsLink
          detail="Saved preferences"
          href="/profile"
          icon={NotebookPenIcon}
          label="Memory"
        />
        <SettingsLink
          detail="Desktop control"
          href="/settings/computer"
          icon={ComputerIcon}
          label="Computer Use"
        />
        <SettingsLink
          detail="Remote agents"
          href="/settings/agents"
          icon={BotIcon}
          label="Connected agents"
        />
      </SettingsSection>

      <SettingsSection title="Connected & money">
        <SettingsLink
          detail="Google, GitHub, and more"
          href="/settings/connections"
          icon={Link2Icon}
          label="Connections"
        />
        <SettingsLink
          detail="Accounts, tax, and rules"
          href="/settings/money"
          icon={LandmarkIcon}
          label="Finances"
        />
      </SettingsSection>

      <SettingsSection title="Data & privacy">
        <AiTraceSharingSetting
          key={traceSharingAccount ?? "unavailable"}
          available={traceSharingAccount !== null}
        />
      </SettingsSection>

      <SettingsSection title="Security & activity">
        <SettingsLink
          detail="Approvals, actions, and edits"
          href="/settings/activity"
          icon={ShieldCheckIcon}
          label="Activity"
        />
        {viewer && setupStatus.authMode !== "local-dev" ? (
          <button
            className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-destructive transition-colors hover:bg-muted/40 disabled:opacity-50"
            disabled={signingOut}
            onClick={() => {
              setSignOutError(null);
              setSigningOut(true);
              void signOutOfPearl(setupStatus.authMode)
                .then(() => {
                  router.replace("/");
                  router.refresh();
                })
                .catch((cause) => {
                  setSigningOut(false);
                  setSignOutError(cause instanceof Error ? cause.message : "Failed to sign out.");
                });
            }}
            type="button"
          >
            {signingOut ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <LogOutIcon className="size-4" />
            )}
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        ) : null}
      </SettingsSection>

      {signOutError ? <p className="text-sm text-destructive">{signOutError}</p> : null}

      <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
        <a className="underline" href={PRIVACY_URL}>
          Privacy
        </a>
        <span aria-hidden>·</span>
        <a className="underline" href={TERMS_URL}>
          Terms
        </a>
      </div>
    </div>
  );
}

function SettingsSection({
  children,
  title,
}: {
  readonly children: ReactNode;
  readonly title: string;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="px-1 text-xs font-medium text-muted-foreground">{title}</h2>
      <div className="divide-y overflow-hidden rounded-lg border bg-card">{children}</div>
    </section>
  );
}

function SettingsLink({
  detail,
  href,
  icon: Icon,
  label,
}: {
  readonly detail: string;
  readonly href: string;
  readonly icon: typeof CoinsIcon;
  readonly label: string;
}) {
  return (
    <Link
      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
      href={href}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{detail}</span>
      </span>
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
