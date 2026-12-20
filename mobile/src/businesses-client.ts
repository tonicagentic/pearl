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
  };
  readonly members: ReadonlyArray<{
    id: string;
    name: string;
    taxClass: string;
    formationState: string | null;
  }>;
  readonly obligations: ReadonlyArray<{
    id: string;
    title: string;
    jurisdiction: string;
    dueDate: string;
    status: string;
  }>;
  readonly setupItems: ReadonlyArray<{
    id: string;
    title: string;
    status: string;
    entityId: string;
    category: string;
  }>;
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
