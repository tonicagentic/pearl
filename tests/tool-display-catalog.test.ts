import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildToolDisplayCatalog,
  listAgentToolNames,
} from "../lib/agent-tool-inventory.ts";
import {
  assertCatalogQuality,
  catalogLookupKey,
  getToolDisplay,
  TOOL_DISPLAY_OPT_OUT,
} from "../lib/tool-display-catalog.ts";

describe("tool display catalog", () => {
  it("covers every registered agent tool", () => {
    const catalog = buildToolDisplayCatalog();
    for (const name of listAgentToolNames()) {
      if (TOOL_DISPLAY_OPT_OUT.has(name)) continue;
      assert.ok(catalog[name], `missing catalog entry for ${name}`);
    }
  });

  it("uses friendly mail and calendar verbs", () => {
    const mail = getToolDisplay("search_gmail_threads");
    assert.equal(mail.live, "Checking");
    assert.equal(mail.defaultChip, "mail");

    const cal = getToolDisplay("list_calendar_events");
    assert.equal(cal.live, "Checking");
    assert.equal(cal.defaultChip, "calendar");
  });

  it("strips MCP namespace for lookup", () => {
    assert.equal(catalogLookupKey("user-posthog__execute_sql"), "execute_sql");
    assert.equal(catalogLookupKey("profile__save_memory"), "profile__save_memory");
  });

  it("never falls back to Using/Used", () => {
    for (const name of listAgentToolNames()) {
      if (TOOL_DISPLAY_OPT_OUT.has(name)) continue;
      const { live, settled } = getToolDisplay(name);
      assert.notEqual(live, "Using", name);
      assert.notEqual(settled, "Used", name);
    }
  });
});