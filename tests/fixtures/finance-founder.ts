/** Synthetic statement values, in cents. No provider credentials or live data. */
export const founder = {
  accounts: [
    { id: "studio", entity: "llc", type: "bank", opening: 100_000, ending: 645_000 },
    { id: "personal", entity: "me", type: "bank", opening: 20_000, ending: 35_000 },
    { id: "card", entity: "me", type: "credit", opening: 10_000, ending: 6_100 },
  ],
  january: [
    ["studio", "2026-01-02", 600_000, "Client A", "income"],
    ["studio", "2026-01-10", -20_000, "Owner draw", "transfer"],
    ["personal", "2026-01-10", 20_000, "Owner draw", "transfer"],
    ["studio", "2026-01-15", -35_000, "IRS", "tax_payment"],
    ["personal", "2026-01-18", -5_000, "Card payment", "transfer"],
    ["card", "2026-01-18", 5_000, "Card payment", "transfer"],
    ["card", "2026-01-20", -800, "Cafe", "expense"],
    ["card", "2026-01-20", -800, "Cafe", "expense"],
    ["card", "2026-01-21", 500, "Cafe", "refund"],
    ["card", "2026-01-31", -2_000, "Hold", "pending"],
  ],
  payment: { taxYear: 2025, date: "2026-01-15", jurisdiction: "federal", cents: 35_000 },
  // Deliberately larger than a single review page; net movement is zero.
  offsetting: Array.from({ length: 152 }, (_, i) => ({
    id: `review-${i}`, date: "2026-01-31", cents: i % 2 ? -100 : 100,
  })),
} as const;
