import type { ReactNode } from "react";
import { BarChart3Icon, PaletteIcon, ShapesIcon } from "lucide-react";
import {
  Code2Icon,
  FolderKanbanIcon,
  GlobeIcon,
  ListTodoIcon,
  NewspaperIcon,
  SearchIcon,
  WalletIcon,
  type LucideIcon,
} from "@/components/ui/icons";

import type { PluginMarkId } from "@/lib/plugins/catalog";
import { cn } from "@/lib/utils";

type BrandSpec = {
  readonly background: string;
  readonly mark: ReactNode;
};

type BuiltinSpec = {
  readonly background: string;
  readonly color: string;
  readonly icon: LucideIcon;
};

const BRAND_LOGOS: Partial<Record<PluginMarkId, BrandSpec>> = {
  gmail: {
    background: "#FCE8E6",
    mark: (
      <path
        d="M2.5 5.5 12 12.25 21.5 5.5V18a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18V5.5Zm1.6-.75L12 10.4l7.9-5.65H4.1Z"
        fill="#EA4335"
      />
    ),
  },
  calendar: {
    background: "#E8F0FE",
    mark: (
      <>
        <rect x="4" y="5" width="16" height="15" rx="2" fill="#1A73E8" />
        <rect
          x="4"
          y="5"
          width="16"
          height="4"
          rx="2"
          fill="#1A73E8"
          opacity="0.35"
        />
        <path
          d="M8 3.5v3M16 3.5v3M8 13h3M13 13h3M8 16.5h3M13 16.5h3"
          fill="none"
          stroke="#fff"
          strokeLinecap="round"
          strokeWidth="1.6"
        />
      </>
    ),
  },
  drive: {
    background: "#E8F0FE",
    mark: (
      <>
        <path d="M8.2 4.5h7.6L22 16.5h-7.6L8.2 4.5Z" fill="#4285F4" />
        <path d="M6.8 5.6 2 16.5h7.2l4.8-8.3-7.2-2.6Z" fill="#0F9D58" />
        <path d="M7.4 18.5 12 11.2l4.6 7.3H7.4Z" fill="#F4B400" />
      </>
    ),
  },
  github: {
    background: "#F0F0F0",
    mark: (
      <path
        d="M12 2.2c-5.4 0-9.8 4.4-9.8 9.8 0 4.3 2.8 8 6.7 9.3.5.1.7-.2.7-.5v-1.7c-2.7.6-3.3-1.3-3.3-1.3-.4-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.7.4-1.1.7-1.3-2.2-.3-4.5-1.1-4.5-4.9 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.7 1 .8-.2 1.6-.3 2.5-.3s1.7.1 2.5.3c1.9-1.3 2.7-1 2.7-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.8-2.3 4.6-4.5 4.9.4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5 3.9-1.3 6.7-5 6.7-9.3 0-5.4-4.4-9.8-9.8-9.8Z"
        fill="#24292F"
      />
    ),
  },
  vercel: {
    background: "#F4F4F5",
    mark: <path d="M12 4.5 21 19.5H3L12 4.5Z" fill="#000" />,
  },
  sheets: {
    background: "#E6F4EA",
    mark: (
      <>
        <rect x="5" y="3.5" width="14" height="17" rx="2" fill="#0F9D58" />
        <path
          d="M8 9h8M8 12.5h8M8 16h8M12 9v7"
          fill="none"
          stroke="#fff"
          strokeLinecap="round"
          strokeWidth="1.4"
        />
      </>
    ),
  },
  slack: {
    background: "#F4EDE4",
    mark: (
      <path
        d="M6.7 14.2a1.5 1.5 0 1 1-1.5-1.5h1.5v1.5Zm.8 0a1.5 1.5 0 1 1 3 0v3.8a1.5 1.5 0 1 1-3 0v-3.8ZM9.8 6.7a1.5 1.5 0 1 1 1.5-1.5v1.5H9.8Zm0 .8a1.5 1.5 0 1 1 0 3H6a1.5 1.5 0 1 1 0-3h3.8ZM17.3 9.8a1.5 1.5 0 1 1 1.5 1.5h-1.5V9.8Zm-.8 0a1.5 1.5 0 1 1-3 0V6a1.5 1.5 0 1 1 3 0v3.8ZM14.2 17.3a1.5 1.5 0 1 1-1.5 1.5v-1.5h1.5Zm0-.8a1.5 1.5 0 1 1 0-3H18a1.5 1.5 0 1 1 0 3h-3.8Z"
        fill="#4A154B"
      />
    ),
  },
  outlook: {
    background: "#E8F1FB",
    mark: (
      <>
        <rect x="3.5" y="5" width="17" height="14" rx="2" fill="#0F6CBD" />
        <path
          d="M5.5 7.5 12 12.2 18.5 7.5"
          fill="none"
          stroke="#fff"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.6"
        />
      </>
    ),
  },
  expo: {
    background: "#000000",
    mark: (
      <path
        d="M0 20.084c.043.53.23 1.063.718 1.778.58.849 1.576 1.315 2.303.567.49-.505 5.794-9.776 8.35-13.29a.761.761 0 011.248 0c2.556 3.514 7.86 12.785 8.35 13.29.727.748 1.723.282 2.303-.567.57-.835.728-1.42.728-2.046 0-.426-8.26-15.798-9.092-17.078-.8-1.23-1.044-1.498-2.397-1.542h-1.032c-1.353.044-1.597.311-2.398 1.542C8.267 3.991.33 18.758 0 19.77Z"
        fill="#fff"
      />
    ),
  },
  shopify: {
    background: "#E8F8F0",
    mark: (
      <path
        d="M16.6 6.2c-.1 0-.3 0-.4.1l-.3-1c0-.1-.1-.1-.2-.1l-1.1.2c-.2-.5-.5-1-1-1.4-.7-.6-1.6-.8-2.5-.6-.3.1-.6.2-.8.4L8.6 3.4c-.1 0-.2 0-.2.1L8 4.6l-1.3.3c-.2 0-.3.2-.3.4L5.2 18c0 .2.1.3.3.4l10.2 2c.1 0 .1 0 .2 0 .1 0 .2-.1.2-.2l1.7-13.3c0-.2-.1-.4-.2-.5l-1-.2Zm-5.3-.8c.3 0 .5.1.7.2l-1.1.2.4-1.5c.3.2.5.6.5 1.1h-.5Zm1.8.4c0 .2 0 .3-.1.5l-1.5.3.5-1.8c.5.2.9.6 1.1 1Zm-4.4 2.2 1-.2.5 3.4c0 .1.1.1.2.1h.1c.1 0 .1-.1.1-.1l.5-2.4 1.1-.2-.6 3.2c-.1.3-.3.5-.6.5-.4.1-.7-.1-.8-.4l-.7-3.7-1.1.2.3-1.4c0-.1.1-.2.2-.2Zm7.2 8.5L8.8 17l.4-2.9 7.1 1.4-.4 1.8Z"
        fill="#95BF47"
      />
    ),
  },
  stripe: {
    background: "#E8F0FE",
    mark: (
      <path
        d="M12.4 9.3c-.9-.4-1.4-.6-1.4-1.1 0-.4.4-.7 1-.7.8 0 1.6.3 2.3.8V5.8A7.6 7.6 0 0 0 12 5.3c-2.5 0-4.2 1.3-4.2 3.5 0 2.7 3.5 3 3.5 4.5 0 .6-.5.9-1.2.9-1 0-2-.4-2.8-1v2.6c.9.4 1.9.6 2.9.6 2.6 0 4.4-1.3 4.4-3.5 0-2.9-3.6-3.1-3.6-4.6Z"
        fill="#635BFF"
      />
    ),
  },
  "icloud-calendar": {
    background: "#E8F0FE",
    mark: (
      <>
        <path
          d="M8.2 9.2a4.2 4.2 0 0 1 7.7-1.5A3.6 3.6 0 0 1 18.5 14H8.8a3.3 3.3 0 0 1-.6-6.5Z"
          fill="#007AFF"
        />
        <rect
          x="7"
          y="14.5"
          width="10"
          height="6"
          rx="1.5"
          fill="#007AFF"
          opacity="0.85"
        />
      </>
    ),
  },
  "apple-reminders": {
    background: "#FFF3E0",
    mark: (
      <>
        <circle cx="6.5" cy="7.5" r="1.6" fill="#007AFF" />
        <rect x="10" y="6.6" width="8.5" height="1.8" rx="0.9" fill="#1C1C1E" opacity="0.8" />
        <circle cx="6.5" cy="12" r="1.6" fill="#FF3B30" />
        <rect x="10" y="11.1" width="8.5" height="1.8" rx="0.9" fill="#1C1C1E" opacity="0.8" />
        <circle cx="6.5" cy="16.5" r="1.6" fill="#FF9500" />
        <rect x="10" y="15.6" width="8.5" height="1.8" rx="0.9" fill="#1C1C1E" opacity="0.8" />
      </>
    ),
  },
  "icloud-drive": {
    background: "#E8F0FE",
    mark: (
      <path
        d="M8.2 10.2a4.2 4.2 0 0 1 7.7-1.5A3.6 3.6 0 0 1 18.5 15H8.8a3.3 3.3 0 0 1-.6-6.5Z"
        fill="#007AFF"
      />
    ),
  },
  "pearl-cloud": {
    background: "#F5F3FF",
    mark: (
      <path
        d="M7.5 15.5a3.2 3.2 0 0 1 .4-6.3 4.4 4.4 0 0 1 8.3 1.2A3 3 0 0 1 17 15.5H7.5Z"
        fill="#6D28D9"
      />
    ),
  },
  postgres: {
    background: "#E8F0FE",
    mark: (
      <path
        d="M12 3.5c-3.6 0-5.8 1.4-5.8 3.2v10.6c0 1.8 2.2 3.2 5.8 3.2s5.8-1.4 5.8-3.2V6.7c0-1.8-2.2-3.2-5.8-3.2Zm0 1.4c2.7 0 4.3.9 4.3 1.8S14.7 8.5 12 8.5 7.7 7.6 7.7 6.7 9.3 4.9 12 4.9Zm0 14.2c-2.7 0-4.3-.9-4.3-1.8v-1.2c1.1.7 2.7 1.1 4.3 1.1s3.2-.4 4.3-1.1v1.2c0 .9-1.6 1.8-4.3 1.8Z"
        fill="#336791"
      />
    ),
  },
  neon: {
    background: "#000000",
    mark: (
      <path
        d="M24 0V24l-9.365-8.045V24H0V0ZM2.942 21.087h8.751V9.563l9.365 8.204V2.919L2.942 2.914Z"
        fill="#34D59A"
        fillRule="evenodd"
      />
    ),
  },
  betterstack: {
    background: "#F4F4F5",
    mark: (
      <path
        d="m.7792 10.7479-.7654 6.6384a2.0957 2.0957 0 0 0 .696 1.8122l1.8965 1.672c.6494.5725 1.658.0145 1.5185-.84L2.6039 10.705c-.1723-1.056-1.7022-1.02-1.8247.0429Zm12.3733 8.714L8.63 6.431c-.5023-1.4472-2.6082-1.3845-3.0203.0898l-1.376 4.9234c-.156.559-.216.8822.0005 1.4212h.5225l1.8993 6.0694c.294.7324.9017 1.3009 1.6611 1.5538l2.8315.9435c1.2417.4137 2.4268-.7513 2.004-1.97zm10.6297-1.0332L15.7907 3.4433c-.6971-1.3072-2.5779-1.2727-3.227.0589l-1.9652 3.9555c-.2375.487-.1274.6608.07.9435.1585.2268.526.2447.6758.012.147-.2287.488-.2076.6058.0375l5.1379 10.687a2.735 2.735 0 0 0 2.1416 1.6016l2.7183.3476c1.4628.1924 2.5299-1.3539 1.8343-2.6582z"
        fill="#000"
      />
    ),
  },
  brex: {
    background: "#F4F4F5",
    mark: (
      <path
        d="M6.5 6.5h6.2c2.4 0 4 1.4 4 3.4 0 1.4-.8 2.5-2.1 3l2.6 4.6h-3.1l-2.3-4.2H9.4v4.2H6.5V6.5Zm2.9 2.3v3.1h3c1.1 0 1.7-.5 1.7-1.5s-.6-1.6-1.7-1.6h-3Z"
        fill="#18181B"
      />
    ),
  },
  x: {
    background: "#000000",
    mark: (
      <path
        d="M4.5 5.5h2.6l3.2 4.4 3.7-4.4h2.5l-4.9 5.8 5.2 7.2h-2.6l-3.5-4.8-4 4.8H4.2l5.1-6L4.5 5.5Z"
        fill="#FFFFFF"
      />
    ),
  },
  docs: {
    background: "#E8F0FE",
    mark: (
      <>
        <rect x="5" y="3.5" width="14" height="17" rx="2" fill="#4285F4" />
        <path
          d="M8.5 9h7M8.5 12.5h7M8.5 16h4.5"
          fill="none"
          stroke="#fff"
          strokeLinecap="round"
          strokeWidth="1.6"
        />
      </>
    ),
  },
  slides: {
    background: "#FEF7E0",
    mark: (
      <>
        <rect x="4" y="4.5" width="16" height="15" rx="2" fill="#F4B400" />
        <rect x="7.5" y="8" width="9" height="6" rx="1" fill="#fff" />
        <path
          d="M9 16.5h6"
          fill="none"
          stroke="#fff"
          strokeLinecap="round"
          strokeWidth="1.5"
        />
      </>
    ),
  },
  "google-contacts": {
    background: "#E8F0FE",
    mark: (
      <>
        <circle cx="12" cy="8.5" r="3.5" fill="#1A73E8" />
        <path d="M5.5 19c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5" fill="#1A73E8" />
      </>
    ),
  },
  "google-cloud": {
    background: "#E8F0FE",
    mark: (
      <>
        <path
          d="M15.8 9.2A4.8 4.8 0 0 0 6.7 11a3.6 3.6 0 0 0 .5 7.2h9.2a3.8 3.8 0 0 0-.6-9Z"
          fill="#4285F4"
        />
        <path
          d="M12 6.4a4.8 4.8 0 0 1 3.8 2.8A3.8 3.8 0 0 1 19 12.8"
          fill="none"
          stroke="#EA4335"
          strokeLinecap="round"
          strokeWidth="2"
        />
        <path
          d="M7.2 18.2h9.2"
          fill="none"
          stroke="#34A853"
          strokeLinecap="round"
          strokeWidth="2"
        />
      </>
    ),
  },
  notion: {
    background: "#F4F4F5",
    mark: (
      <path
        d="M5.5 4.8 15.8 4c.9-.1 1.4.2 1.9.7l1.8 1.5c.3.2.5.6.5 1v11.6c0 .9-.4 1.4-1.4 1.5l-11.2.7c-.8 0-1.3-.2-1.7-.7L4.2 18.4c-.3-.4-.4-.7-.4-1.2V6.3c0-.8.6-1.4 1.7-1.5Zm3.3 4.3v8.4h1.9v-5.3l4.1 5.3h1.8V9.1h-1.8v5.1l-4-5.1H8.8Z"
        fill="#18181B"
      />
    ),
  },
  figma: {
    background: "#F3E8FF",
    mark: (
      <>
        <path d="M8.5 3.5h3.5v5.5H8.5a2.75 2.75 0 0 1 0-5.5Z" fill="#F24E1E" />
        <path d="M12 3.5h3.5a2.75 2.75 0 0 1 0 5.5H12V3.5Z" fill="#FF7262" />
        <circle cx="14.75" cy="11.75" r="2.75" fill="#1ABCFE" />
        <path d="M8.5 9h3.5v5.5H8.5a2.75 2.75 0 0 1 0-5.5Z" fill="#A259FF" />
        <path d="M8.5 14.5H12v2.75a2.75 2.75 0 1 1-3.5-2.75Z" fill="#0ACF83" />
      </>
    ),
  },
  sentry: {
    background: "#F3E8FF",
    mark: (
      <path
        d="M13.2 4.3c-.5-.9-1.9-.9-2.4 0L3.3 17.4c-.5.9.1 2 1.2 2h3.4c.1-2.5-.9-4.8-2.6-6.5l1.3-2.2c2.5 2.2 4 5.3 4 8.7h2.4c0-4.4-2-8.5-5.3-11.2l1.6-2.8 5.9 10.2h-2.5c0 .7-.1 1.4-.2 2h7c1.1 0 1.7-1.1 1.2-2L13.2 4.3Z"
        fill="#362D59"
      />
    ),
  },
  posthog: {
    background: "#FEF3C7",
    mark: (
      <>
        <rect x="4.5" y="13" width="3.5" height="6.5" rx="1" fill="#F54E00" />
        <rect x="10.25" y="9" width="3.5" height="10.5" rx="1" fill="#F9BD2B" />
        <rect x="16" y="5" width="3.5" height="14.5" rx="1" fill="#1D4AFF" />
      </>
    ),
  },
  resend: {
    background: "#111111",
    mark: (
      <path
        d="M6.5 6h6.4c2.6 0 4.3 1.4 4.3 3.7 0 1.8-1 3-2.6 3.5l3.1 4.8h-3.1l-2.7-4.4H9.3V18H6.5V6Zm2.8 2.3v3.2h3.3c1.2 0 1.8-.6 1.8-1.6s-.6-1.6-1.8-1.6H9.3Z"
        fill="#FFFFFF"
      />
    ),
  },
  docusign: {
    background: "#EEF2FF",
    mark: (
      <>
        <rect x="4" y="4.5" width="16" height="15" rx="2.5" fill="#4C00FF" />
        <path
          d="M8 12.2 10.8 15l5.4-5.6"
          fill="none"
          stroke="#fff"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
        />
      </>
    ),
  },
  openalex: {
    background: "#FEF2F2",
    mark: (
      <>
        <circle cx="12" cy="12" r="7.5" fill="none" stroke="#DC2626" strokeWidth="1.8" />
        <path
          d="M8.5 14.5 12 7.5l3.5 7M9.6 12.5h4.8"
          fill="none"
          stroke="#DC2626"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
        />
      </>
    ),
  },
  "icloud-contacts": {
    background: "#E8F0FE",
    mark: (
      <>
        <rect x="5" y="4" width="14" height="16" rx="2.5" fill="#007AFF" />
        <circle cx="12" cy="10" r="2.5" fill="#fff" />
        <path d="M8.2 16.5c.7-1.9 2.1-2.8 3.8-2.8s3.1.9 3.8 2.8" fill="#fff" />
      </>
    ),
  },
  "icloud-mail": {
    background: "#E0F2FE",
    mark: (
      <>
        <rect x="3.5" y="5.5" width="17" height="13" rx="2.2" fill="#0284C7" />
        <path
          d="M5.5 8 12 12.6 18.5 8"
          fill="none"
          stroke="#fff"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.7"
        />
      </>
    ),
  },
  typefully: {
    background: "#EEF2FF",
    mark: (
      <path
        d="M18.8 5.2c-4.5.3-8.6 2.8-11 6.7L6 18l6.1-1.8c3.9-2.4 6.4-6.5 6.7-11Zm-9.9 9.7 5.7-5.7"
        fill="none"
        stroke="#4F46E5"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.9"
      />
    ),
  },
  luma: {
    background: "#FFF1F2",
    mark: (
      <path
        d="M12 3.5c.8 4.4 4.1 7.7 8.5 8.5-4.4.8-7.7 4.1-8.5 8.5-.8-4.4-4.1-7.7-8.5-8.5 4.4-.8 7.7-4.1 8.5-8.5Z"
        fill="#E11D48"
      />
    ),
  },
  "apple-developer": {
    background: "#E0F2FE",
    mark: (
      <path
        d="M12 4.5 5 18.5h2.6l1.5-3.2h5.8l1.5 3.2H19L12 4.5Zm0 5.1 1.9 4h-3.8l1.9-4Z"
        fill="#0071E3"
      />
    ),
  },
  ticketmaster: {
    background: "#E8F0FE",
    mark: (
      <path
        d="M5.5 6.5h13v2.8h-4.9v8.2h-3.2V9.3H5.5V6.5Z"
        fill="#026CDF"
      />
    ),
  },
  "apple-music": {
    background: "#FFE4E6",
    mark: (
      <path
        d="M17.5 4.5v10.7a2.6 2.6 0 1 1-1.6-2.4V8.2l-6.4 1.5v6.8a2.6 2.6 0 1 1-1.6-2.4V6.6l9.6-2.1Z"
        fill="#FA243C"
      />
    ),
  },
};

