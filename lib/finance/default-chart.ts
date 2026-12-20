/**
 * Default lifestyle chart of accounts for new finance users.
 * Merchant rules and LLM classify resolve by category slug — without these
 * rows, Run classify finds inbox items but cannot apply any matches.
 */
import { prisma } from "@/lib/finance/prisma";

export type DefaultChartCategory = {
  slug: string;
  name: string;
  code?: string | null;
  sortOrder: number;
};

export type DefaultChartGroup = {
  slug: string;
  name: string;
  kind: "lifestyle" | "cash_only" | "inbox";
  code?: string | null;
  sortOrder: number;
  categories: DefaultChartCategory[];
};

export const DEFAULT_CHART: DefaultChartGroup[] = [
  {
    slug: "income",
    name: "Income",
    kind: "cash_only",
    code: "4000",
    sortOrder: -10,
    categories: [
      { slug: "consulting-income", name: "Consulting income", code: "4301", sortOrder: 0 },
      { slug: "gift-income", name: "Gift income", code: "4300", sortOrder: 1 },
      { slug: "other-income", name: "Other income", code: "4715", sortOrder: 2 },
    ],
  },
  {
    slug: "housing",
    name: "Housing",
    kind: "lifestyle",
    code: "5100",
    sortOrder: 0,
    categories: [
      { slug: "sf-rent", name: "Rent", code: "5101", sortOrder: 0 },
      { slug: "colorado-house-use", name: "Family house use", code: "5102", sortOrder: 1 },
      { slug: "renters-insurance", name: "Renter's insurance", code: "5103", sortOrder: 2 },
      { slug: "utilities", name: "Utilities", code: "5104", sortOrder: 3 },
      { slug: "internet", name: "Internet", code: "5105", sortOrder: 4 },
      { slug: "household-supplies", name: "Household supplies", code: "5106", sortOrder: 5 },
      { slug: "furniture", name: "Furniture and furnishings", code: "5107", sortOrder: 6 },
      { slug: "laundry", name: "Laundry", code: "5108", sortOrder: 7 },
      { slug: "sf-apartment-parking", name: "Apartment parking", code: null, sortOrder: 40 },
    ],
  },
  {
    slug: "food",
    name: "Food",
    kind: "lifestyle",
    code: "5200",
    sortOrder: 1,
    categories: [
      { slug: "groceries", name: "Groceries", code: "5201", sortOrder: 0 },
      { slug: "restaurants", name: "Restaurants and takeout", code: "5202", sortOrder: 1 },
      { slug: "coffee", name: "Coffee and small meals", code: "5203", sortOrder: 2 },
    ],
  },
  {
    slug: "healthcare",
    name: "Healthcare",
    kind: "lifestyle",
    code: "5300",
    sortOrder: 2,
    categories: [
      { slug: "health-insurance", name: "Health insurance", code: "5301", sortOrder: 0 },
      { slug: "dental-insurance", name: "Dental insurance", code: "5302", sortOrder: 1 },
      { slug: "vision-insurance", name: "Vision insurance", code: "5303", sortOrder: 2 },
      { slug: "medical-care", name: "Doctor and medical care", code: "5304", sortOrder: 3 },
      { slug: "therapy", name: "Therapy and mental health", code: "5305", sortOrder: 4 },
      { slug: "prescriptions", name: "Prescriptions", code: "5306", sortOrder: 5 },
      { slug: "dental-care", name: "Dental care", code: "5307", sortOrder: 6 },
      { slug: "vision-care", name: "Vision care", code: "5308", sortOrder: 7 },
      { slug: "fitness", name: "Fitness", code: "5309", sortOrder: 8 },
    ],
  },
  {
    slug: "insurance",
    name: "Insurance",
    kind: "lifestyle",
    code: "5400",
    sortOrder: 3,
    categories: [
      { slug: "disability-insurance", name: "Disability", code: "5401", sortOrder: 0 },
      { slug: "life-insurance", name: "Life", code: "5402", sortOrder: 1 },
      { slug: "umbrella-insurance", name: "Umbrella", code: "5403", sortOrder: 2 },
    ],
  },
  {
    slug: "transportation",
    name: "Transportation",
    kind: "lifestyle",
    code: "5500",
    sortOrder: 4,
    categories: [
      { slug: "public-transit", name: "Public transit", code: "5501", sortOrder: 0 },
      { slug: "rideshare", name: "Rideshare and taxis", code: "5502", sortOrder: 1 },
      { slug: "fuel", name: "Fuel", code: "5503", sortOrder: 2 },
      { slug: "parking", name: "Parking and tolls", code: "5504", sortOrder: 3 },
      { slug: "car-payment", name: "Car payment", code: "5505", sortOrder: 4 },
      { slug: "car-insurance", name: "Car insurance", code: "5506", sortOrder: 5 },
      { slug: "car-maintenance", name: "Car maintenance", code: "5507", sortOrder: 6 },
      { slug: "registration", name: "Registration", code: "5508", sortOrder: 7 },
    ],
  },
  {
    slug: "travel",
    name: "Travel",
    kind: "lifestyle",
    code: "5600",
    sortOrder: 5,
    categories: [
      { slug: "flights", name: "Flights", code: "5601", sortOrder: 0 },
      { slug: "lodging", name: "Lodging", code: "5602", sortOrder: 1 },
      { slug: "trip-food", name: "Trip food and local travel", code: "5603", sortOrder: 2 },
      { slug: "travel-activities", name: "Activities", code: "5604", sortOrder: 3 },
    ],
  },
  {
    slug: "communications",
    name: "Communications",
    kind: "lifestyle",
    code: "5700",
    sortOrder: 6,
    categories: [{ slug: "phone", name: "Phone", code: "5701", sortOrder: 0 }],
  },
  {
    slug: "subscriptions",
    name: "Subscriptions",
    kind: "lifestyle",
    code: "5800",
    sortOrder: 7,
    categories: [
      { slug: "streaming", name: "Streaming and media", code: "5801", sortOrder: 0 },
      { slug: "personal-software", name: "Personal software", code: "5802", sortOrder: 1 },
      { slug: "news-memberships", name: "News and memberships", code: "5803", sortOrder: 2 },
    ],
  },
  {
    slug: "personal",
    name: "Personal",
    kind: "lifestyle",
    code: "5900",
    sortOrder: 8,
    categories: [
      { slug: "clothing", name: "Clothing", code: "5901", sortOrder: 0 },
      { slug: "personal-care", name: "Personal care", code: "5902", sortOrder: 1 },
      { slug: "hair", name: "Hair", code: "5903", sortOrder: 2 },
    ],
  },
  {
    slug: "family-animals",
    name: "Family and animals",
    kind: "lifestyle",
    code: "6000",
    sortOrder: 9,
    categories: [
      { slug: "pets", name: "Pets", code: "6001", sortOrder: 0 },
      { slug: "childcare", name: "Childcare", code: "6002", sortOrder: 1 },
      { slug: "education", name: "Education", code: "6003", sortOrder: 2 },
      {
        slug: "family-support-given",
        name: "Family support you give",
        code: "6004",
        sortOrder: 3,
      },
    ],
  },
  {
    slug: "leisure",
    name: "Leisure",
    kind: "lifestyle",
    code: "6100",
    sortOrder: 10,
    categories: [
      { slug: "entertainment", name: "Entertainment", code: "6101", sortOrder: 0 },
      { slug: "hobbies", name: "Hobbies", code: "6102", sortOrder: 1 },
    ],
  },
  {
    slug: "giving",
    name: "Giving",
    kind: "lifestyle",
    code: "6200",
    sortOrder: 11,
    categories: [
      { slug: "gifts", name: "Gifts", code: "6201", sortOrder: 0 },
      { slug: "charity", name: "Charitable giving", code: "6202", sortOrder: 1 },
    ],
  },
  {
    slug: "admin",
    name: "Admin",
    kind: "lifestyle",
    code: "6300",
    sortOrder: 12,
    categories: [
      { slug: "bank-fees", name: "Bank and card fees", code: "6301", sortOrder: 0 },
      { slug: "tax-prep", name: "Personal tax preparation", code: "6302", sortOrder: 1 },
      {
        slug: "legal-professional",
        name: "Personal legal and professional",
        code: "6303",
        sortOrder: 2,
      },
      { slug: "miscellaneous", name: "Miscellaneous", code: "6304", sortOrder: 3 },
    ],
  },
  {
    slug: "business-expenses",
    name: "Business expenses",
    kind: "lifestyle",
    code: "6400",
    sortOrder: 13,
    categories: [
      {
        slug: "business-development-tools",
        name: "Development tools",
        code: "6401",
        sortOrder: 0,
      },
      {
        slug: "business-hosting-database",
        name: "Hosting and database",
        code: "6402",
        sortOrder: 1,
      },
      {
        slug: "business-design-collaboration",
        name: "Design and collaboration",
        code: "6403",
        sortOrder: 2,
      },
      {
        slug: "business-domains",
        name: "Domains",
        code: "6404",
        sortOrder: 3,
      },
    ],
  },
  {
    slug: "taxes",
    name: "Taxes",
    kind: "cash_only",
    code: "7100",
    sortOrder: 14,
    categories: [
      { slug: "federal-estimates", name: "Federal estimates", code: "7101", sortOrder: 0 },
      { slug: "california-estimates", name: "State estimates", code: "7102", sortOrder: 1 },
      {
        slug: "tax-balance-due",
        name: "Balance due on annual return",
        code: "7103",
        sortOrder: 2,
      },
    ],
  },
  {
    slug: "savings-investments",
    name: "Savings and investments",
    kind: "cash_only",
    code: "7200",
    sortOrder: 15,
    categories: [
      { slug: "emergency-fund", name: "Emergency fund", code: "7201", sortOrder: 0 },
      { slug: "retirement", name: "Retirement contributions", code: "7202", sortOrder: 1 },
      { slug: "taxable-brokerage", name: "Taxable brokerage", code: "7203", sortOrder: 2 },
      { slug: "sinking-funds", name: "Other sinking funds", code: "7204", sortOrder: 3 },
    ],
  },
  {
    slug: "debt",
    name: "Debt",
    kind: "cash_only",
    code: "7300",
    sortOrder: 16,
    categories: [
      {
        slug: "credit-card-payments",
        name: "Credit card payments",
        code: "7301",
        sortOrder: 0,
      },
      { slug: "student-loans", name: "Student loans", code: "7302", sortOrder: 1 },
      { slug: "other-debt", name: "Other debt", code: "7303", sortOrder: 2 },
      { slug: "transfers", name: "Transfers", code: "7390", sortOrder: 99 },
    ],
  },
  {
    slug: "inbox",
    name: "Inbox",
    kind: "inbox",
    code: "9000",
    sortOrder: 17,
    categories: [
      { slug: "uncategorized", name: "Uncategorized", code: "9001", sortOrder: 0 },
    ],
  },
];

