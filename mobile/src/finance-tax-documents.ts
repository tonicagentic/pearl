import { fetch } from "expo/fetch";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { randomUUID } from "expo-crypto";
import type { Fields, Line, WithholdingChange } from "@/lib/finance/tax/document-review";
import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { sessionInvalid } from "./session-store";
import { financeReady, saveFinance } from "./offline/finance";

export type { Fields, Line };
export type FilingDocument = {
  id: string;
  year: number;
  revision: number;
  status: string;
  entityId: string | null;
  payerName: string | null;
  formKind: string;
  fileName: string;
  detectedYear: number | null;
  error: string | null;
  manual: boolean;
  canReopen: boolean;
  withholding: WithholdingChange[];
  lines: Line[];
};
export type FilingReview = {
  year: number;
  entities: { id: string; name: string; taxClass: string }[];
  documents: FilingDocument[];
  checklist: string[];
};
type Intake = { id: string; duplicate: boolean };

async function request(path: string, method: string, data?: object) {
  const token = getAuthCookie();
  if (!token) throw new Error("Sign in to review tax documents.");
  const form = data instanceof FormData;
  const response = await fetch(`${AGENT_URL}/api/v1/tax/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(!form && data ? { "Content-Type": "application/json" } : {}),
    },
    body: form ? data : data ? JSON.stringify(data) : undefined,
  });
  if (response.status === 401) {
    sessionInvalid();
    throw new Error("Sign in to review tax documents.");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error ?? "Tax request failed. Refresh and try again.");
  }
  return response;
}

export async function fetchFilingReview(year: number): Promise<FilingReview> {
  const response = await request(`documents?year=${year}`, "GET");
  const result = await response.json();
  if (result?.year !== year) throw new Error("Check the filing year and refresh.");
  return result;
}

export async function createManualDocument(year: number, entityId: string, payerName: string, formKind: string, requestId: string): Promise<Intake> {
  if (financeReady()) {
    const { id } = saveFinance("form.create", { year, entityId, payerName, formKind, requestId });
    return { id, duplicate: false };
  }
  return (await request("documents", "POST", { year, entityId, payerName, formKind, requestId })).json();
}

export async function uploadDocument(year: number, entityId: string): Promise<Intake | null> {
  const picked = await getDocumentAsync({ type: ["application/pdf", "text/csv", "text/plain"], copyToCacheDirectory: true });
  if (picked.canceled) return null;
  const asset = picked.assets[0];
  const file = new File(asset.uri);
  try {
    if (!/\.(csv|pdf)$/i.test(asset.name) || !file.size || file.size > 4_000_000) {
      throw new Error("Select a PDF or CSV up to 4 MB.");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const form = new FormData();
    form.append("year", String(year));
    form.append("entityId", entityId);
    form.append("extract", "true");
    form.append("file", {
      name: asset.name,
      type: /\.pdf$/i.test(asset.name) ? "application/pdf" : "text/csv",
      bytes: async () => bytes,
    } as unknown as Blob);
    return (await request("documents", "POST", form)).json();
  } finally {
    if (file.uri.startsWith(`${Paths.cache.uri.replace(/\/$/, "")}/`) && file.exists) await file.delete();
  }
}

export async function updateDocument(doc: FilingDocument, method: "POST" | "PATCH" | "DELETE",
  route: "" | "/lines" | "/commit" | "/reextract", fields: object = {}): Promise<{ confirmSeparateIncome?: boolean }> {
  if (financeReady() && (route === "" || route === "/lines")) {
    const action = route === "" ? method === "DELETE" ? "reject" : "assign" : method === "POST" ? "add" : "edit";
    const { entityId, lineId, status, ...box } = fields as Partial<Fields> & {
      entityId?: string; lineId?: string; status?: string;
    };
    saveFinance("form.edit", {
      year: doc.year, action, entityId, status, lineId: action === "add" ? `temp:${randomUUID()}` : lineId,
      fields: status === "accepted" ? box : undefined,
    }, doc.id, undefined, String(doc.revision));
    return {};
  }
  const response = await request(`documents/${encodeURIComponent(doc.id)}${route}`, method, {
    ...fields, year: doc.year, revision: doc.revision,
  });
  return response.json();
}

export async function shareWorkpapers(year: number) {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing is unavailable on this device.");
  const response = await request("export", "POST", { year, format: "workpapers" });
  if (!response.headers.get("content-type")?.includes("text/markdown")) throw new Error("Could not generate workpapers.");
  const file = new File(Paths.cache, `tax-workpapers-${year}-${randomUUID()}.md`);
  try {
    await file.write(await response.text());
    await Sharing.shareAsync(file.uri, { dialogTitle: `Share ${year} workpapers` });
  } finally {
    if (file.exists) await file.delete();
  }
}
