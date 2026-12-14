import {
  AnchorIcon,
  BirdIcon,
  BookIcon,
  BoxIcon,
  BriefcaseIcon,
  Building2Icon,
  CameraIcon,
  CatIcon,
  CoffeeIcon,
  CompassIcon,
  DogIcon,
  FeatherIcon,
  FishIcon,
  FlagIcon,
  FlameIcon,
  Flower2Icon,
  FolderIcon,
  Gamepad2Icon,
  GemIcon,
  GlobeIcon,
  HammerIcon,
  HeartIcon,
  HexagonIcon,
  HomeIcon,
  KeyIcon,
  LandmarkIcon,
  LayersIcon,
  LeafIcon,
  LightbulbIcon,
  MapIcon,
  MegaphoneIcon,
  MountainIcon,
  MusicIcon,
  PackageIcon,
  PaletteIcon,
  PawPrintIcon,
  PlaneIcon,
  RocketIcon,
  ShipIcon,
  SparklesIcon,
  StarIcon,
  SunIcon,
  TargetIcon,
  TentIcon,
  TreePineIcon,
  TrophyIcon,
  UmbrellaIcon,
  WalletIcon,
  WrenchIcon,
  ZapIcon,
  type LucideIcon,
} from "@/components/ui/icon-artwork";

export type ProjectIconEntry = {
  readonly key: string;
  readonly icon: LucideIcon;
  readonly keywords: readonly string[];
};

export type ProjectIconCategory = {
  readonly id: string;
  readonly label: string;
  readonly icons: readonly ProjectIconEntry[];
};

/** Curated Lucide marks for project identity (searchable by keyword). */
export const PROJECT_ICON_CATALOG: readonly ProjectIconCategory[] = [
  {
    id: "work",
    label: "Work & build",
    icons: [
      { key: "briefcase", icon: BriefcaseIcon, keywords: ["work", "job"] },
      { key: "building-2", icon: Building2Icon, keywords: ["office", "company"] },
      { key: "hammer", icon: HammerIcon, keywords: ["build", "tool"] },
      { key: "wrench", icon: WrenchIcon, keywords: ["fix", "tool"] },
      { key: "lightbulb", icon: LightbulbIcon, keywords: ["idea"] },
      { key: "target", icon: TargetIcon, keywords: ["goal", "aim"] },
      { key: "rocket", icon: RocketIcon, keywords: ["launch", "startup"] },
      { key: "megaphone", icon: MegaphoneIcon, keywords: ["announce", "marketing"] },
      { key: "flag", icon: FlagIcon, keywords: ["milestone"] },
      { key: "trophy", icon: TrophyIcon, keywords: ["win", "award"] },
      { key: "wallet", icon: WalletIcon, keywords: ["money", "finance"] },
      { key: "landmark", icon: LandmarkIcon, keywords: ["bank", "gov"] },
    ],
  },
  {
    id: "objects",
    label: "Objects",
    icons: [
      { key: "box", icon: BoxIcon, keywords: ["package"] },
      { key: "package", icon: PackageIcon, keywords: ["ship"] },
      { key: "folder", icon: FolderIcon, keywords: ["files"] },
      { key: "layers", icon: LayersIcon, keywords: ["stack"] },
      { key: "hexagon", icon: HexagonIcon, keywords: ["shape"] },
      { key: "key", icon: KeyIcon, keywords: ["access"] },
      { key: "gem", icon: GemIcon, keywords: ["diamond"] },
      { key: "book", icon: BookIcon, keywords: ["read", "docs"] },
      { key: "camera", icon: CameraIcon, keywords: ["photo"] },
      { key: "gamepad-2", icon: Gamepad2Icon, keywords: ["game"] },
      { key: "music", icon: MusicIcon, keywords: ["audio"] },
      { key: "palette", icon: PaletteIcon, keywords: ["design", "art"] },
    ],
  },
  {
    id: "places",
    label: "Places & travel",
    icons: [
      { key: "home", icon: HomeIcon, keywords: ["house"] },
      { key: "globe", icon: GlobeIcon, keywords: ["world", "web"] },
      { key: "map", icon: MapIcon, keywords: ["navigate"] },
      { key: "compass", icon: CompassIcon, keywords: ["explore"] },
      { key: "plane", icon: PlaneIcon, keywords: ["flight", "travel"] },
      { key: "ship", icon: ShipIcon, keywords: ["boat"] },
      { key: "anchor", icon: AnchorIcon, keywords: ["harbor"] },
      { key: "tent", icon: TentIcon, keywords: ["camp"] },
      { key: "mountain", icon: MountainIcon, keywords: ["hike"] },
      { key: "umbrella", icon: UmbrellaIcon, keywords: ["rain"] },
    ],
  },
  {
    id: "nature",
    label: "Nature & life",
    icons: [
      { key: "leaf", icon: LeafIcon, keywords: ["plant", "green"] },
      { key: "tree-pine", icon: TreePineIcon, keywords: ["forest"] },
      { key: "flower-2", icon: Flower2Icon, keywords: ["bloom"] },
      { key: "sun", icon: SunIcon, keywords: ["day"] },
      { key: "flame", icon: FlameIcon, keywords: ["fire"] },
      { key: "zap", icon: ZapIcon, keywords: ["energy", "bolt"] },
      { key: "sparkles", icon: SparklesIcon, keywords: ["magic"] },
      { key: "star", icon: StarIcon, keywords: ["favorite"] },
      { key: "heart", icon: HeartIcon, keywords: ["love"] },
      { key: "feather", icon: FeatherIcon, keywords: ["write"] },
      { key: "paw-print", icon: PawPrintIcon, keywords: ["pet"] },
      { key: "cat", icon: CatIcon, keywords: ["pet"] },
      { key: "dog", icon: DogIcon, keywords: ["pet"] },
      { key: "bird", icon: BirdIcon, keywords: ["animal"] },
      { key: "fish", icon: FishIcon, keywords: ["animal"] },
      { key: "coffee", icon: CoffeeIcon, keywords: ["drink"] },
    ],
  },
];

