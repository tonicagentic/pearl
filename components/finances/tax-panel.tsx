"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Tax moved into the Income tab — keep deep links working. */
export function TaxPanel() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/finances?tab=income");
  }, [router]);
  return null;
}
