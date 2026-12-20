/**
 * Map lifestyle category slugs → Lucide icon keys for merchant fallback marks.
 * UI layers resolve keys to lucide-react / lucide-react-native components.
 */

export type CategoryIconKey =
  | "car"
  | "coffee"
  | "utensils"
  | "plane"
  | "dumbbell"
  | "puzzle"
  | "shopping-cart"
  | "home"
  | "heart-pulse"
  | "shield"
  | "phone"
  | "tv"
  | "monitor"
  | "shirt"
  | "gift"
  | "landmark"
  | "piggy-bank"
  | "wallet"
  | "store";

const BY_SLUG: Record<string, CategoryIconKey> = {
  rideshare: "car",
  parking: "car",
  fuel: "car",
  "public-transit": "car",
  "car-payment": "car",
  "car-insurance": "car",
  "car-maintenance": "car",
  registration: "car",
  coffee: "coffee",
  restaurants: "utensils",
  "trip-food": "utensils",
  flights: "plane",
  lodging: "plane",
  "travel-activities": "plane",
  fitness: "dumbbell",
  hobbies: "puzzle",
  entertainment: "puzzle",
  groceries: "shopping-cart",
  "household-supplies": "shopping-cart",
  "sf-rent": "home",
  utilities: "home",
  internet: "home",
  furniture: "home",
  laundry: "home",
  "renters-insurance": "home",
  "health-insurance": "heart-pulse",
  "medical-care": "heart-pulse",
  prescriptions: "heart-pulse",
  therapy: "heart-pulse",
  "dental-care": "heart-pulse",
  "vision-care": "heart-pulse",
  "disability-insurance": "shield",
  "life-insurance": "shield",
  "umbrella-insurance": "shield",
  phone: "phone",
  streaming: "tv",
  "personal-software": "monitor",
  "business-development-tools": "monitor",
  "business-hosting-database": "store",
  "business-design-collaboration": "puzzle",
  "business-domains": "store",
  "news-memberships": "monitor",
  clothing: "shirt",
  "personal-care": "shirt",
  hair: "shirt",
  gifts: "gift",
  charity: "gift",
  "federal-estimates": "landmark",
  "california-estimates": "landmark",
  "tax-balance-due": "landmark",
  "tax-prep": "landmark",
  "emergency-fund": "piggy-bank",
  retirement: "piggy-bank",
  "taxable-brokerage": "piggy-bank",
  "sinking-funds": "piggy-bank",
  "credit-card-payments": "wallet",
  transfers: "wallet",
  "student-loans": "wallet",
  "other-debt": "wallet",
  "bank-fees": "wallet",
};

export function categoryIconKey(
  slug: string | null | undefined,
): CategoryIconKey {
  if (!slug) return "store";
  return BY_SLUG[slug] ?? "store";
}
