import { pathIcon } from "./icon-outline";

// Rune normal doesn't include these states. In particular, don't show a live
// camera or Wi-Fi glyph when the control is off, or a grip for the more menu.
export const BellIcon = pathIcon("M5 10a7 7 0 0 1 14 0c0 4 2 5 2 7H3c0-2 2-3 2-7ZM10 20a2.5 2.5 0 0 0 4 0");
export const CircleDashedIcon = pathIcon("M10 2.2a10 10 0 0 1 4 0M17.5 3.65a10 10 0 0 1 2.85 2.85M21.8 10a10 10 0 0 1 0 4M20.35 17.5a10 10 0 0 1-2.85 2.85M14 21.8a10 10 0 0 1-4 0M6.5 20.35a10 10 0 0 1-2.85-2.85M2.2 14a10 10 0 0 1 0-4M3.65 6.5A10 10 0 0 1 6.5 3.65");
export const EllipsisIcon = pathIcon("M4.5 12h.01M12 12h.01M19.5 12h.01");
export const MoreHorizontalIcon = EllipsisIcon;
export const MoreVerticalIcon = pathIcon("M12 4.5v.01M12 12v.01M12 19.5v.01");
export const ImageOffIcon = pathIcon("M3 3l18 18M8 3h10a3 3 0 0 1 3 3v10M3 8v10a3 3 0 0 0 3 3h10M4 19l6-6 3 3M16 8h.01");
export const Loader2Icon = pathIcon("M21 12a9 9 0 1 1-9-9");
export const Loader2 = Loader2Icon;
export const SignalLowIcon = pathIcon("M4 19v-3M9 19v-.1M14 19v-.1M19 19v-.1");
export const SignalMediumIcon = pathIcon("M4 19v-3M9 19v-7M14 19v-.1M19 19v-.1");
export const SignalHighIcon = pathIcon("M4 19v-3M9 19v-7M14 19V8M19 19V4");
export const SwitchCameraIcon = pathIcon("M3 10a9 9 0 0 1 16-4l2 3M21 4v5h-5M21 14a9 9 0 0 1-16 4l-2-3M3 20v-5h5M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z");
export const VideoOffIcon = pathIcon("M3 3l18 18M8 5h5a2 2 0 0 1 2 2v3l6-4v11M3 8v9a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-2");
export const WifiOffIcon = pathIcon("M3 3l18 18M8 5.5A16 16 0 0 1 22 8M2 8q1.5-1 3-1.5M5 12q2-1.5 4-1.8M13.5 10q3 .2 5.5 2M8 16q3.5-2.5 7-.5M12 20h.01");

// Tools and finance categories.
export const BriefcaseIcon = pathIcon("M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M5 7h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-8a3 3 0 0 1 3-3ZM2 12q10 4 20 0M12 13v3");
export const Building2Icon = pathIcon("M3 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M14 9h5a2 2 0 0 1 2 2v10H3M7 8h3M7 12h3M7 16h3M17 13h1M17 17h1");
export const CarIcon = pathIcon("M4 11l2-5q.4-1 2-1h8q1.6 0 2 1l2 5M4 11h16l2 2v5H2v-5Zm0 7v2m16-2v2M6 14.5h1m10 0h1");
export const CoffeeIcon = pathIcon("M3 9h14v6a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6Zm14 1h2a3 3 0 0 1 0 6h-2M6 3v2m4-2v2m4-2v2");
export const DumbbellIcon = pathIcon("M3 9v6M6 6v12M6 12h12M18 6v12M21 9v6");
export const EraserIcon = pathIcon("M8 21l-5-5a2 2 0 0 1 0-3L13 3a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3L11 21ZM7 9l8 8M10 21h11");
export const KeyIcon = pathIcon("M21 9a6 6 0 0 1-8 5.65L10 18H7v3H3v-4l6.35-6A6 6 0 1 1 21 9ZM16 8h.01");
export const LandmarkIcon = pathIcon("M2 8l10-5 10 5H2Zm3 4v5m5-5v5m4-5v5m5-5v5M3 21h18");
export const MusicIcon = pathIcon("M9 17V6l12-3v12M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM21 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z");
export const PaletteIcon = pathIcon("M12 22a10 10 0 1 1 10-10c0 3-2 4-5 4h-2q-2 0-1 3t-2 3ZM7 10h.01M11 7h.01M16 9h.01M7 15h.01");
export const PlaneIcon = pathIcon("M10 10V5q0-3 2-3t2 3v5l8 5v2l-8-2v3l2 3v1l-4-1-4 1v-1l2-3v-3l-8 2v-2Z");
export const QuoteIcon = pathIcon("M3 6h7v7q0 5-6 6l3-6H3ZM14 6h7v7q0 5-6 6l3-6h-4Z");
export const ShirtIcon = pathIcon("M8 3a4 4 0 0 0 8 0l6 3-2 6-3-1v10H7V11l-3 1-2-6Z");
export const UtensilsIcon = pathIcon("M4 3v5a3 3 0 0 0 6 0V3M7 3v18M19 21V3q-5 3-5 11h5");
export const WrenchIcon = pathIcon("M14 3a6 6 0 0 0-4 8L3 18a2.1 2.1 0 0 0 3 3l7-7a6 6 0 0 0 8-5l-4 3-5-5 3-4Z");

