import { normalizeShopDomain } from "@/lib/connections/credentials-store";

async function shopifyRequest<T>(
  shopDomain: string,
  accessToken: string,
  path: string,
): Promise<T> {
  const domain = normalizeShopDomain(shopDomain);
  const res = await fetch(`https://${domain}/admin/api/2025-01${path}`, {
    headers: { "X-Shopify-Access-Token": accessToken },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Shopify API error (${res.status}): ${text.slice(0, 240) || res.statusText}`,
    );
  }
  return (await res.json()) as T;
}

export async function listShopifyOrders(
  shopDomain: string,
  accessToken: string,
  options?: {
    readonly status?: "open" | "closed" | "cancelled" | "any";
    readonly limit?: number;
  },
): Promise<
  readonly {
    readonly id: number;
    readonly name: string;
    readonly createdAt?: string;
    readonly totalPrice?: string;
    readonly currency?: string;
    readonly financialStatus?: string;
    readonly fulfillmentStatus?: string | null;
    readonly customerEmail?: string | null;
  }[]
> {
  const params = new URLSearchParams({
    status: options?.status ?? "any",
    limit: String(Math.min(Math.max(options?.limit ?? 15, 1), 50)),
  });
  const data = await shopifyRequest<{
    orders?: Array<{
      id: number;
      name: string;
      created_at?: string;
      total_price?: string;
      currency?: string;
      financial_status?: string;
      fulfillment_status?: string | null;
      email?: string | null;
    }>;
  }>(shopDomain, accessToken, `/orders.json?${params.toString()}`);

  return (data.orders ?? []).map((o) => ({
    id: o.id,
    name: o.name,
    createdAt: o.created_at,
    totalPrice: o.total_price,
    currency: o.currency,
    financialStatus: o.financial_status,
    fulfillmentStatus: o.fulfillment_status ?? null,
    customerEmail: o.email ?? null,
  }));
}

export async function listShopifyProducts(
  shopDomain: string,
  accessToken: string,
  limit = 20,
): Promise<
  readonly {
    readonly id: number;
    readonly title: string;
    readonly status?: string;
    readonly vendor?: string;
    readonly variantCount: number;
    readonly totalInventory: number;
  }[]
> {
  const params = new URLSearchParams({
    limit: String(Math.min(Math.max(limit, 1), 50)),
  });
  const data = await shopifyRequest<{
    products?: Array<{
      id: number;
      title: string;
      status?: string;
      vendor?: string;
      variants?: Array<{ inventory_quantity?: number }>;
    }>;
  }>(shopDomain, accessToken, `/products.json?${params.toString()}`);

  return (data.products ?? []).map((p) => {
    const variants = p.variants ?? [];
    return {
      id: p.id,
      title: p.title,
      status: p.status,
      vendor: p.vendor,
      variantCount: variants.length,
      totalInventory: variants.reduce(
        (sum, v) => sum + (v.inventory_quantity ?? 0),
        0,
      ),
    };
  });
}
