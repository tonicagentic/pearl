type HrefParams = Readonly<Record<string, string | number | readonly string[]>>;

export type CanonicalAppHref =
  | string
  | {
      readonly pathname: string;
      readonly params?: HrefParams;
    };

export type TabGroup = "(home)" | "(projects)" | "(feed)" | "(workspace)";

const TAB_ROOT = "/(drawer)/(tabs)";

function hasPathPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** Return the tab route group that owns a canonical public pathname. */
export function tabGroupForPathname(pathname: string): TabGroup | null {
  if (pathname === "/" || hasPathPrefix(pathname, "/chat")) return "(home)";
  if (hasPathPrefix(pathname, "/projects")) return "(projects)";
  if (hasPathPrefix(pathname, "/feed")) return "(feed)";
  if (
    [
      "/workspace",
      "/goals",
      "/tasks",
      "/wiki",
      "/library",
      "/businesses",
      "/routines",
      "/responsibilities",
      "/finances",
      "/automations",
      "/agents",
      "/agent-directory",
      "/notes",
      "/history",
    ].some((prefix) => hasPathPrefix(pathname, prefix))
  ) {
    return "(workspace)";
  }
  return null;
}

function qualifyPath(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path;
  const suffixIndex = path.search(/[?#]/);
  const pathname = suffixIndex < 0 ? path : path.slice(0, suffixIndex);
  const suffix = suffixIndex < 0 ? "" : path.slice(suffixIndex);
  const group = tabGroupForPathname(pathname);
  if (!group) return path;
  return `${TAB_ROOT}/${group}${pathname === "/" ? "" : pathname}${suffix}`;
}

/**
 * Qualify a canonical app href with its owning tab route group.
 * Route groups remain invisible in the public URL and `usePathname()`.
 */
export function tabOwnedHref(href: string): string;
export function tabOwnedHref<T extends Exclude<CanonicalAppHref, string>>(
  href: T,
): T;
export function tabOwnedHref(href: CanonicalAppHref): CanonicalAppHref {
  if (typeof href === "string") return qualifyPath(href);
  const pathname = qualifyPath(href.pathname);
  return pathname === href.pathname ? href : { ...href, pathname };
}
