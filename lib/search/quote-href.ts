/** Web still displays quotes in Library; mobile opens the saved profile item. */
export function mobileQuoteHref(id: string): string {
  return `/settings/quotes?item=${encodeURIComponent(id)}`;
}
