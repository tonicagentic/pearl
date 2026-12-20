export type DriveToolResultFile = {
  readonly id: string;
  readonly name: string;
  readonly mimeType?: string | null;
  readonly size?: string | null;
  readonly webViewLink?: string | null;
};

export function driveFilesFromToolResult(result: unknown): DriveToolResultFile[] {
  if (!result || typeof result !== "object") return [];
  const record = result as {
    readonly status?: unknown;
    readonly files?: unknown;
    readonly file?: unknown;
  };
  if (record.status && record.status !== "ok") return [];
  if (Array.isArray(record.files)) {
    return record.files.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const file = entry as DriveToolResultFile;
      return typeof file.id === "string" && typeof file.name === "string"
        ? [file]
        : [];
    });
  }
  if (record.file && typeof record.file === "object") {
    const file = record.file as DriveToolResultFile;
    if (typeof file.id === "string" && typeof file.name === "string") {
      return [file];
    }
  }
  return [];
}
