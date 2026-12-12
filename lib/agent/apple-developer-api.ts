import { importPKCS8, SignJWT } from "jose";

const BASE = "https://api.appstoreconnect.apple.com/v1";

export type AppStoreConnectCredentials = {
  readonly issuerId: string;
  readonly keyId: string;
  readonly privateKeyPem: string;
};

async function createAscJwt(creds: AppStoreConnectCredentials): Promise<string> {
  const key = await importPKCS8(creds.privateKeyPem.trim(), "ES256");
  return new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: creds.keyId.trim(), typ: "JWT" })
    .setIssuer(creds.issuerId.trim())
    .setAudience("appstoreconnect-v1")
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(key);
}

async function ascRequest<T>(
  creds: AppStoreConnectCredentials,
  path: string,
): Promise<T> {
  const token = await createAscJwt(creds);
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `App Store Connect error (${res.status}): ${text.slice(0, 240) || res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

export async function listAppStoreApps(
  creds: AppStoreConnectCredentials,
  limit = 20,
): Promise<
  readonly {
    readonly id: string;
    readonly name: string;
    readonly bundleId: string;
    readonly sku?: string;
    readonly primaryLocale?: string;
  }[]
> {
  const data = await ascRequest<{
    data?: Array<{
      id: string;
      attributes?: {
        name?: string;
        bundleId?: string;
        sku?: string;
        primaryLocale?: string;
      };
    }>;
  }>(creds, `/apps?limit=${Math.min(Math.max(limit, 1), 50)}`);

  return (data.data ?? []).map((row) => ({
    id: row.id,
    name: row.attributes?.name ?? "Unnamed app",
    bundleId: row.attributes?.bundleId ?? "",
    sku: row.attributes?.sku,
    primaryLocale: row.attributes?.primaryLocale,
  }));
}

export async function listTestFlightBuilds(
  creds: AppStoreConnectCredentials,
  options?: { readonly appId?: string; readonly limit?: number },
): Promise<
  readonly {
    readonly id: string;
    readonly version: string;
    readonly uploadedDate?: string;
    readonly processingState?: string;
    readonly expired?: boolean;
  }[]
> {
  const params = new URLSearchParams({
    limit: String(Math.min(Math.max(options?.limit ?? 15, 1), 50)),
    sort: "-uploadedDate",
  });
  if (options?.appId) {
    params.set("filter[app]", options.appId);
  }
  const data = await ascRequest<{
    data?: Array<{
      id: string;
      attributes?: {
        version?: string;
        uploadedDate?: string;
        processingState?: string;
        expired?: boolean;
      };
    }>;
  }>(creds, `/builds?${params.toString()}`);

  return (data.data ?? []).map((row) => ({
    id: row.id,
    version: row.attributes?.version ?? "",
    uploadedDate: row.attributes?.uploadedDate,
    processingState: row.attributes?.processingState,
    expired: row.attributes?.expired,
  }));
}
