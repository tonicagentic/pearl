import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";

/** Grouped card chrome used by Settings and plugin lists. */
export function SettingsCard({ children }: { readonly children: ReactNode }) {
  return <Card>{children}</Card>;
}
