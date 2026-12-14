export type TaxSeason = "original" | "extension" | "planning";

const MIN_YEAR = 2018;

/** Tax days are calendar dates, not server-local instants. */
export function taxDay(asOf: Date, residentState?: string | null): string {
  const timeZone = residentState === "CA" ? "America/Los_Angeles"
    : residentState === "CO" ? "America/Denver" : "America/New_York";
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(asOf);
}

/** Common calendar-year dates in 1040-ES, 540-ES, IT-2105-I and DR 0104EP.
 * June 15, 2025 was Sunday. CA has no September amount. No disaster relief.
 */
export function installmentDates(year: number): string[] {
  if (year !== 2025 && year !== 2026) return [];
  return [`${year}-04-15`, `${year}-06-${year === 2025 ? "16" : "15"}`, `${year}-09-15`, `${year + 1}-01-15`];
}

/** Noon UTC also displays on the intended day for legacy US Date consumers. */
export function taxDate(day: string): Date {
  return new Date(`${day}T12:00:00.000Z`);
}

export function taxDateLabel(d: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
  }).format(d);
}

function md(asOf: Date) {
  const [y, m, d] = taxDay(asOf).split("-").map(Number);
  return { y, m, d };
}

function onOrBefore(asOf: Date, month: number, day: number) {
  const { m, d } = md(asOf);
  return m < month || (m === month && d <= day);
}

/**
 * Default tax year from filing seasons:
 * - Jan 1 – Oct 15 → prior calendar year (original + extension)
 * - Oct 16 – Dec 31 → current calendar year (planning)
 */
export function defaultTaxYear(asOf: Date = new Date()): number {
  const { y } = md(asOf);
  if (onOrBefore(asOf, 10, 15)) return y - 1;
  return y;
}

export function taxSeason(asOf: Date = new Date()): TaxSeason {
  if (onOrBefore(asOf, 4, 15)) return "original";
  if (onOrBefore(asOf, 10, 15)) return "extension";
  return "planning";
}

/** Calendar-year returns only. Extensions change filing, not payment. Sources:
 * IRS Pub. 509 (2026/27), https://www.irs.gov/filing/get-an-extension-to-file-your-tax-return
 * https://www.ftb.ca.gov/file/when-to-file/due-dates-personal.html
 * https://tax.colorado.gov/income-tax-due-dates-filing-extension
 * https://www.tax.ny.gov/forms/html-instructions/2025/it/it201i-2025.htm
 * https://www.tax.ny.gov/forms/publications/mef/pit/2026/pub93.htm
 */
export function originalFilingDeadline(taxYear: number): Date {
  if (!installmentDates(taxYear).length) throw new RangeError("Filing calendar not reviewed");
  return taxDate(`${taxYear + 1}-04-15`);
}

export function extensionFilingDeadline(taxYear: number): Date {
  if (!installmentDates(taxYear).length) throw new RangeError("Filing calendar not reviewed");
  return taxDate(`${taxYear + 1}-10-15`);
}

export function resolveTaxYear(
  raw: string | number | null | undefined,
  asOf: Date = new Date(),
): number {
  if (raw == null || raw === "") return defaultTaxYear(asOf);
  const parsed = Number(raw);
  if (!/^\d{4}$/.test(String(raw)) || parsed < MIN_YEAR || parsed > md(asOf).y + 1)
    throw new RangeError("Invalid tax year");
  return parsed;
}

export function listSelectableTaxYears(opts: {
  fromData: number[];
  asOf?: Date;
}): number[] {
  const asOf = opts.asOf ?? new Date();
  const def = defaultTaxYear(asOf);
  const { y } = md(asOf);
  const set = new Set<number>([
    def,
    def - 1,
    def + 1,
    y, y - 1,
    ...opts.fromData.filter(Number.isInteger),
  ]);
  const max = y + 1;
  return [...set]
    .filter((y) => y >= MIN_YEAR && y <= max)
    .sort((a, b) => b - a);
}

export function seasonLabel(season: TaxSeason): string {
  switch (season) {
    case "original":
      return "Original filing season (through Apr 15)";
    case "extension":
      return "Extension season (through Oct 15)";
    default:
      return "Planning season";
  }
}
