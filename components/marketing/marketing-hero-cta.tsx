"use client";

import { DownloadIcon } from "lucide-react";
import { PearlIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { DOWNLOAD_PATH, IOS_APP_STORE_URL } from "@/lib/marketing";
import { cn } from "@/lib/utils";

export function MarketingHeroCta({
  onGetStarted,
  className,
  macosDownloadURL,
}: {
  readonly onGetStarted: () => void;
  readonly className?: string;
  readonly macosDownloadURL?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <Button onClick={onGetStarted} type="button">
        <PearlIcon className="size-4" />
        Get started free
      </Button>
      <Button asChild variant="outline">
        <a href={IOS_APP_STORE_URL} rel="noreferrer">
          <DownloadIcon /> Download for iOS
        </a>
      </Button>
      <Button asChild variant="outline">
        <a href={macosDownloadURL ?? DOWNLOAD_PATH} rel="noreferrer">
          <DownloadIcon /> Download for Mac
        </a>
      </Button>
    </div>
  );
}
