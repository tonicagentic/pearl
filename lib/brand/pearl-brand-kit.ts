export type PearlBrandDownload = {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly href: string;
  readonly format: "SVG" | "PNG";
  readonly filename: string;
};

export const PEARL_BRAND_DOWNLOADS: readonly PearlBrandDownload[] = [
  {
    id: "symbol",
    title: "Symbol",
    description:
      "The Pearl mark on its own—for avatars, favicons, and small UI chrome.",
    href: "/brand/download/symbol.svg",
    format: "SVG",
    filename: "pearl-symbol.svg",
  },
  {
    id: "wordmark",
    title: "Wordmark",
    description: "The PEARL logotype with the lifted L, without the symbol.",
    href: "/brand/download/wordmark.svg",
    format: "SVG",
    filename: "pearl-wordmark.svg",
  },
  {
    id: "lockup",
    title: "Lockup",
    description: "Symbol and wordmark together for headers, decks, and press.",
    href: "/brand/download/lockup.svg",
    format: "SVG",
    filename: "pearl-lockup.svg",
  },
  {
    id: "mark-web",
    title: "Symbol (web SVG)",
    description: "currentColor symbol for light and dark site themes.",
    href: "/pearl-mark.svg",
    format: "SVG",
    filename: "pearl-mark.svg",
  },
  {
    id: "app-icon",
    title: "App icon",
    description: "Square PNG for iOS, OAuth consoles, and store listings.",
    href: "/apple-icon.png",
    format: "PNG",
    filename: "pearl-app-icon.png",
  },
  {
    id: "favicon-light",
    title: "Favicon (light UI)",
    description: "Dark mark for browser tabs on light backgrounds.",
    href: "/favicon-light.png",
    format: "PNG",
    filename: "pearl-favicon-light.png",
  },
  {
    id: "favicon-dark",
    title: "Favicon (dark UI)",
    description: "Light mark for browser tabs on dark backgrounds.",
    href: "/favicon-dark.png",
    format: "PNG",
    filename: "pearl-favicon-dark.png",
  },
  {
    id: "oauth",
    title: "OAuth branding",
    description: "Logo sized for Google and other OAuth consent screens.",
    href: "/oauth-branding-logo.png",
    format: "PNG",
    filename: "pearl-oauth-branding.png",
  },
] as const;