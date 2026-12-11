import type { Metadata } from "next";

import { SavedSiteLogins } from "@/components/settings/saved-site-logins";

export const metadata: Metadata = {
  title: "Computer Use",
};

export default function ComputerSettingsPage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <header>
        <h1 className="text-lg font-semibold">Computer Use</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage encrypted browser login sessions Pearl can reuse for Handoff.
        </p>
      </header>
      <SavedSiteLogins />
    </div>
  );
}