// Project picker: each saved key must keep a unique, recognizable silhouette.
export const AnchorIcon = pathIcon("M15 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM12 8v13M8 11h8M3 14q2 7 9 7t9-7M3 17v-3h3m12 0h3v3");
export const BirdIcon = pathIcon("M3 19l5-8q3-7 8-7 4 0 4 4l2 2-3 1q-1 8-10 8ZM10 15l4-4M16 8h.01");
export const CatIcon = pathIcon("M4 11V4l5 3q3-1 6 0l5-3v7c3 6-2 10-8 10s-11-4-8-10ZM8 13h.01M16 13h.01M11 16h2l-1 1Z");
export const DogIcon = pathIcon("M6 13v3q0 5 6 5t6-5v-3M9 5h6M9 5Q5 1 3 7l-1 5q5 3 7-7ZM15 5q4-4 6 2l1 5q-5 3-7-7ZM10 12h.01M14 12h.01M11 16h2l-1 1Z");
export const FeatherIcon = pathIcon("M3 21L16 8M5 19v-6l8-8a4.25 4.25 0 0 1 6 6l-2 2h-4l2 2-4 4Z");
export const FishIcon = pathIcon("M7 12q7-11 15 0-8 11-15 0Zm0 0L2 7v10ZM17 11h.01");
export const FlameIcon = pathIcon("M11 2q8 6 9 12a8 8 0 0 1-16 0q0-3 3-6l2 4q4-3 2-10ZM12 15q-4 4 0 7 4-3 0-7Z");
export const Flower2Icon = pathIcon("M9 6a3 3 0 0 1 6 0 3 3 0 0 1 0 6 3 3 0 0 1-6 0 3 3 0 0 1 0-6ZM12 9h.01M12 15v6M6 17q6 0 6 4 0-4 6-4");
export const Gamepad2Icon = pathIcon("M7 6h10q3 0 4 5l1 5q0 5-4 2l-3-3H9l-3 3q-4 3-4-2l1-5q1-5 4-5ZM6 11h4M8 9v4M15 12h.01M18 10h.01");
export const GemIcon = pathIcon("M2 9l5-6h10l5 6-10 12ZM2 9h20M12 3L8 9l4 12 4-12Z");
export const HammerIcon = pathIcon("M6 5q6-6 12 0l4 4-4 4-4-4-2 2-4-4ZM10 9l-7 9a2 2 0 0 0 3 3l8-11");
export const HexagonIcon = pathIcon("M12 2l9 5v10l-9 5-9-5V7Z");
export const LeafIcon = pathIcon("M5 19Q0 6 13 5q5 0 8-3 1 20-16 17ZM3 21l12-10");
export const LightbulbIcon = pathIcon("M9 17c0-4-4-4-4-8a7 7 0 0 1 14 0c0 4-4 4-4 8ZM10 21h4");
export const MegaphoneIcon = pathIcon("M3 9h5l12-5v15L8 14H3ZM8 9v5l2 7H6l-2-7");
export const MountainIcon = pathIcon("M2 20L11 4l5 9 2-3 4 10ZM8 10l3 2 3-2");
export const PawPrintIcon = pathIcon("M5 18q0-3 4-6 3-3 6 0 4 3 4 6t-4 2q-3-1-6 0-4 1-4-2ZM4 9v2m5-7v2m6-2v2m5 3v2");
export const RocketIcon = pathIcon("M7 13Q11 3 21 3q0 10-10 14ZM8 10H5l-3 4 5-1M14 16v3l-4 3 1-5M7 17l-4 4M15 9h.01");
export const ShipIcon = pathIcon("M4 18l-2-6 10-3 10 3-2 6M6 10V6h12v4M12 6V3m0 6v8M2 20q5 3 10 0 5 3 10 0");
export const TentIcon = pathIcon("M2 21L14 3m8 18L10 3M2 21h20M8 21l4-7 4 7");
export const TreePineIcon = pathIcon("M12 2l7 9h-3l5 7H3l5-7H5ZM12 18v4");
export const TrophyIcon = pathIcon("M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v6M8 21h8");
export const UmbrellaIcon = pathIcon("M2 13a10 10 0 0 1 20 0H2ZM12 13v5a3 3 0 0 0 6 0");