export type EnsureDefaultChartResult = {
  createdGroups: number;
  createdCategories: number;
};

const EXPECTED_CATEGORY_COUNT = DEFAULT_CHART.reduce(
  (n, g) => n + g.categories.length,
  0,
);

/**
 * Idempotently create any missing default groups/categories for the current
 * user (RLS via withUserDb). Uses skipDuplicates so concurrent Run classify /
 * CoA loads cannot blow up on unique (user_id, slug).
 */
export async function ensureDefaultChartOfAccounts(): Promise<EnsureDefaultChartResult> {
  const [existingGroups, existingCategories] = await Promise.all([
    prisma.categoryGroup.findMany({ select: { id: true, slug: true } }),
    prisma.category.findMany({ select: { id: true, slug: true } }),
  ]);
  const groupBySlug = new Map(existingGroups.map((g) => [g.slug, g.id]));
  const catSlugs = new Set(existingCategories.map((c) => c.slug));

  // Fast path: full default chart already present.
  if (
    groupBySlug.size >= DEFAULT_CHART.length &&
    catSlugs.size >= EXPECTED_CATEGORY_COUNT &&
    catSlugs.has("uncategorized") &&
    catSlugs.has("rideshare")
  ) {
    return { createdGroups: 0, createdCategories: 0 };
  }

  let createdGroups = 0;
  const missingGroups = DEFAULT_CHART.filter((g) => !groupBySlug.has(g.slug));
  if (missingGroups.length > 0) {
    const inserted = await prisma.categoryGroup.createMany({
      data: missingGroups.map((g) => ({
        name: g.name,
        slug: g.slug,
        kind: g.kind,
        code: g.code ?? null,
        sortOrder: g.sortOrder,
      })),
      skipDuplicates: true,
    });
    createdGroups = inserted.count;
    const refreshed = await prisma.categoryGroup.findMany({
      select: { id: true, slug: true },
    });
    groupBySlug.clear();
    for (const g of refreshed) groupBySlug.set(g.slug, g.id);
  }

  const missingCategories: {
    name: string;
    slug: string;
    groupId: string;
    code: string | null;
    sortOrder: number;
  }[] = [];
  for (const group of DEFAULT_CHART) {
    const groupId = groupBySlug.get(group.slug);
    if (!groupId) continue;
    for (const cat of group.categories) {
      if (catSlugs.has(cat.slug)) continue;
      missingCategories.push({
        name: cat.name,
        slug: cat.slug,
        groupId,
        code: cat.code ?? null,
        sortOrder: cat.sortOrder,
      });
    }
  }

  let createdCategories = 0;
  if (missingCategories.length > 0) {
    const inserted = await prisma.category.createMany({
      data: missingCategories,
      skipDuplicates: true,
    });
    createdCategories = inserted.count;
  }

  return { createdGroups, createdCategories };
}
