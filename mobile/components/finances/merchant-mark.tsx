import { useState } from "react";
import { View } from "react-native";
import { Image } from "@/components/ui/image";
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
} from "@/components/ui/icon-artwork";
import { useCSSVariable } from "uniwind";

import {
  categoryIconKey,
  type CategoryIconKey,
} from "../../../lib/finance/category-icon";
import { faviconUrlForDomain } from "../../../lib/finance/merchant-domain";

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
  size = 28,
}: {
  domain?: string | null;
  categorySlug?: string | null;
  size?: number;
}) {
  const [faviconFailed, setFaviconFailed] = useState(false);
  const mutedColor = useCSSVariable("--color-muted-foreground") as
    | string
    | undefined;
  const mutedBg = useCSSVariable("--color-muted") as string | undefined;
  const faviconSrc =
    domain && !faviconFailed ? faviconUrlForDomain(domain, 64) : null;
  const Icon = ICONS[categoryIconKey(categorySlug)];

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: mutedBg ?? "#f4f4f5",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {faviconSrc ? (
        <Image
          source={{ uri: faviconSrc }}
          style={{ width: size - 6, height: size - 6 }}
          contentFit="contain"
          onError={() => setFaviconFailed(true)}
        />
      ) : (
        <Icon
          size={Math.round(size * 0.5)}
          color={mutedColor ?? "#71717a"}
          strokeWidth={1.75}
        />
      )}
    </View>
  );
}
