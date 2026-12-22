import { authedJson } from "@/src/http";

export type DataStorageDetails = {
  readonly database: {
    readonly provider: "Neon" | "PostgreSQL";
    readonly regionCode: string | null;
    readonly regionLabel: string;
  };
  readonly encryption: {
    readonly atRest: string;
    readonly inTransit: string;
    readonly sensitiveFields: string;
    readonly onDevice: string;
  };
};

export function fetchDataStorageDetails(): Promise<DataStorageDetails> {
  return authedJson("/api/account/data-storage", { cache: "no-store" });
}
