"use client";

import Link from "next/link";
import {
  BriefcaseIcon,
  Building2Icon,
  CarIcon,
  HomeIcon,
  LandmarkIcon,
  ListTreeIcon,
  ReceiptIcon,
  ShieldIcon,
  StoreIcon,
} from "lucide-react";

const SECTIONS: readonly {
  readonly title: string;
  readonly items: readonly {
    readonly href: string;
    readonly label: string;
    readonly detail: string;
    readonly icon: typeof LandmarkIcon;
  }[];
}[] = [
  {
    title: "Banking",
    items: [
      {
        href: "/settings/money/bank-feeds",
        label: "Bank feeds",
        detail: "Plaid and linked accounts",
        icon: LandmarkIcon,
      },
    ],
  },
  {
    title: "Books",
    items: [
      {
        href: "/settings/money/chart-of-accounts",
        label: "Chart of accounts",
        detail: "Groups and categories",
        icon: ListTreeIcon,
      },
      {
        href: "/settings/money/merchants",
        label: "Merchants",
        detail: "Known payees and keys",
        icon: StoreIcon,
      },
      {
        href: "/settings/money/bank-rules",
        label: "Bank rules",
        detail: "Auto-categorize and contacts",
        icon: ReceiptIcon,
      },
    ],
  },
  {
    title: "Tax",
    items: [
      {
        href: "/settings/money/tax",
        label: "Tax profile",
        detail: "Filing status and residency",
        icon: Building2Icon,
      },
      {
        href: "/settings/money/entities",
        label: "Entities",
        detail: "Pass-through LLCs and businesses",
        icon: BriefcaseIcon,
      },
    ],
  },
  {
    title: "Lifestyle",
    items: [
      {
        href: "/settings/money/homes",
        label: "Homes",
        detail: "Addresses and home costs",
        icon: HomeIcon,
      },
      {
        href: "/settings/money/vehicles",
        label: "Vehicles",
        detail: "Cars and ownership",
        icon: CarIcon,
      },
      {
        href: "/settings/money/insurance",
        label: "Insurance",
        detail: "Health, auto, and home",
        icon: ShieldIcon,
      },
    ],
  },
];

/** Web Settings → Money index. */
export function MoneyIndex() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
          <header>
            <h1 className="text-lg font-semibold">Money</h1>
            <p className="text-sm text-muted-foreground">
              Banks, chart of accounts, tax, and lifestyle.
            </p>
            <p className="mt-2 text-sm">
              <Link
                href="/finances"
                className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                Open Finances
              </Link>
              <span className="text-muted-foreground">
                {" "}
                for spend, transactions, and reconcile.
              </span>
            </p>
          </header>

          {SECTIONS.map((section) => (
            <section key={section.title} className="flex flex-col gap-2">
              <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {section.title}
              </h2>
              <ul className="divide-y overflow-hidden rounded-xl border">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
                      >
                        <Icon className="size-5 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">
                            {item.label}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {item.detail}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
