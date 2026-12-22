import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  copyableTextFromMessageText,
  hasCardActions,
  inlineSegments,
  parseInlineSpec,
  segmentRevealKey,
} from "../lib/json-render/inline-spec.ts";
import { ANSWER_THREAD_SAMPLES } from "../mobile/src/thread-samples-answers.ts";

const EXPECTED_ROOT_CHILD: Record<string, string> = {
  "answer-web": "SearchResults",
  "answer-location": "PlaceMap",
  "answer-places": "PlaceMap",
  "answer-products": "ProductOffers",
  "answer-brief": "NewsBrief",
  "answer-entry": "Encyclopedia",
  "answer-entry-portrait": "Encyclopedia",
  "answer-illustrated": "PhotoStrip",
  "answer-pronounce": "Pronounce",
  "answer-phrase": "Phrase",
  "answer-chord": "GuitarChord",
  "answer-theory": "TheoryBoard",
  "answer-votes": "ComparisonBar",
  "answer-table": "Table",
  "answer-explain": "Explainer",
  "answer-recipe": "Recipe",
  "answer-chart": "Chart",
  "answer-spec": "SpecSheet",
  "answer-mermaid": "MermaidDiagram",
  "answer-flight": "FlightTracker",
  "answer-event": "CalendarEvent",
  "answer-create-event": "CreateEvent",
  "answer-goal-definition": "GoalDefinition",
  "answer-goal-list": "GoalList",
  "answer-booking": "Booking",
  "answer-email-message": "EmailMessage",
  "answer-email-list": "EmailList",
  "answer-email-draft": "EmailDraft",
  "answer-email-batch": "EmailBatch",
  "answer-surf": "SurfReport",
  "answer-surf-pick": "SurfSpotPick",
  "answer-snow": "SnowReport",
  "answer-mountain-pick": "MountainPick",
  "answer-daily": "DailyBrief",
  "answer-video": "Video",
  "answer-vercel-project": "VercelProject",
  "answer-vercel-project-list": "VercelProjectList",
  "answer-deploy": "DeploymentStatus",
  "answer-deploy-list": "DeploymentList",
  "answer-pr": "PullRequest",
  "answer-pr-list": "PullRequestList",
  "answer-issue": "Issue",
  "answer-issue-list": "IssueList",
  "answer-neon-project": "NeonProject",
  "answer-neon-branch": "NeonBranch",
  "answer-schema": "SchemaOverview",
  "answer-ship": "ShipStatus",
  "answer-env-names": "EnvVarList",
  "answer-domains": "DomainList",
  "answer-slow-queries": "SlowQueryList",
  "answer-repo-pick": "RepoPick",
  "answer-project-pick": "ProjectPick",
  "answer-neon-branch-pick": "NeonBranchPick",
  "answer-photo-edit": "PhotoEditSettings",
  "answer-music-prod": "MusicProdSettings",
  "answer-storyboard": "VideoStoryboard",
  "answer-indicator": "IndicatorCard",
  "answer-slides": "Slides",
  "answer-pdf": "PdfArtifact",
  "answer-chess": "ChessBoard",
  "answer-terminal": "TerminalBlock",
  "answer-audio": "AudioPlayback",
  "answer-model3d": "Model3D",
  "answer-web-preview": "WebPreview",
  "answer-timeline": "Timeline",
  "answer-comparison": "ComparisonCard",
  "answer-math": "MathBlock",
  "answer-score": "ScoreBreakdown",
  "answer-action-brief": "ActionBrief",
  "answer-document-review": "DocumentReview",
  "answer-shortlist": "Shortlist",
};

function assistantText(sample: (typeof ANSWER_THREAD_SAMPLES)[number]): string {
  const assistant = [...sample.messages]
    .reverse()
    .find((message) => message.role === "assistant");
  assert.ok(assistant, `${sample.id} missing assistant message`);
  const content = assistant.content;
  if (typeof content === "string") return content;
  assert.ok(Array.isArray(content), `${sample.id} content is not parts`);
  return content
    .filter(
      (part): part is { type: "text"; text: string } =>
        part != null &&
        typeof part === "object" &&
        "type" in part &&
        part.type === "text" &&
        typeof (part as { text?: unknown }).text === "string",
    )
    .map((part) => part.text)
    .join("\n");
}

