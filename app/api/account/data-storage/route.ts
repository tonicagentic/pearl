import { NextResponse } from "next/server";

import { getServerViewer } from "@/lib/session";
import { getSetupStatus } from "@/lib/setup";

const PRIVATE = { "Cache-Control": "private, no-store" };

type DatabaseLocation = {
  readonly provider: "Neon" | "PostgreSQL";
  readonly regionCode: string | null;
  readonly regionLabel: string;
};

/** Storage location and encryption details for the signed-in account. */
export async function GET(request: Request) {
  const setup = await getSetupStatus();
  const viewer = await getServerViewer(setup, request.headers);
  if (!viewer) {
    return NextResponse.json(
      { error: "Sign in required." },
      { status: 401, headers: PRIVATE },
    );
  }

  return NextResponse.json(
    {
      database: databaseLocation(process.env.DATABASE_URL),
      encryption: {
        atRest: "AES-256",
        inTransit: "TLS 1.2 or 1.3",
        sensitiveFields: "AES-256-GCM",
        onDevice: "SQLCipher (AES-256)",
      },
    },
    { headers: PRIVATE },
  );
}

function databaseLocation(url: string | undefined): DatabaseLocation {
  if (!url) {
    return {
      provider: "PostgreSQL",
      regionCode: null,
      regionLabel: "Unavailable",
    };
  }

  try {
    const hostname = new URL(url).hostname.toLowerCase();
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return {
        provider: "PostgreSQL",
        regionCode: "local",
        regionLabel: "Local development",
      };
    }

    const neon = hostname.match(
      /(?:^|\.)([a-z]{2}(?:-gov)?-[a-z]+-\d)\.(aws|azure|gcp)\.neon\.tech$/,
    );
    if (neon) {
      const cloudRegion = neon[1]!;
      const cloud = neon[2]!.toUpperCase();
      return {
        provider: "Neon",
        regionCode: `${neon[2]}-${cloudRegion}`,
        regionLabel: `${cloud} ${friendlyRegion(cloudRegion)}`,
      };
    }

    if (hostname.endsWith(".neon.tech")) {
      return {
        provider: "Neon",
        regionCode: null,
        regionLabel: "Neon Cloud",
      };
    }
  } catch {
    // Report the generic configured database without exposing its hostname.
  }

  return {
    provider: "PostgreSQL",
    regionCode: null,
    regionLabel: "Configured cloud region",
  };
}

function friendlyRegion(region: string): string {
  const labels: Readonly<Record<string, string>> = {
    "us-east-1": "Northern Virginia",
    "us-east-2": "Ohio",
    "us-west-1": "Northern California",
    "us-west-2": "Oregon",
    "ca-central-1": "Central Canada",
    "eu-central-1": "Frankfurt",
    "eu-west-1": "Ireland",
    "eu-west-2": "London",
    "eu-west-3": "Paris",
    "ap-southeast-1": "Singapore",
    "ap-southeast-2": "Sydney",
    "ap-northeast-1": "Tokyo",
    "ap-south-1": "Mumbai",
    "sa-east-1": "São Paulo",
  };
  return labels[region] ?? region;
}
