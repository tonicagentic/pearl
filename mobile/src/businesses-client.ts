import { AGENT_URL, getAuthCookie } from "./eve-transport";
import { HttpError } from "./http";
import { sessionInvalid } from "./session-store";

export type BusinessHubListItem = {
  readonly id: string;
  readonly name: string;
  readonly taxClass: string;
  readonly formationState: string | null;
  readonly checklistPercent: number;
  readonly memberCount: number;
  readonly nextObligationDue: string | null;
};

export type BusinessHubWorkspace = {
  readonly primary: {
    id: string;
    name: string;
    taxClass: string;
    formationState: string | null;
    legalName: string | null;
    dba: string | null;
    instructions: string | null;
  };
  readonly members: ReadonlyArray<{
    id: string;
    name: string;
    taxClass: string;
    formationState: string | null;
  }>;
  readonly obligations: ReadonlyArray<{
    id: string;
    entityId: string;
    title: string;
    kind: string;
    jurisdiction: string;
    dueDate: string;
    status: string;
    proofDocumentId: string | null;
  }>;
  readonly setupItems: ReadonlyArray<{
    id: string;
    title: string;
    status: string;
    entityId: string;
    category: string;
    notes: string | null;
  }>;
  readonly payees: ReadonlyArray<{
    id: string;
    entityId: string | null;
    contactId: string | null;
    kind: string;
    displayName: string;
    legalName: string | null;
    email: string | null;
    tinType: string | null;
    tinLast4: string | null;
    hasTin: boolean;
    w9Status: string;
    w9DocumentId: string | null;
    onboardingStatus: string;
    is1099Eligible: boolean;
    notes: string | null;
    ytdPaid: number;
    paymentCountYtd: number;
    readinessStatus: "ready" | "missing_w9" | "missing_tin" | "under_threshold" | "not_eligible";
  }>;
  readonly contacts: ReadonlyArray<{
    id: string;
    name: string;
    kind: string;
  }>;
  readonly contractorReadiness: {
    taxYear: number;
    threshold: number;
    counts: Record<"ready" | "missing_w9" | "missing_tin" | "under_threshold" | "not_eligible", number>;
  };
};

export type CreateBusinessInput = {
  readonly name: string;
  readonly taxClass: "individual" | "disregarded" | "partnership" | "s_corp" | "c_corp";
};

export type CreateBusinessResult = {
  readonly createdId: string;
  readonly hubs: readonly BusinessHubListItem[];
};

function authHeaders(): Record<string, string> {
  const credential = getAuthCookie();
  return {
    "content-type": "application/json",
    ...(credential ? { authorization: `Bearer ${credential}` } : {}),
  };
}

async function readError(response: Response): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  return body.error ?? `Request failed (${response.status}).`;
}

function handleAuth(response: Response): void {
  if (response.status === 401) sessionInvalid();
}

export async function fetchBusinesses(): Promise<readonly BusinessHubListItem[]> {
  const response = await fetch(`${AGENT_URL}/api/businesses`, {
    headers: authHeaders(),
  });
  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
  const data = (await response.json()) as { hubs: BusinessHubListItem[] };
  return data.hubs ?? [];
}

export async function fetchBusinessHub(id: string): Promise<BusinessHubWorkspace> {
  const response = await fetch(`${AGENT_URL}/api/businesses/${encodeURIComponent(id)}`, {
    headers: authHeaders(),
  });
  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
  return (await response.json()) as BusinessHubWorkspace;
}

export async function createBusinessRequest(
  input: CreateBusinessInput,
): Promise<CreateBusinessResult> {
  const response = await fetch(`${AGENT_URL}/api/businesses`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
  return (await response.json()) as CreateBusinessResult;
}

export async function patchBusinessHub(
  id: string,
  body: Record<string, unknown>,
): Promise<BusinessHubWorkspace> {
  const response = await fetch(`${AGENT_URL}/api/businesses/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
  return (await response.json()) as BusinessHubWorkspace;
}

export async function deleteBusinessHubResource(
  id: string,
  resource: "obligation" | "foreign_registration" | "domain" | "mailbox" | "contact_form" | "compliance_account" | "document" | "payee",
  resourceId: string,
): Promise<BusinessHubWorkspace> {
  const response = await fetch(`${AGENT_URL}/api/businesses/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
    body: JSON.stringify({ resource, resourceId }),
  });
  if (!response.ok) {
    handleAuth(response);
    throw new HttpError(await readError(response), response.status, null);
  }
  return (await response.json()) as BusinessHubWorkspace;
}
