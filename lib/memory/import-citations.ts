// Browser only. Keep the index across shards, not the parsed conversations.
export type CitationGroup = {
  kind: "user_memory" | "general_memory";
  variants: string[];
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function firstString(...values: unknown[]) {
  return values.find((v): v is string => typeof v === "string" && !!v.trim())?.trim();
}

export async function readCitationGroups(files: Iterable<Pick<File, "text">>) {
  const groups = new Map<string, CitationGroup>();

  function collect(value: unknown, depth = 0) {
    if (depth > 12) return;
    if (Array.isArray(value)) {
      for (const item of value) collect(item, depth + 1);
      return;
    }
    if (!record(value) || value.deleted === true) return;
    // December 2026 exports wrap the citation. Its `type` is the generic
    // "conversation_context_citation"; only conversation_context_type
    // distinguishes a saved memory from a past conversation.
    if (value.conversation_context_type !== undefined &&
        value.conversation_context_type !== "user_memory" &&
        value.conversation_context_type !== "general_memory") return;
    const source = record(value.source) ? value.source : {};
    const metadata = record(value.metadata) ? value.metadata : {};
    const types = [
      value.conversation_context_type, value.type, value.source_type, value.citation_type, value.source,
      value.kind, value.memory_type, value.citation_source, source.type,
      source.source_type, metadata.type, metadata.source_type,
    ];
    if (types.includes("past_conversation")) return;
    const kind = types.find((t) => t === "user_memory" || t === "general_memory");
    if (!kind) {
      if (types.includes("memory")) return;
      for (const child of Object.values(value)) collect(child, depth + 1);
      return;
    }
    const text = firstString(
      value.snippet, source.snippet, metadata.snippet, value.citation_snippet,
      value.memory_text, value.text, source.text, metadata.text, value.content,
    );
    if (!text) return;
    const id = firstString(
      value.memory_id, value.user_memory_id, metadata.memory_id, metadata.user_memory_id,
      source.memory_id, source.user_memory_id, value.source_id, source.id, value.id,
    );
    if (kind === "user_memory" && !id) return;
    const key = kind === "user_memory" ? `saved:${id}` : `general:${text}`;
    const group = groups.get(key) ?? { kind, variants: [] as string[] };
    if (!group.variants.includes(text)) group.variants.push(text);
    groups.set(key, group);
  }

  // Only enter the citation envelope from metadata. Never search messages,
  // titles or content for text that looks like a memory.
  function inspect(metadata: unknown, depth = 0) {
    if (depth > 10 || !metadata || typeof metadata !== "object") return;
    if (record(metadata) && metadata.type === "conversation_context_citation_metadata") {
      collect(metadata);
      return;
    }
    for (const [key, value] of Object.entries(metadata)) {
      if (key === "conversation_context_citation_metadata") collect(value);
      else inspect(value, depth + 1);
    }
  }

  for (const file of files) {
    const json: unknown = JSON.parse(await file.text());
    const conversations = record(json) ? json.conversations : json;
    if (!Array.isArray(conversations)) throw new Error("Expected a conversation shard.");
    for (const chat of conversations) {
      if (!record(chat) || chat.is_do_not_remember === true) continue;
      collect(chat.conversation_context_citation_metadata);
      inspect(chat.metadata);
      if (!record(chat.mapping)) continue;
      for (const node of Object.values(chat.mapping)) {
        if (!record(node) || !record(node.message)) continue;
        collect(node.message.conversation_context_citation_metadata);
        inspect(node.message.metadata);
      }
    }
  }
  return [...groups.values()];
}