describe("answer thread samples", () => {
  it("includes every expected answer fixture exactly once", () => {
    assert.deepEqual(ANSWER_THREAD_SAMPLES.map((sample) => sample.id).sort(), Object.keys(EXPECTED_ROOT_CHILD).sort());
  });

  it("holds the prose key and paints each complete photo and row before the fence closes", () => {
    const text = assistantText(ANSWER_THREAD_SAMPLES.find(({ id }) => id === "answer-illustrated")!);
    const [lead, body] = text.split("\n\n```spec\n");
    assert.ok(lead && body);
    const snapshots = [];
    let prefix = `${lead}\n\n`;
    for (const opening of ["", "`", "``", "```", "```s", "```sp", "```spe", "```spec"]) {
      const [first] = inlineSegments(prefix + opening, true);
      assert.equal(first?.type === "text" && first.text.trim(), lead);
    }
    prefix += "```spec\n";
    for (const line of body.split("\n").slice(0, -1)) {
      const partial = inlineSegments(prefix + line.slice(0, -1), true);
      assert.deepEqual(partial, inlineSegments(prefix, true));
      prefix += `${line}\n`;
      const segments = inlineSegments(prefix, true);
      const [first, card] = segments;
      assert.equal(first?.type === "text" && first.text.trim(), lead);
      assert.equal(segmentRevealKey("reply:part", segments.indexOf(first!)), "reply:part");
      assert.equal(segments.length, 2);
      if (card?.type !== "spec") continue;
      const { photos, facts, missions } = card.spec.elements;
      snapshots.push([
        (photos?.props.items as unknown[]).length,
        Boolean(facts),
        (missions?.props.items as unknown[] | undefined)?.length ?? 0,
      ]);
    }
    assert.deepEqual(snapshots, [
      [1, false, 0], [2, false, 0], [3, false, 0], [4, false, 0],
      [4, true, 0], [4, true, 1], [4, true, 2],
    ]);
    assert.deepEqual(inlineSegments(prefix, true), inlineSegments(text, false));
    assert.equal(segmentRevealKey("reply:part", 2), "reply:part:2");
  });

  it("keeps a single lead, captions, facts, rows and credited source pages in copy/share", () => {
    const text = assistantText(ANSWER_THREAD_SAMPLES.find(({ id }) => id === "answer-illustrated")!);
    const copy = copyableTextFromMessageText(text);
    assert.equal(copy.match(/Galilean moons/g)?.length, 1);
    assert.match(copy, /Io’s volcanic surface — NASA — https:\/\/science\.nasa\.gov\/jupiter\/moons\/io\//);
    assert.match(copy, /larger than Mercury\.\nTwo missions to know\n- Juno: Juno has flown/);
    assert.match(copy, /Europa Clipper: Launched in 2024.*NASA — https:\/\/science\.nasa\.gov\/mission\/europa-clipper\//);
    assert.doesNotMatch(copy, /```|\/elements\/|\.jpg/);
    assert.equal(hasCardActions(parseInlineSpec(text).spec!), false);
    const draft = assistantText(ANSWER_THREAD_SAMPLES.find(({ id }) => id === "answer-email-draft")!);
    assert.equal(hasCardActions(parseInlineSpec(draft).spec!), true);
  });

  for (const sample of ANSWER_THREAD_SAMPLES) {
    it(`parses ${sample.id} spec as Card → ${EXPECTED_ROOT_CHILD[sample.id]}`, () => {
      assert.equal(sample.group, "answer");
      const text = assistantText(sample);
      const parsed = parseInlineSpec(text);
      assert.equal(parsed.hasSpec, true, `${sample.id} should embed a spec`);
      assert.ok(parsed.spec, `${sample.id} missing compiled spec`);
      assert.equal(parsed.spec.elements[parsed.spec.root]?.type, "Card");

      const expected = EXPECTED_ROOT_CHILD[sample.id];
      assert.ok(expected, `missing expectation for ${sample.id}`);
      const childTypes = Object.values(parsed.spec.elements).map(
        (element) => element?.type,
      );
      assert.ok(
        childTypes.includes(expected),
        `${sample.id} expected child type ${expected}, got ${childTypes.join(", ")}`,
      );
    });
  }
});
