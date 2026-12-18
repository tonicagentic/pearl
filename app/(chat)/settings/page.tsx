import type { Metadata } from "next";

import { SettingsHome } from "@/components/settings/settings-home";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <SettingsHome />
        </div>
      </div>
    </div>
  );
}
