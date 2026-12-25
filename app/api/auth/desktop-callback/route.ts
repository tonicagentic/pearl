import { type NextRequest, NextResponse } from "next/server.js";
import { auth } from "@/lib/auth";
import {
  desktopCallback, desktopScheme, handoffSecret, isHandoffSecret, issueDesktopCode,
} from "@/lib/auth/desktop-handoff";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const scheme = desktopScheme(searchParams.get("scheme"));
  const challenge = searchParams.get("challenge");
  const nonce = searchParams.get("nonce");
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  if (!scheme || !isHandoffSecret(challenge) || !isHandoffSecret(nonce)
      || request.cookies.get("pearl_desktop_oauth")?.value !== `${nonce}.${challenge}.${scheme}`) {
    return new Response("This sign-in attempt has expired. Start again from Pearl.", { status: 400, headers });
  }

  const finish = (result: { code: string } | { error: string }) => {
    const appURL = desktopCallback(scheme, result);
    const scriptNonce = handoffSecret();
    // An HTTP redirect can inherit a fragment from the provider's redirect.
    // Start a new browser navigation so only our exact callback reaches Pearl.
    const response = new NextResponse(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Return to Pearl</title></head>
<body>
<main>
<h1>Return to Pearl</h1>
<p>If the app does not open automatically, select the link below.</p>
<a id="open-pearl" href="${appURL}">Open Pearl</a>
</main>
<script nonce="${scriptNonce}">window.location.replace(document.getElementById("open-pearl").getAttribute("href"));</script>
</body>
</html>`, {
      headers: {
        ...headers,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${scriptNonce}'; base-uri 'none'; frame-ancestors 'none'`,
      },
    });
    response.cookies.set("pearl_desktop_oauth", "", {
      httpOnly: true, secure: request.nextUrl.protocol === "https:",
      sameSite: "lax", maxAge: 0, path: "/api/auth/desktop-callback",
    });
    return response;
  };
  if (searchParams.has("failed") || searchParams.has("error")) return finish({ error: "sign_in_failed" });
  try {
    const browser = await auth.api.getSession({
      headers: new Headers({ cookie: request.headers.get("cookie") ?? "" }),
      query: { disableCookieCache: true, disableRefresh: true },
    });
    if (!browser?.session.id) return finish({ error: "sign_in_failed" });
    const code = await issueDesktopCode(scheme, challenge, browser.session.id);
    return finish({ code });
  } catch {
    return finish({ error: "sign_in_failed" });
  }
}
