import { authedJson } from "./http";

const endpoint = "/api/v1/finances/automation";

type Entry = {
  id: string;
  date: string;
  amount: number;
  currency: string;
  memo: string | null;
};

export type AutomationReview = {
  id: string;
  kind: "classification" | "pair" | "duplicate" | "possible_transfer";
  reason: string;
  canPair: boolean;
  legs: (Entry & { account: string; description: string })[];
};

export type RulePreview = {
  count: number;
  checked: number;
  shadowed: number;
  examples: (Entry & { accountName: string })[];
};

export type ReviewAction = {
  id: string;
  action: "undo" | "keep" | "pair" | "correct";
  categoryId?: string;
};

export function fetchAutomationReview(offset: number) {
  return authedJson<{ items: AutomationReview[]; hasMore: boolean }>(`${endpoint}?offset=${offset}`);
}

export function previewRule(input: object) {
  return authedJson<RulePreview>(endpoint, { method: "POST", json: input });
}

export function resolveReview(input: ReviewAction) {
  return authedJson<{ ok: true }>(endpoint, { method: "PATCH", json: input });
}
