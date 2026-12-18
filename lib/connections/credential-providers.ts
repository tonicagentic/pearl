/**
 * Pure metadata & form field schemas for encrypted per-user credential
 * connectors. Safe to import from both web/server and React Native mobile.
 */

export const VAULT_PROVIDER_IDS = [
  "typefully",
  "luma",
  "apple-developer",
  "icloud-mail",
  "shopify",
  "ticketmaster",
  "apple-music",
  "expo-publish",
] as const;

export type VaultProviderId = (typeof VAULT_PROVIDER_IDS)[number];

export type CredentialFieldSpec = {
  readonly key: string;
  readonly label: string;
  readonly placeholder: string;
  readonly secret?: boolean;
  readonly multiline?: boolean;
  readonly autoCapitalize?: "none" | "sentences";
  readonly keyboardType?: "default" | "email-address" | "url";
  readonly optional?: boolean;
};

export type VaultProviderSpec = {
  readonly id: VaultProviderId;
  readonly label: string;
  readonly helpText: string;
  readonly docsUrl?: string;
  readonly fields: readonly CredentialFieldSpec[];
};

export const VAULT_PROVIDER_SPECS: Record<VaultProviderId, VaultProviderSpec> =
  {
    typefully: {
      id: "typefully",
      label: "Typefully",
      helpText:
        "Generate a personal API key in Typefully under Settings → Integrations → API.",
      docsUrl: "https://typefully.com/settings/integrations",
      fields: [
        {
          key: "apiKey",
          label: "API key",
          placeholder: "Paste your Typefully API key",
          secret: true,
          autoCapitalize: "none",
        },
      ],
    },
    luma: {
      id: "luma",
      label: "Luma",
      helpText:
        "Generate an API key from your Luma calendar settings (requires Luma Plus).",
      docsUrl: "https://lu.ma/settings",
      fields: [
        {
          key: "apiKey",
          label: "API key",
          placeholder: "secret-…",
          secret: true,
          autoCapitalize: "none",
        },
      ],
    },
    "apple-developer": {
      id: "apple-developer",
      label: "Apple Developer",
      helpText:
        "Create an App Store Connect API key under Users and Access → Integrations → App Store Connect API.",
      docsUrl: "https://appstoreconnect.apple.com/access/integrations/api",
      fields: [
        {
          key: "issuerId",
          label: "Issuer ID",
          placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
          autoCapitalize: "none",
        },
        {
          key: "keyId",
          label: "Key ID",
          placeholder: "AB12CD34EF",
          autoCapitalize: "none",
        },
        {
          key: "privateKeyPem",
          label: "Private key (.p8)",
          placeholder: "-----BEGIN PRIVATE KEY-----",
          secret: true,
          multiline: true,
          autoCapitalize: "none",
        },
      ],
    },
    "icloud-mail": {
      id: "icloud-mail",
      label: "iCloud Mail",
      helpText:
        "Create an app-specific password at account.apple.com under Sign-In and Security. Never use your main Apple ID password.",
      docsUrl: "https://account.apple.com/account/manage",
      fields: [
        {
          key: "appleId",
          label: "Apple ID email",
          placeholder: "you@icloud.com",
          autoCapitalize: "none",
          keyboardType: "email-address",
        },
        {
          key: "appPassword",
          label: "App-specific password",
          placeholder: "xxxx-xxxx-xxxx-xxxx",
          secret: true,
          autoCapitalize: "none",
        },
      ],
    },
    shopify: {
      id: "shopify",
      label: "Shopify",
      helpText:
        "Create a custom app in your Shopify Admin (Settings → Apps and sales channels → Develop apps) and paste your Admin API access token.",
      docsUrl: "https://admin.shopify.com",
      fields: [
        {
          key: "shopDomain",
          label: "Store domain",
          placeholder: "your-store.myshopify.com",
          autoCapitalize: "none",
          keyboardType: "url",
        },
        {
          key: "accessToken",
          label: "Admin API access token",
          placeholder: "shpat_…",
          secret: true,
          autoCapitalize: "none",
        },
      ],
    },
    ticketmaster: {
      id: "ticketmaster",
      label: "Ticketmaster",
      helpText:
        "Create a free Discovery API Consumer Key in the Ticketmaster Developer Portal.",
      docsUrl: "https://developer.ticketmaster.com/",
      fields: [
        {
          key: "apiKey",
          label: "Discovery API key",
          placeholder: "Paste your Consumer Key",
          secret: true,
          autoCapitalize: "none",
        },
      ],
    },
    "expo-publish": {
      id: "expo-publish",
      label: "Expo publishing token",
      helpText:
        "Create a limited Expo access token for the EAS CLI fallback. Expo Workflows use the connected Expo account and do not need this token.",
      docsUrl: "https://docs.expo.dev/accounts/programmatic-access/",
      fields: [
        {
          key: "accessToken",
          label: "Access token",
          placeholder: "Paste a limited Expo access token",
          secret: true,
          autoCapitalize: "none",
        },
      ],
    },
    "apple-music": {
      id: "apple-music",
      label: "Apple Music",
      helpText:
        "Paste your Apple Music developer JWT token (and optional Music User Token for personal library playlists).",
      docsUrl: "https://developer.apple.com/documentation/applemusicapi",
      fields: [
        {
          key: "developerToken",
          label: "Developer token (JWT)",
          placeholder: "eyJhbGciOiJFUzI1NiIs…",
          secret: true,
          autoCapitalize: "none",
        },
        {
          key: "musicUserToken",
          label: "Music user token (optional)",
          placeholder: "Optional — enables personal library & playlists",
          secret: true,
          optional: true,
          autoCapitalize: "none",
        },
      ],
    },
  };

export function isVaultProviderId(value: unknown): value is VaultProviderId {
  return (
    typeof value === "string" &&
    (VAULT_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

export type VaultCredentialStatus = {
  readonly providerId: VaultProviderId;
  readonly label: string;
  readonly status: "connected" | "not-connected" | "unavailable";
  readonly accountLabel?: string;
  readonly lastVerifiedAt?: string | null;
};
