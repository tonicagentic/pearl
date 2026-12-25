import { NextResponse } from "next/server.js";
import { auth } from "@/lib/auth";
import {
  desktopCallback, desktopScheme, handoffSecret, isHandoffSecret,
} from "@/lib/auth/desktop-handoff";
import { getEffectiveAppUrl } from "@/lib/auth-url";
import { enforceRateLimit, getClientIp, RateLimitError } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const { origin: requestOrigin, searchParams } = new URL(request.url);
  const provider = searchParams.get("provider");
  const challenge = searchParams.get("challenge");
  const scheme = desktopScheme(searchParams.get("scheme"));
  const origin = new URL(getEffectiveAppUrl()).origin;
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  if (!scheme || !isHandoffSecret(challenge) || (provider !== "google" && provider !== "apple")) {
    return new Response("Invalid Pearl desktop sign-in request.", { status: 400, headers });
  }
  if (requestOrigin !== origin) {
    const message = process.env.NODE_ENV === "development"
      ? "Pearl Dev cannot start browser sign-in: the server's BETTER_AUTH_URL must match the app's server address (including scheme, hostname, and port). Restart the development server after changing it."
      : "Invalid Pearl desktop sign-in request.";
    return new Response(message, { status: 400, headers });
  }

  try {
    await enforceRateLimit({ key: getClientIp(request), prefix: "desktop-oauth-start", limit: 30, windowSeconds: 60 });
    const nonce = handoffSecret();
    const callback = new URL("/api/auth/desktop-callback", origin);
    callback.search = new URLSearchParams({ scheme, challenge, nonce }).toString();
    const failure = new URL(callback);
    failure.searchParams.set("failed", "1");
    const response = await auth.api.signInSocial({
      headers: request.headers,
      body: {
        provider,
        callbackURL: callback.href,
        errorCallbackURL: failure.href,
        disableRedirect: true,
      },
      asResponse: true,
    });
    if (!response.ok) throw new Error("OAuth start failed");
    const { url } = await response.json() as { url?: string };
    if (!url || new URL(url).protocol !== "https:") throw new Error("Invalid OAuth provider URL");
    const redirect = NextResponse.redirect(url, { status: 303, headers });
    redirect.cookies.set("pearl_desktop_oauth", `${nonce}.${challenge}.${scheme}`, {
      httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax",
      maxAge: 600, path: "/api/auth/desktop-callback",
    });
    for (const cookie of response.headers.getSetCookie()) redirect.headers.append("Set-Cookie", cookie);
    return redirect;
  } catch (error) {
    if (error instanceof RateLimitError) {
      return new Response("Too many sign-in requests. Try again shortly.", {
        status: 429, headers: { ...headers, "Retry-After": String(error.retryAfter) },
      });
    }
    return NextResponse.redirect(desktopCallback(scheme, { error: "provider_unavailable" }), { status: 303, headers });
  }
}
