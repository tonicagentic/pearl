import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Resend } from "resend";
import {
  parseChangelogReleases,
  productUpdateItems,
  releasesAfter,
} from "../lib/email/changelog.ts";
import { formatEmailDate, renderEmail } from "../lib/email/templates.ts";

type ProductUpdateState = {
  lastIncludedRelease: string | null;
  lastDraftId: string | null;
  lastDraftAt: string | null;
};

const root = resolve(import.meta.dirname, "..");
const changelogPath = resolve(root, "CHANGELOG.md");
const statePath = resolve(root, "docs/product-updates/state.json");
const [changelog, stateText] = await Promise.all([
  readFile(changelogPath, "utf8"),
  readFile(statePath, "utf8"),
]);
const state = JSON.parse(stateText) as ProductUpdateState;
const releases = releasesAfter(
  parseChangelogReleases(changelog),
  state.lastIncludedRelease,
);
const items = productUpdateItems(releases);

if (!releases.length || !items.length) {
  console.log("No newly released changelog entries; no draft created.");
  process.exit(0);
}

const newest = releases[0]!;
const oldest = releases.at(-1)!;
const range =
  newest.date === oldest.date ? newest.date : `${oldest.date} to ${newest.date}`;
const rendered = renderEmail("product.update", {
  name: "{{{contact.first_name|there}}}",
  dateLabel: formatEmailDate(),
  intro:
    "Here are the changes most likely to make Pearl more useful since the last update.",
  items,
  changelogUrl: "https://pearl.diy/changelog",
});
const draftName = `Pearl product update — ${range}`;

if (process.argv.includes("--dry-run")) {
  console.log(
    JSON.stringify(
      { draftName, releases: releases.map((release) => release.heading), items },
      null,
      2,
    ),
  );
  process.exit(0);
}

const apiKey = process.env.RESEND_API_KEY?.trim();
const segmentId = process.env.RESEND_PRODUCT_UPDATES_SEGMENT_ID?.trim();
const topicId = process.env.RESEND_PRODUCT_UPDATES_TOPIC_ID?.trim();
if (!apiKey || !segmentId || !topicId) {
  throw new Error(
    "RESEND_API_KEY, RESEND_PRODUCT_UPDATES_SEGMENT_ID, and RESEND_PRODUCT_UPDATES_TOPIC_ID are required.",
  );
}

const resend = new Resend(apiKey);
const listed = await resend.broadcasts.list();
if (listed.error || !listed.data) {
  throw new Error(listed.error?.message || "Could not list Resend broadcasts.");
}
let draftId = listed.data.data.find(
  (broadcast) => broadcast.name === draftName,
)?.id;
if (!draftId) {
  const created = await resend.broadcasts.create({
    name: draftName,
    segmentId,
    topicId,
    from:
      process.env.RESEND_FROM_EMAIL?.trim() ||
      "Pearl <noreply@pearl.diy>",
    replyTo:
      process.env.RESEND_REPLY_TO_EMAIL?.trim() || "support@pearl.diy",
    subject: rendered.subject,
    previewText: rendered.preheader,
    html: rendered.html,
    text: rendered.text,
    send: false,
  });
  if (created.error || !created.data) {
    throw new Error(
      created.error?.message || "Could not create Resend broadcast draft.",
    );
  }
  draftId = created.data.id;
}

const nextState: ProductUpdateState = {
  lastIncludedRelease: newest.version,
  lastDraftId: draftId,
  lastDraftAt: new Date().toISOString(),
};
await writeFile(statePath, `${JSON.stringify(nextState, null, 2)}\n`, "utf8");
console.log(
  JSON.stringify(
    {
      draftId,
      draftName,
      includedReleases: releases.map((release) => release.heading),
      statePath,
      send: false,
    },
    null,
    2,
  ),
);
