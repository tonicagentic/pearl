import {
  appendPendingAttachment,
  clearPendingAttachments,
  findPendingAttachment,
  getPendingAttachments,
  mergePreviewUris,
  setPendingAttachments,
  subscribePendingAttachments,
  updatePendingAttachment,
  type PendingAttachmentDraft,
} from "@/src/pending-attachments";

const KEY = "draft";

const draft = (
  overrides: Partial<PendingAttachmentDraft> = {},
): PendingAttachmentDraft => ({
  name: "a.jpg",
  content: [{ type: "image", image: "data:image/jpeg;base64,AAA" }],
  contentType: "image/jpeg",
  type: "image",
  previewUri: "file:///tmp/a.jpg",
  ...overrides,
});

beforeEach(() => {
  clearPendingAttachments(KEY);
});

describe("pending attachment store", () => {
  it("notifies subscribers and removes the chat bucket when emptied", () => {
    appendPendingAttachment(KEY, draft());
    const seen: number[] = [];
    const unsubscribe = subscribePendingAttachments(() => {
      seen.push(getPendingAttachments(KEY).length);
    });
    appendPendingAttachment(KEY, draft({ name: "b.jpg" }));
    updatePendingAttachment(KEY, "b.jpg", "image/jpeg", {
      status: "ready",
    });
    clearPendingAttachments(KEY);
    expect(seen).toEqual([2, 2, 0]);
    unsubscribe();
  });

  it("matches a draft by name when content types differ", () => {
    appendPendingAttachment(
      KEY,
      draft({ contentType: "image/jpg", status: "uploading" }),
    );
    expect(findPendingAttachment(KEY, "a.jpg", "image/jpeg")?.status).toBe(
      "uploading",
    );
    expect(findPendingAttachment(KEY, "missing.jpg")).toBeUndefined();
  });

  it("keeps preview and status across a content rewrite merge", () => {
    const previous = [draft({ status: "failed" })];
    const next = mergePreviewUris(previous, [
      draft({
        content: [{ type: "image", image: "https://example.com/a.jpg" }],
        previewUri: undefined,
        status: undefined,
      }),
    ]);
    expect(next).toHaveLength(1);
    expect(next[0]?.status).toBe("failed");
    expect(next[0]?.previewUri).toBe("file:///tmp/a.jpg");
  });

  it("updates upload status in place", () => {
    appendPendingAttachment(KEY, draft({ status: "uploading" }));
    updatePendingAttachment(KEY, "a.jpg", "image/jpeg", {
      status: "ready",
      content: [{ type: "image", image: "https://example.com/a.jpg" }],
    });
    expect(getPendingAttachments(KEY)[0]).toMatchObject({
      status: "ready",
      content: [{ type: "image", image: "https://example.com/a.jpg" }],
    });
  });

  it("empty set clears the bucket", () => {
    appendPendingAttachment(KEY, draft());
    setPendingAttachments(KEY, []);
    expect(getPendingAttachments(KEY)).toHaveLength(0);
  });
});
