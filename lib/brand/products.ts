export const PRODUCTS = {
  "tonic-agentic": "Tonic Agentic",
  "tonic-cowork": "Tonic Cowork",
  pearl: "Pearl",
} as const;

export type ProductId = keyof typeof PRODUCTS;
