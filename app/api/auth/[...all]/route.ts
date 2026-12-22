import { NextResponse } from "next/server";
import { after } from "next/server";
import { parseSetCookieHeader, stripSecureCookiePrefix } from "better-auth/cookies";
import { auth } from "@/lib/auth";
import {
  AUTH_HINT_COOKIE_MAX_AGE,
  AUTH_HINT_COOKIE_NAME,
  AUTH_HINT_COOKIE_VALUE,
  isSecureAuthHintCookie,
} from "@/lib/auth-hint";
import { withTrustedNativeOrigin } from "@/lib/auth-native-origin";
import { sendUserAlert } from "@/lib/email/alerts";
import { getSetupStatus } from "@/lib/setup";

const BETTER_AUTH_SESSION_COOKIE_NAME = "better-auth.session_token";

export async function GET(request: Request) {
  return handleAuth(request);
}

export async function POST(request: Request) {
  return handleAuth(request);
}

async function handleAuth(request: Request) {
  const setupStatus = await getSetupStatus();

  if (!setupStatus.databaseConfigured) {
    return redirectToAuthError(request, "database_not_configured");
  }

  if (!setupStatus.databaseSchemaReady) {
    return redirectToAuthError(request, "database_migrations_missing");
  }

  if (!setupStatus.authReady) {
    return redirectToAuthError(request, "auth_env_missing");
  }

  const pathname = new URL(request.url).pathname;
  const passwordChanged = pathname.endsWith("/change-password");
  const session = passwordChanged
    ? await auth.api.getSession({ headers: request.headers })
    : null;

  // Phone apps cannot set Origin; stamp the canonical host so CSRF passes.
  const response = await auth.handler(withTrustedNativeOrigin(request));

  if (response.ok && passwordChanged && session?.user.id) {
    const bucket = Math.floor(Date.now() / 60_000);
    after(async () => {
      try {
        await sendUserAlert({
          userId: session.user.id,
          eventKey: `password-changed:${session.session.id}:${bucket}`,
          template: "account.password-changed",
          variables: { securityUrl: "https://pearl.diy/settings/account" },
        });
      } catch (error) {
        console.error("[auth] password-change alert failed", error);
      }
    });
  }

  return withAuthHintCookie(response);
}

function redirectToAuthError(request: Request, error: string) {
  const url = new URL("/auth/error", request.url);
  url.searchParams.set("error", error);

  return NextResponse.redirect(url);
}

function withAuthHintCookie(response: Response) {
  const authState = getAuthStateFromSetCookie(response.headers.get("set-cookie"));

  if (!authState) {
    return response;
  }

  const nextResponse = new NextResponse(response.body, {
    headers: response.headers,
    status: response.status,
    statusText: response.statusText,
  });

  if (authState === "logged-in") {
    nextResponse.cookies.set(AUTH_HINT_COOKIE_NAME, AUTH_HINT_COOKIE_VALUE, {
      httpOnly: false,
      maxAge: AUTH_HINT_COOKIE_MAX_AGE,
      path: "/",
      sameSite: "lax",
      secure: isSecureAuthHintCookie(),
    });
  } else {
    nextResponse.cookies.set(AUTH_HINT_COOKIE_NAME, "", {
      expires: new Date(0),
      httpOnly: false,
      maxAge: 0,
      path: "/",
      sameSite: "lax",
      secure: isSecureAuthHintCookie(),
    });
  }

  return nextResponse;
}

function getAuthStateFromSetCookie(setCookie: string | null) {
  if (!setCookie) {
    return null;
  }

  const sessionCookie = [...parseSetCookieHeader(setCookie)].find(([name]) => {
    return stripSecureCookiePrefix(name) === BETTER_AUTH_SESSION_COOKIE_NAME;
  });

  if (!sessionCookie) {
    return null;
  }

  const [, attributes] = sessionCookie;

  return attributes.value && attributes["max-age"] !== 0 ? "logged-in" : "logged-out";
}