const FALLBACK_MARKS: readonly {
  readonly icon: LucideIcon;
  readonly color: string;
  readonly key: string;
}[] = [
  { icon: BoxIcon, color: "#f97316", key: "box" },
  { icon: PackageIcon, color: "#a855f7", key: "package" },
  { icon: LayersIcon, color: "#06b6d4", key: "layers" },
  { icon: HexagonIcon, color: "#eab308", key: "hexagon" },
  { icon: FolderIcon, color: "#3b82f6", key: "folder" },
  { icon: SparklesIcon, color: "#ec4899", key: "sparkles" },
  { icon: BoxIcon, color: "#14b8a6", key: "box" },
  { icon: PackageIcon, color: "#ef4444", key: "package" },
];

const ICON_BY_KEY: ReadonlyMap<string, LucideIcon> = new Map(
  PROJECT_ICON_CATALOG.flatMap((category) =>
    category.icons.map((entry) => [entry.key, entry.icon] as const),
  ),
);

function hashName(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function projectIconForKey(key: string | null | undefined): LucideIcon | null {
  if (!key) return null;
  return ICON_BY_KEY.get(key) ?? null;
}

/** Resolve mark glyph + hex when persisted fields are missing. */
export function resolveProjectMark(input: {
  readonly name: string;
  readonly iconKey?: string | null;
  readonly colorHex?: string | null;
}): {
  readonly icon: LucideIcon;
  readonly color: string;
  readonly iconKey: string;
} {
  const fallback =
    FALLBACK_MARKS[hashName(input.name.trim() || "project") % FALLBACK_MARKS.length]!;
  const icon = projectIconForKey(input.iconKey) ?? fallback.icon;
  return {
    icon,
    color: input.colorHex?.trim() || fallback.color,
    iconKey: projectIconForKey(input.iconKey) ? input.iconKey! : fallback.key,
  };
}

export function filterProjectIconCatalog(
  query: string,
): readonly ProjectIconCategory[] {
  const q = query.trim().toLowerCase();
  if (!q) return PROJECT_ICON_CATALOG;
  return PROJECT_ICON_CATALOG.map((category) => ({
    ...category,
    icons: category.icons.filter(
      (entry) =>
        entry.key.includes(q) ||
        entry.keywords.some((word) => word.includes(q)) ||
        category.label.toLowerCase().includes(q),
    ),
  })).filter((category) => category.icons.length > 0);
}
