import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function MarketingPhoneFrame({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        "w-[min(100%,292px)] rounded-[2rem] border border-border bg-background p-2 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.35)]",
        className,
      )}
    >
      <div className="mx-auto mb-2 h-1.5 w-14 rounded-full bg-muted" />
      <div className="overflow-hidden rounded-[1.45rem] border border-border bg-card">
        {children}
      </div>
    </div>
  );
}