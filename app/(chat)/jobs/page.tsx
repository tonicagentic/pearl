import type { Metadata } from "next";

import { JobsHub } from "@/components/jobs/jobs-hub";

export const metadata: Metadata = {
  title: "Jobs",
};

export default function JobsPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="h-full overflow-y-auto px-4 pt-14 pb-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <JobsHub />
        </div>
      </div>
    </div>
  );
}
