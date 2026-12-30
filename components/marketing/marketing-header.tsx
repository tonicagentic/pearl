"use client";

import { ChevronDownIcon, MenuIcon } from "lucide-react";
import { motion, useScroll, useTransform } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Logotype } from "@/components/brand/logotype";
import { PearlIcon } from "@/components/icons";
import { GITHUB_URL } from "@/components/marketing/constants";
import { MarketingContainer } from "@/components/marketing/section";
import { usePrefersReducedMotion } from "@/components/marketing/use-prefers-reduced-motion";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import styles from "./home.module.css";

const LEFT_NAV_LINKS = [
  { href: "/#capabilities", label: "Features" },
  { href: "/download", label: "Download" },
] as const;

type NavLink = {
  readonly href: string;
  readonly label: string;
  readonly external?: boolean;
};

const RESOURCE_LINKS: readonly NavLink[] = [
  { href: "/#faq", label: "FAQ" },
  { href: "/changelog", label: "Changelog" },
  { href: "/brand", label: "Brand" },
  { href: "/about", label: "About" },
  { href: GITHUB_URL, label: "GitHub", external: true },
];

const MOBILE_NAV_LINKS: readonly NavLink[] = [
  ...LEFT_NAV_LINKS,
  { href: "/pricing", label: "Pricing" },
  ...RESOURCE_LINKS,
];

function navLinkActive(pathname: string, href: string) {
  if (href.startsWith("/#")) return false;
  return pathname === href;
}

const navLinkClass = (active: boolean) =>
  cn(
    "text-sm font-medium transition-colors",
    active ? "text-foreground" : "text-foreground/80 hover:text-foreground",
  );

function MarketingNavLink({
  href,
  label,
  active,
  onNavigate,
  className,
  external,
}: {
  readonly href: string;
  readonly label: string;
  readonly active: boolean;
  readonly onNavigate?: () => void;
  readonly className?: string;
  readonly external?: boolean;
}) {
  const classNames = cn(navLinkClass(active), className);
  const pathname = usePathname();

  if (external) {
    return (
      <a
        className={classNames}
        href={href}
        onClick={onNavigate}
        rel="noreferrer"
        target="_blank"
      >
        {label}
      </a>
    );
  }

  return (
    <Link
      className={classNames}
      href={pathnameForNav(pathname, href)}
      onClick={onNavigate}
    >
      {label}
    </Link>
  );
}

function pathnameForNav(pathname: string, href: string) {
  return href.startsWith("/#") && pathname === "/" ? href.slice(1) : href;
}

function HeaderCenterLogo() {
  const reduceMotion = usePrefersReducedMotion();
  const { scrollY } = useScroll();
  const fadeStart = reduceMotion ? 48 : 12;
  const fadeEnd = reduceMotion ? 56 : 52;
  const textOpacity = useTransform(scrollY, [fadeStart, fadeEnd], [1, 0]);
  const iconOpacity = useTransform(scrollY, [fadeStart, fadeEnd], [0, 1]);

  return (
    <Link
      className="relative flex h-8 w-full items-center justify-center text-foreground sm:h-9"
      href="/"
    >
      <motion.span
        className="absolute inset-0 flex items-center justify-center"
        style={{ opacity: textOpacity }}
      >
        <Logotype
          aria-hidden
          className="h-[1.125rem] w-auto sm:h-5"
          product="pearl"
        />
      </motion.span>
      <motion.span
        className="absolute inset-0 flex items-center justify-center"
        style={{ opacity: iconOpacity }}
      >
        <PearlIcon aria-hidden className="size-7 sm:size-8" />
      </motion.span>
      <span className="sr-only">Pearl</span>
    </Link>
  );
}

