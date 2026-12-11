import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-16 text-foreground">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-7 shadow-sm">
        <div className="space-y-1.5">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            404 · Pearl
          </p>
          <h1 className="text-xl font-semibold tracking-tight">
            This page isn’t here
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            The link may have moved, or the item may have been deleted from your
            workspace.
          </p>
        </div>
        <div className="flex items-center gap-2.5 pt-1">
          <Link
            href="/"
            className="inline-flex h-9 items-center justify-center rounded-lg bg-foreground px-4 text-sm font-medium text-background transition hover:opacity-90"
          >
            Back to Pearl
          </Link>
        </div>
      </div>
    </main>
  );
}
