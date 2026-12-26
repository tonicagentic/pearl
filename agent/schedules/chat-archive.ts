import { defineSchedule } from "eve/schedules";
import { isChatArchiveEnabled } from "@/lib/chat/archive";

export default defineSchedule({
  cron: "*/5 * * * *",
  timezone: "UTC",
  async run() {
    if (!isChatArchiveEnabled()) return;
    const [{ sessions }, archive] = await Promise.all([
      import("eve/server"), import("@/lib/db/chat-archive"),
    ]);
    // Independent: a damaged legacy row must not stop live capture repair.
    const [repair, backfill] = await Promise.allSettled([
      archive.repairChatArchives((id, startIndex, signal) =>
        sessions.attach(id).stream({ startIndex, signal, follow: false })),
      archive.backfillChatArchives(),
    ]);
    console.info("[chat-archive] coverage", await archive.chatArchiveCoverage());
    if (repair.status === "rejected" || backfill.status === "rejected") {
      throw new Error("Chat archive maintenance failed");
    }
  },
});
