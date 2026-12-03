import {
  formatNoteUpdatedAt,
  formatSize,
  formatSynced,
  libraryEmptyCopy,
  parseKindParam,
} from "../components/library/library-format";

describe("library-format pure helpers", () => {
  test("parseKindParam accepts known kind filters and falls back to all", () => {
    expect(parseKindParam("notes")).toBe("notes");
    expect(parseKindParam("files")).toBe("files");
    expect(parseKindParam("images")).toBe("images");
    expect(parseKindParam("quotes")).toBe("quotes");
    expect(parseKindParam("templates")).toBe("templates");
    expect(parseKindParam("all")).toBe("all");
    expect(parseKindParam(undefined)).toBe("all");
    expect(parseKindParam(["quotes", "x"])).toBe("quotes");
    expect(parseKindParam(["bogus"])).toBe("all");
    expect(parseKindParam("")).toBe("all");
  });

  test("formatSize buckets byte/kilobyte/megabyte values", () => {
    expect(formatSize(512)).toBe("512 B");
    expect(formatSize(2048)).toBe("2.0 KB");
    expect(formatSize(1.5 * 1024 * 1024)).toBe("1.5 MB");
  });

  test("formatSynced uses en-US short month + day only", () => {
    const iso = "2026-01-15T12:00:00Z";
    const expected = new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
    });
    expect(formatSynced(iso)).toBe(expected);
  });

  test("formatNoteUpdatedAt uses en-US short month, day, and time", () => {
    const iso = "2026-01-15T12:00:00Z";
    const expected = new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    expect(formatNoteUpdatedAt(iso)).toBe(expected);
  });

  test("libraryEmptyCopy covers the empty / filtered / scoped cases", () => {
    expect(
      libraryEmptyCopy({
        hasItems: false,
        hasQuotes: false,
        hasNotes: false,
        filter: "all",
        scopeFilter: "all",
      }),
    ).toBe(
      "Nothing in your library yet. Notes you write, files Pearl saves, and quotes from chat all show up here.",
    );
    expect(
      libraryEmptyCopy({
        hasItems: false,
        hasQuotes: false,
        hasNotes: true,
        filter: "all",
        scopeFilter: "all",
      }),
    ).toBe("No matches.");
    expect(
      libraryEmptyCopy({
        hasItems: false,
        hasQuotes: true,
        hasNotes: false,
        filter: "quotes",
        scopeFilter: "all",
      }),
    ).toBe("No quotes yet. Bookmark text from a chat to save it here.");
    expect(
      libraryEmptyCopy({
        hasItems: true,
        hasQuotes: false,
        hasNotes: false,
        filter: "all",
        scopeFilter: { projectId: "p1" },
      }),
    ).toBe("No matches in this scope.");
    expect(
      libraryEmptyCopy({
        hasItems: false,
        hasQuotes: true,
        hasNotes: false,
        filter: "all",
        scopeFilter: { projectId: "p1" },
      }),
    ).toBe(
      "No matches in this scope. Quotes aren’t filtered by project — choose All to see them.",
    );
  });
});
