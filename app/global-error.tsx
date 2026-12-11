"use client";

import { useEffect } from "react";

import { reportAppError } from "@/lib/observability/report-error";

export default function GlobalError({
  error,
  reset,
}: {
  readonly error: Error & { readonly digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    reportAppError(error, {
      source: "app/global-error.tsx",
      digest: error.digest,
    });
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          backgroundColor: "#0B0B0C",
          color: "#F7F7F8",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: "420px",
            borderRadius: "16px",
            border: "1px solid rgba(255,255,255,0.12)",
            backgroundColor: "#141416",
            padding: "28px",
          }}
        >
          <p
            style={{
              margin: "0 0 8px",
              fontSize: "12px",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#9A9DA6",
            }}
          >
            Pearl
          </p>
          <h1
            style={{
              margin: "0 0 8px",
              fontSize: "20px",
              fontWeight: 600,
            }}
          >
            Pearl hit an unexpected error
          </h1>
          <p
            style={{
              margin: "0 0 20px",
              fontSize: "14px",
              lineHeight: 1.5,
              color: "#A1A4AE",
            }}
          >
            Your saved chats, notes, and workspace data are unaffected. Reload
            to continue.
          </p>
          <div style={{ display: "flex", gap: "10px" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                height: "36px",
                padding: "0 16px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#F7F7F8",
                color: "#0B0B0C",
                fontSize: "14px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              Reload
            </button>
            <a
              href="/"
              style={{
                height: "36px",
                padding: "0 16px",
                borderRadius: "8px",
                border: "1px solid rgba(255,255,255,0.16)",
                color: "#F7F7F8",
                fontSize: "14px",
                fontWeight: 500,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
              }}
            >
              Home
            </a>
          </div>
        </div>
      </body>
    </html>
  );
}
