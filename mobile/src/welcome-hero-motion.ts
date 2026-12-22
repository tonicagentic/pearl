export function shouldAnimateWelcomeHero({
  motion,
  active,
  busy,
}: {
  readonly motion: boolean;
  readonly active: boolean;
  readonly busy: boolean;
}): boolean {
  return motion && active && !busy;
}
