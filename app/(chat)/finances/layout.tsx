import type { ReactNode } from "react";

import { FinancesShell } from "@/components/finances/finances-shell";

export default function FinancesLayout({
  children,
}: {
  readonly children: ReactNode;
}) {
  return (
    <div className="ph-no-capture contents" data-ph-mask="">
      <FinancesShell>{children}</FinancesShell>
    </div>
  );
}
