/**
 * Apple App Site Association for password Autofill (webcredentials) and
 * iOS Universal Links (applinks — required for Plaid OAuth bank redirects
 * such as Chase, Bank of America, and Capital One in production).
 *
 * Served at https://pearl.diy/.well-known/apple-app-site-association.
 */
export function GET() {
  const teamId = process.env.APPLE_TEAM_ID?.trim() ?? "";
  const apps = teamId
    ? [
        `${teamId}.com.tonicagentic.pearl`,
        `${teamId}.com.tonicagentic.pearlmoney`,
        `${teamId}.com.tonicagentic.pearltasks`,
      ]
    : [];

  const body = {
    applinks: {
      apps: [],
      details: teamId
        ? [
            {
              appIDs: [
                `${teamId}.com.tonicagentic.pearl`,
                `${teamId}.com.tonicagentic.pearlmoney`,
              ],
              components: [
                {
                  "/": "/plaid-oauth",
                  comment: "Plaid Link OAuth return for iOS universal links",
                },
                {
                  "/": "/plaid-oauth/*",
                  comment: "Plaid Link OAuth return paths",
                },
                {
                  "/": "/connections/mobile-return",
                  comment: "Vercel Connect OAuth return for iOS universal links",
                },
                {
                  "/": "/connections/mobile-return/*",
                  comment: "Vercel Connect OAuth return paths",
                },
                {
                  "/": "/verify-email",
                  comment: "Email verification return for iOS universal links",
                },
              ],
            },
          ]
        : [],
    },
    webcredentials: {
      apps,
    },
  };

  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
