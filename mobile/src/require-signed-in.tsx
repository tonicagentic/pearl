import type { ReactElement, ReactNode } from "react";
import { Redirect } from "expo-router";

import { LoadingCenter } from "@/components/ui/loading-center";
import { useAuth } from "@/src/auth";

/**
 * Thin route guard: wait for session restore, then redirect or render.
 * Use from Expo Router pages that require a signed-in account.
 */
export function RequireSignedIn({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement | null {
  const { signedIn, restoring } = useAuth();
  if (restoring) return <LoadingCenter />;
  if (!signedIn) return <Redirect href="/" />;
  return <>{children}</>;
}
