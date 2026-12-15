import type {
  StatementAction,
  StatementCsv,
  StatementDetail,
  StatementLine,
  StatementSummary,
} from "@/lib/finance/statement-types";
import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";
import { onlineManager } from "@tanstack/react-query";

async function request<T>(accountId: string, body?: object, statementId?: string): Promise<T> {
  if (body && !onlineManager.isOnline()) throw new Error("Reconnect before reconciling a statement.");
  const credential = getAuthCookie();
  const url = `${AGENT_URL}/api/v1/accounts/${encodeURIComponent(accountId)}/statements`;
  const response = await fetch(statementId ? `${url}?statementId=${encodeURIComponent(statementId)}` : url, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(credential ? { authorization: `Bearer ${credential}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to view statements.");
  }
  const json = await response.json().catch(() => null);
  if (!response.ok || !json) throw new Error(json?.error ?? "Could not load this statement.");
  return json as T;
}

export function fetchStatements(accountId: string) {
  return request<{ statements: StatementSummary[]; currency: string; liability: boolean }>(accountId);
}

export function fetchStatement(accountId: string, id: string) {
  return request<StatementDetail>(accountId, undefined, id);
}

export function previewCsv(accountId: string, start: string, end: string, csv: StatementCsv) {
  return request<{ rows: StatementLine[] }>(accountId, { action: "preview", start, end, csv });
}

export function saveStatement(accountId: string, action: StatementAction) {
  return request<{ id: string }>(accountId, action);
}
