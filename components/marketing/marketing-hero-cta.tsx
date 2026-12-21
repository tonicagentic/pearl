"use client";

import Link from "next/link";
import { useIsIosDevice } from "@/components/marketing/use-is-ios-device";
import { Button } from "@/components/ui/button";
import { IOS_APP_STORE_URL } from "@/lib/marketing";
import { cn } from "@/lib/utils";

/** Notion-style hero pills — primary + muted secondary. */
export const marketingHeroCtaClassName =
  "h-11 rounded-full px-7 text-sm font-semibold sm:h-12 sm:min-w-[11rem] sm:px-8 sm:text-base";

export function MarketingHeroCta({
  onGetStarted,
  className,
}: {
  readonly onGetStarted: () => void;
  readonly className?: string;
}) {
  const isIos = useIsIosDevice();
  const iosHref = isIos ? IOS_APP_STORE_URL : "/download";

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-center gap-3 sm:gap-3.5",
        className,
      )}
    >
      <Button
        className={marketingHeroCtaClassName}
        onClick={onGetStarted}
        type="button"
      >
        Get started free
      </Button>
      <Button
        asChild
        className={cn(
          marketingHeroCtaClassName,
          "bg-muted text-foreground hover:bg-muted/80",
        )}
        variant="secondary"
      >
        {isIos ? (
          <a href={iosHref} rel="noreferrer">
            Download for iOS
          </a>
        ) : (
          <Link href={iosHref}>Download for iOS</Link>
        )}
      </Button>
    </div>
  );
}