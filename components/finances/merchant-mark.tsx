"use client";

import { useState } from "react";
import {
  CarIcon,
  CoffeeIcon,
  DumbbellIcon,
  GiftIcon,
  HeartPulseIcon,
  HomeIcon,
  LandmarkIcon,
  MonitorIcon,
  PhoneIcon,
  PiggyBankIcon,
  PlaneIcon,
  PuzzleIcon,
  ShieldIcon,
  ShoppingCartIcon,
  ShirtIcon,
  StoreIcon,
  TvIcon,
  UtensilsIcon,
  WalletIcon,
  type LucideIcon,
} from "lucide-react";

import {
  categoryIconKey,
  type CategoryIconKey,
} from "@/lib/finance/category-icon";
import { faviconUrlForDomain } from "@/lib/finance/merchant-domain";
import { cn } from "@/lib/utils";

const ICONS: Record<CategoryIconKey, LucideIcon> = {
  car: CarIcon,
  coffee: CoffeeIcon,
  utensils: UtensilsIcon,
  plane: PlaneIcon,
  dumbbell: DumbbellIcon,
  puzzle: PuzzleIcon,
  "shopping-cart": ShoppingCartIcon,
  home: HomeIcon,
  "heart-pulse": HeartPulseIcon,
  shield: ShieldIcon,
  phone: PhoneIcon,
  tv: TvIcon,
  monitor: MonitorIcon,
  shirt: ShirtIcon,
  gift: GiftIcon,
  landmark: LandmarkIcon,
  "piggy-bank": PiggyBankIcon,
  wallet: WalletIcon,
  store: StoreIcon,
};

export function MerchantMark({
  domain,
  categorySlug,
  className,
  size = 28,
}: {
  domain?: string | null;
  categorySlug?: string | null;
  className?: string;
  size?: number;
}) {
  const [faviconFailed, setFaviconFailed] = useState(false);
  const faviconSrc =
    domain && !faviconFailed ? faviconUrlForDomain(domain, 64) : null;
  const Icon = ICONS[categoryIconKey(categorySlug)];

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground",
        className,
      )}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {faviconSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={faviconSrc}
          alt=""
          width={size}
          height={size}
          className="size-full object-contain p-1"
          onError={() => setFaviconFailed(true)}
        />
      ) : (
        <Icon className="size-[55%]" strokeWidth={1.75} />
      )}
    </span>
  );
}
