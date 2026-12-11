import assert from "node:assert/strict";
import { test } from "node:test";

const {
  DOMAIN_SNAPSHOT_VERSION,
  buildDomainSnapshot,
  serializeDomainSnapshot,
  serializeDomainValueSnapshot,
  parseDomainSnapshot,
  parseDomainValueSnapshot,
} = await import("../lib/chat/domain-snapshot-codec.ts");

test("buildDomainSnapshot wraps items with version and fetchedAt", () => {
  const snap = buildDomainSnapshot(
    [{ id: "p1", name: "Alpha" }],
    "2026-01-01T00:00:00.000Z",
  );
  assert.equal(snap.version, DOMAIN_SNAPSHOT_VERSION);
  assert.equal(snap.fetchedAt, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(snap.items, [{ id: "p1", name: "Alpha" }]);
});

test("serialize + parse round-trips", () => {
  const raw = serializeDomainSnapshot(
    [
      { id: "g1", title: "Ship" },
      { id: "g2", title: "Learn" },
    ],
    "2026-02-01T12:00:00.000Z",
  );
  const parsed = parseDomainSnapshot(raw);
  assert.ok(parsed);
  assert.equal(parsed.version, 1);
  assert.equal(parsed.fetchedAt, "2026-02-01T12:00:00.000Z");
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].title, "Ship");
});

test("parseDomainSnapshot rejects bad version or shape", () => {
  assert.equal(parseDomainSnapshot("{"), null);
  assert.equal(
    parseDomainSnapshot(
      JSON.stringify({ version: 99, fetchedAt: "x", items: [] }),
    ),
    null,
  );
  assert.equal(
    parseDomainSnapshot(
      JSON.stringify({ version: 1, fetchedAt: "x", items: "nope" }),
    ),
    null,
  );
  assert.equal(
    parseDomainSnapshot(JSON.stringify({ version: 1, items: [] })),
    null,
  );
});

test("feed value snapshot serializes cards and panels", () => {
  const feed = {
    cards: [{ id: "c1", title: "Pay rent" }],
    panels: [{ id: "p1", title: "Habits", stateJson: { streak: 3 } }],
  };
  const raw = serializeDomainValueSnapshot(
    feed,
    "2026-03-01T00:00:00.000Z",
  );
  const parsed = parseDomainValueSnapshot(raw);
  assert.ok(parsed);
  assert.equal(parsed.version, DOMAIN_SNAPSHOT_VERSION);
  assert.equal(parsed.fetchedAt, "2026-03-01T00:00:00.000Z");
  assert.equal(parsed.data.cards[0].id, "c1");
  assert.equal(parsed.data.panels[0].stateJson.streak, 3);
});