function ResourcesMenu({ pathname }: { readonly pathname: string }) {
  const active = RESOURCE_LINKS.some(
    (link) => !link.external && navLinkActive(pathname, link.href),
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "inline-flex items-center gap-0.5 text-sm font-medium outline-hidden transition-colors",
          active
            ? "text-foreground"
            : "text-foreground/80 hover:text-foreground",
        )}
      >
        Resources
        <ChevronDownIcon aria-hidden className="size-3.5 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {RESOURCE_LINKS.map((link) =>
          link.external === true ? (
            <DropdownMenuItem asChild key={link.href}>
              <a href={link.href} rel="noreferrer" target="_blank">
                {link.label}
              </a>
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem asChild key={link.href}>
              <Link href={pathnameForNav(pathname, link.href)}>
                {link.label}
              </Link>
            </DropdownMenuItem>
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MarketingHeader({
  githubStars: _githubStars,
  home = false,
  onGetStarted,
  onSignIn,
}: {
  readonly githubStars: number | null;
  readonly home?: boolean;
  readonly onGetStarted: () => void;
  readonly onSignIn: () => void;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header
      className={
        home ? styles.header : "fixed inset-x-0 top-0 z-50 bg-background"
      }
    >
      <MarketingContainer
        className={
          home
            ? styles.nav
            : "grid grid-cols-3 items-center gap-3 py-3.5 sm:gap-4"
        }
      >
        {home && (
          <Link aria-label="Pearl home" className="justify-self-start" href="/">
            <PearlIcon className="size-7" />
          </Link>
        )}
        <div
          className={
            home
              ? "flex items-center justify-center max-[900px]:order-last"
              : "flex min-w-0 items-center gap-5"
          }
        >
          <Sheet onOpenChange={setMenuOpen} open={menuOpen}>
            <SheetTrigger asChild>
              <Button
                className={home ? "min-[900px]:hidden" : "md:hidden"}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <MenuIcon aria-hidden className="size-5" />
                <span className="sr-only">Open menu</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left">
              <SheetHeader>
                <SheetTitle>Menu</SheetTitle>
              </SheetHeader>
              <nav
                aria-label="Marketing mobile"
                className="flex flex-col gap-4 px-4"
              >
                {MOBILE_NAV_LINKS.map((link) => (
                  <MarketingNavLink
                    active={navLinkActive(pathname, link.href)}
                    className="text-base"
                    external={link.external}
                    href={link.href}
                    key={link.href}
                    label={link.label}
                    onNavigate={() => setMenuOpen(false)}
                  />
                ))}
                <Button
                  className="mt-2 w-full justify-start px-0 text-base font-medium"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignIn();
                  }}
                  type="button"
                  variant="link"
                >
                  Log in
                </Button>
              </nav>
            </SheetContent>
          </Sheet>

          <nav
            aria-label="Marketing primary"
            className={cn(
              "hidden items-center gap-5",
              home ? "min-[900px]:flex" : "md:flex",
            )}
          >
            {LEFT_NAV_LINKS.map((link) => (
              <MarketingNavLink
                active={navLinkActive(pathname, link.href)}
                href={link.href}
                key={link.href}
                label={link.label}
              />
            ))}
            <ResourcesMenu pathname={pathname} />
            {home && (
              <MarketingNavLink
                active={false}
                href="/pricing"
                label="Pricing"
              />
            )}
          </nav>
        </div>

        {!home && <HeaderCenterLogo />}

        <div className="flex items-center justify-end gap-4 sm:gap-5">
          {!home && (
            <MarketingNavLink
              active={navLinkActive(pathname, "/pricing")}
              className="hidden sm:inline"
              href="/pricing"
              label="Pricing"
            />
          )}
          <Button
            className={
              home
                ? styles.login
                : "hidden px-0 text-sm font-medium sm:inline-flex"
            }
            onClick={onSignIn}
            type="button"
            variant="link"
          >
            Log in
          </Button>
          <Button
            className={
              home
                ? styles.start
                : "rounded-full bg-muted px-4 text-foreground hover:bg-muted/80"
            }
            onClick={onGetStarted}
            size="sm"
            type="button"
            variant="secondary"
          >
            Get started
          </Button>
        </div>
      </MarketingContainer>
    </header>
  );
}
