import type { ReactNode } from "react";
import Link from "next/link";

/** Shared chrome for Settings → Money pages. */
export function MoneySettingsFrame({
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description?: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
          <header className="flex flex-col gap-2">
            <Link
              href="/settings/money"
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              ← Money
            </Link>
            <h1 className="text-lg font-semibold">{title}</h1>
            {description ? (
              <p className="text-sm text-muted-foreground">{description}</p>
            ) : null}
          </header>
          {children}
        </div>
      </div>
    </div>
  );
}