const BUILTIN_TILES: Partial<Record<PluginMarkId, BuiltinSpec>> = {
  browser: { background: "#E8F0FE", icon: GlobeIcon, color: "#1A73E8" },
  search: { background: "#F3E8FF", icon: SearchIcon, color: "#7C3AED" },
  coder: { background: "#ECFDF5", icon: Code2Icon, color: "#059669" },
  projects: {
    background: "#FFF7ED",
    icon: FolderKanbanIcon,
    color: "#EA580C",
  },
  researcher: { background: "#EEF2FF", icon: SearchIcon, color: "#4F46E5" },
  "list-builder": {
    background: "#F0FDF4",
    icon: SearchIcon,
    color: "#15803D",
  },
  updates: {
    background: "#FFF7ED",
    icon: NewspaperIcon,
    color: "#EA580C",
  },
  analyst: { background: "#ECFEFF", icon: BarChart3Icon, color: "#0891B2" },
  designer: { background: "#FDF2F8", icon: PaletteIcon, color: "#DB2777" },
  "schema-designer": {
    background: "#EEF2FF",
    icon: ShapesIcon,
    color: "#4338CA",
  },
  plan: { background: "#F0FDF4", icon: ListTodoIcon, color: "#16A34A" },
  tax: { background: "#FEF3C7", icon: WalletIcon, color: "#D97706" },
};

/** Brand or built-in mark for a plugin row. */
export function PluginLogo({
  id,
  className,
}: {
  readonly id: PluginMarkId;
  readonly className?: string;
}) {
  const brand = BRAND_LOGOS[id];
  const builtin = BUILTIN_TILES[id];

  if (builtin) {
    const Lucide = builtin.icon;
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex size-10 shrink-0 items-center justify-center rounded-[11px]",
          className,
        )}
        style={{ backgroundColor: builtin.background }}
      >
        <Lucide className="size-5" style={{ color: builtin.color }} />
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-[11px] bg-muted",
        className,
      )}
      style={brand ? { backgroundColor: brand.background } : undefined}
    >
      <svg className="size-[22px]" viewBox="0 0 24 24">
        {brand?.mark}
      </svg>
    </span>
  );
}
