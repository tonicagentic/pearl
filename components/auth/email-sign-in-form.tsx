"use client";

import { Loader2Icon } from "@/components/ui/icons";
import { useState, type FormEvent } from "react";
import { SocialSignInButtons } from "@/components/auth/social-sign-in-buttons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import posthog from "posthog-js";

import { authClient } from "@/lib/auth-client";
import { getPublicSocialProviders } from "@/lib/auth-social";
import {
  passwordValidationMessage,
  validatePassword,
} from "@/lib/auth/password-policy";

type FormMode = "sign-in" | "sign-up" | "forgot" | "verify";

export function EmailSignInForm({
  callbackPath,
  onBeforeSignIn,
}: {
  readonly callbackPath?: string;
  readonly onBeforeSignIn?: () => void;
}) {
  const social = getPublicSocialProviders();
  const showSocial = social.google || social.apple;
  const [mode, setMode] = useState<FormMode>("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const passwordPolicy = validatePassword(password, confirmPassword);

  async function resolvePostAuthPath(): Promise<string> {
    try {
      const response = await fetch("/api/billing/status");
      if (!response.ok) {
        return resolveCallbackPath(callbackPath);
      }
      const body = (await response.json()) as {
        enabled?: boolean;
        needsCheckout?: boolean;
        allowed?: boolean;
        exempt?: boolean;
      };
      if (body.enabled && body.needsCheckout) {
        return "/billing";
      }
    } catch {
      // Fall through to the normal callback.
    }
    return resolveCallbackPath(callbackPath);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!email || pending) {
      return;
    }

    if (mode === "verify") {
      setPending(true);
      setError(null);
      try {
        const response = await fetch("/api/auth/send-verification-email", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        });
        if (!response.ok) throw new Error();
        setInfo("A new verification link is on its way.");
      } catch {
        setError("Unable to resend the verification email. Try again.");
      } finally {
        setPending(false);
      }
      return;
    }

    if (mode === "forgot") {
      setError(null);
      setInfo(null);
      setPending(true);
      try {
        const redirectTo = `${window.location.origin}/reset-password`;
        const result = await authClient.requestPasswordReset({
          email,
          redirectTo,
        });
        if (result?.error) {
          setError(result.error.message ?? "Unable to send reset link.");
          setPending(false);
          return;
        }
        setInfo(
          "If an account exists for that email, we sent a reset link. Check your inbox.",
        );
        setPending(false);
      } catch {
        setError("Unable to send reset link. Check your connection and try again.");
        setPending(false);
      }
      return;
    }

    if (!password) {
      return;
    }

    if (mode === "sign-up") {
      const validationError = passwordValidationMessage(password, confirmPassword);
      if (validationError) {
        setError(validationError);
        return;
      }
    }

    setError(null);
    setInfo(null);
    setPending(true);

    try {
      const result =
        mode === "sign-up"
          ? await authClient.signUp.email({
              email,
              password,
              name: email.split("@")[0] ?? email,
            })
          : await authClient.signIn.email({ email, password });

      if (result?.error) {
        const message = result.error.message ?? "Unable to continue.";
        if (
          mode === "sign-in" &&
          message.toLowerCase().includes("email") &&
          message.toLowerCase().includes("verif")
        ) {
          setMode("verify");
          setInfo(`Verify ${email} before signing in.`);
          setError(null);
          setPending(false);
          return;
        }
        setError(message);
        setPending(false);
        return;
      }

      const userId = result?.data?.user?.id;
      if (userId) posthog.identify(userId);
      posthog.capture(mode === "sign-up" ? "user_signed_up" : "user_signed_in", {
        method: "email",
      });

      if (mode === "sign-up") {
        setMode("verify");
        setInfo(`We sent a verification link to ${email}.`);
        setPending(false);
        return;
      }

      onBeforeSignIn?.();
      window.location.assign(await resolvePostAuthPath());
    } catch {
      setError("Unable to continue. Check your connection and try again.");
      setPending(false);
    }
  }

  function switchMode(next: FormMode) {
    setMode(next);
    setError(null);
    setInfo(null);
    setConfirmPassword("");
  }

  return (
    <div className="space-y-3">
      {showSocial && mode !== "forgot" && mode !== "verify" ? (
        <>
          <SocialSignInButtons
            callbackPath={callbackPath}
            disabled={pending}
            onBeforeSignIn={onBeforeSignIn}
          />
          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center" aria-hidden>
              <div className="w-full border-t border-border" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-background px-2 text-muted-foreground">
                or continue with email
              </span>
            </div>
          </div>
        </>
      ) : null}
      <form className="space-y-3" onSubmit={handleSubmit}>
      {mode === "verify" ? (
        <div className="rounded-lg border border-border bg-muted/30 p-4 text-sm text-muted-foreground">
          Check <span className="font-medium text-foreground">{email}</span> and
          open the link to finish creating your account.
        </div>
      ) : <Input
        aria-label="Email"
        autoComplete="email"
        autoFocus
        disabled={pending}
        id="eve-chat-email"
        inputMode="email"
        onChange={(event) => setEmail(event.target.value)}
        placeholder="you@example.com"
        type="email"
        value={email}
      />}
      {mode !== "forgot" && mode !== "verify" ? (
        <Input
          aria-label="Password"
          autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
          disabled={pending}
          id="eve-chat-email-password"
          onChange={(event) => setPassword(event.target.value)}
          type="password"
          value={password}
        />
      ) : null}
      {mode === "sign-up" ? (
        <>
        <Input
          aria-label="Confirm password"
          autoComplete="new-password"
          disabled={pending}
          id="eve-chat-email-password-confirm"
          onChange={(event) => setConfirmPassword(event.target.value)}
          placeholder="Confirm password"
          type="password"
          value={confirmPassword}
        />
        <div className="min-h-10 space-y-1 text-xs text-muted-foreground" aria-live="polite">
          <p>{passwordPolicy.longEnough && passwordPolicy.shortEnough ? "✓" : "○"} 8–128 characters</p>
          <p>{confirmPassword.length > 0 && passwordPolicy.matches ? "✓" : "○"} Passwords match</p>
        </div>
        </>
      ) : null}
      {error ? (
        <p aria-live="polite" className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {info ? (
        <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
          {info}
        </p>
      ) : null}
      <Button aria-busy={pending} className="h-11 w-full" disabled={pending} type="submit">
        {pending ? <Loader2Icon className="size-4 animate-spin" /> : null}
        {pending
          ? mode === "forgot"
            ? "Sending…"
            : mode === "verify"
              ? "Resending…"
            : mode === "sign-up"
              ? "Creating account…"
              : "Signing in…"
          : mode === "forgot"
            ? "Send reset link"
            : mode === "verify"
              ? "Resend verification email"
            : mode === "sign-up"
              ? "Create account"
              : "Continue"}
      </Button>
      {mode === "sign-in" ? (
        <button
          className="w-full text-center text-xs text-muted-foreground underline"
          disabled={pending}
          onClick={() => switchMode("forgot")}
          type="button"
        >
          Forgot password?
        </button>
      ) : null}
      <button
        className="w-full text-center text-xs text-muted-foreground underline"
        disabled={pending}
        onClick={() =>
          switchMode(
            mode === "forgot" || mode === "verify"
              ? "sign-in"
              : mode === "sign-in"
                ? "sign-up"
                : "sign-in",
          )
        }
        type="button"
      >
        {mode === "forgot"
          ? "Back to sign in"
          : mode === "verify"
            ? "Use a different email"
          : mode === "sign-in"
            ? "Need an account? Create one"
            : "Already have an account? Sign in"}
      </button>
      </form>
    </div>
  );
}

function resolveCallbackPath(path: string | undefined) {
  if (!path || !path.startsWith("/") || path.startsWith("//")) {
    return "/";
  }

  return path;
}
