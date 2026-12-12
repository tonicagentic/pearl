/**
 * Lightweight Google Workspace & Cloud REST helpers (Docs, Slides, Contacts,
 * Cloud Resource Manager + Cloud Logging) backed by per-user Vercel Connect tokens.
 */

async function googleJson<T>(
  url: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Google API request failed (${res.status}): ${text.slice(0, 300)}`,
    );
  }
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Google Docs
// ---------------------------------------------------------------------------

type DocsParagraphElement = {
  textRun?: { content?: string };
};

type DocsStructuralElement = {
  paragraph?: { elements?: DocsParagraphElement[] };
  table?: {
    tableRows?: {
      tableCells?: { content?: DocsStructuralElement[] }[];
    }[];
  };
  endIndex?: number;
};

type GoogleDocPayload = {
  documentId: string;
  title?: string;
  body?: { content?: DocsStructuralElement[] };
};

function extractDocText(elements: readonly DocsStructuralElement[] = []): string {
  const chunks: string[] = [];
  for (const el of elements) {
    if (el.paragraph?.elements) {
      for (const pe of el.paragraph.elements) {
        if (pe.textRun?.content) chunks.push(pe.textRun.content);
      }
    }
    if (el.table?.tableRows) {
      for (const row of el.table.tableRows) {
        const cells = (row.tableCells ?? []).map((cell) =>
          extractDocText(cell.content).trim(),
        );
        chunks.push(cells.join(" | ") + "\n");
      }
    }
  }
  return chunks.join("");
}

export async function readGoogleDoc(
  token: string,
  documentId: string,
): Promise<{
  readonly documentId: string;
  readonly title: string;
  readonly content: string;
  readonly url: string;
}> {
  const doc = await googleJson<GoogleDocPayload>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    token,
  );
  const content = extractDocText(doc.body?.content).slice(0, 30_000);
  return {
    documentId: doc.documentId,
    title: doc.title ?? "Untitled document",
    content,
    url: `https://docs.google.com/document/d/${doc.documentId}/edit`,
  };
}

export async function createGoogleDoc(
  token: string,
  args: { readonly title: string; readonly initialText?: string | null },
): Promise<{
  readonly documentId: string;
  readonly title: string;
  readonly url: string;
}> {
  const doc = await googleJson<GoogleDocPayload>(
    "https://docs.googleapis.com/v1/documents",
    token,
    {
      method: "POST",
      body: JSON.stringify({ title: args.title }),
    },
  );
  if (args.initialText?.trim()) {
    await googleJson(
      `https://docs.googleapis.com/v1/documents/${encodeURIComponent(doc.documentId)}:batchUpdate`,
      token,
      {
        method: "POST",
        body: JSON.stringify({
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: args.initialText,
              },
            },
          ],
        }),
      },
    );
  }
  return {
    documentId: doc.documentId,
    title: doc.title ?? args.title,
    url: `https://docs.google.com/document/d/${doc.documentId}/edit`,
  };
}

export async function appendGoogleDoc(
  token: string,
  args: { readonly documentId: string; readonly text: string },
): Promise<{ readonly documentId: string; readonly url: string }> {
  const doc = await googleJson<GoogleDocPayload>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(args.documentId)}`,
    token,
  );
  const elements = doc.body?.content ?? [];
  const lastEnd = elements[elements.length - 1]?.endIndex ?? 2;
  const insertIndex = Math.max(1, lastEnd - 1);
  await googleJson(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(args.documentId)}:batchUpdate`,
    token,
    {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            insertText: {
              location: { index: insertIndex },
              text: args.text.startsWith("\n") ? args.text : `\n${args.text}`,
            },
          },
        ],
      }),
    },
  );
  return {
    documentId: args.documentId,
    url: `https://docs.google.com/document/d/${args.documentId}/edit`,
  };
}

// ---------------------------------------------------------------------------
// Google Slides
// ---------------------------------------------------------------------------

type SlideTextElement = { textRun?: { content?: string } };
type SlidePageElement = {
  shape?: { text?: { textElements?: SlideTextElement[] } };
};
type SlidesPayload = {
  presentationId: string;
  title?: string;
  slides?: {
    objectId?: string;
    pageElements?: SlidePageElement[];
  }[];
};

export async function readGoogleSlides(
  token: string,
  presentationId: string,
): Promise<{
  readonly presentationId: string;
  readonly title: string;
  readonly slides: readonly { readonly index: number; readonly text: string }[];
  readonly url: string;
}> {
  const deck = await googleJson<SlidesPayload>(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}`,
    token,
  );
  const slides = (deck.slides ?? []).map((slide, idx) => {
    const parts: string[] = [];
    for (const el of slide.pageElements ?? []) {
      for (const te of el.shape?.text?.textElements ?? []) {
        if (te.textRun?.content) parts.push(te.textRun.content);
      }
    }
    return { index: idx + 1, text: parts.join("").trim() };
  });
  return {
    presentationId: deck.presentationId,
    title: deck.title ?? "Untitled presentation",
    slides,
    url: `https://docs.google.com/presentation/d/${deck.presentationId}/edit`,
  };
}

export async function createGoogleSlides(
  token: string,
  args: { readonly title: string },
): Promise<{
  readonly presentationId: string;
  readonly title: string;
  readonly url: string;
}> {
  const deck = await googleJson<SlidesPayload>(
    "https://slides.googleapis.com/v1/presentations",
    token,
    {
      method: "POST",
      body: JSON.stringify({ title: args.title }),
    },
  );
  return {
    presentationId: deck.presentationId,
    title: deck.title ?? args.title,
    url: `https://docs.google.com/presentation/d/${deck.presentationId}/edit`,
  };
}

// ---------------------------------------------------------------------------
// Google Contacts (People API)
// ---------------------------------------------------------------------------

type PersonPayload = {
  resourceName?: string;
  names?: { displayName?: string }[];
  emailAddresses?: { value?: string }[];
  phoneNumbers?: { value?: string }[];
  organizations?: { name?: string; title?: string }[];
};

export async function searchGoogleContacts(
  token: string,
  query: string,
  pageSize = 20,
): Promise<
  readonly {
    readonly resourceName: string;
    readonly name: string;
    readonly emails: readonly string[];
    readonly phones: readonly string[];
    readonly organization: string | null;
  }[]
> {
  const params = new URLSearchParams({
    query,
    readMask: "names,emailAddresses,phoneNumbers,organizations",
    pageSize: String(Math.min(30, Math.max(1, pageSize))),
  });
  const data = await googleJson<{
    results?: { person?: PersonPayload }[];
  }>(
    `https://people.googleapis.com/v1/people:searchContacts?${params.toString()}`,
    token,
  );
  return (data.results ?? [])
    .map((entry) => entry.person)
    .filter((p): p is PersonPayload => Boolean(p))
    .map((p) => {
      const org = p.organizations?.[0];
      return {
        resourceName: p.resourceName ?? "",
        name: p.names?.[0]?.displayName ?? "Unnamed contact",
        emails: (p.emailAddresses ?? [])
          .map((e) => e.value ?? "")
          .filter(Boolean),
        phones: (p.phoneNumbers ?? [])
          .map((ph) => ph.value ?? "")
          .filter(Boolean),
        organization: org?.name
          ? [org.title, org.name].filter(Boolean).join(" · ")
          : null,
      };
    });
}

// ---------------------------------------------------------------------------
// Google Cloud (Resource Manager + Cloud Logging)
// ---------------------------------------------------------------------------

export async function listGcpProjects(
  token: string,
  pageSize = 25,
): Promise<
  readonly {
    readonly projectId: string;
    readonly name: string;
    readonly state: string;
  }[]
> {
  const params = new URLSearchParams({
    pageSize: String(Math.min(50, Math.max(1, pageSize))),
  });
  const data = await googleJson<{
    projects?: {
      projectId?: string;
      displayName?: string;
      name?: string;
      state?: string;
    }[];
  }>(
    `https://cloudresourcemanager.googleapis.com/v3/projects:search?${params.toString()}`,
    token,
  );
  return (data.projects ?? []).map((p) => ({
    projectId: p.projectId ?? p.name ?? "",
    name: p.displayName ?? p.projectId ?? "Unnamed project",
    state: p.state ?? "ACTIVE",
  }));
}

export async function readGcpLogs(
  token: string,
  args: {
    readonly projectId: string;
    readonly filter?: string | null;
    readonly pageSize?: number | null;
  },
): Promise<
  readonly {
    readonly timestamp: string;
    readonly severity: string;
    readonly logName: string;
    readonly message: string;
  }[]
> {
  const data = await googleJson<{
    entries?: {
      timestamp?: string;
      severity?: string;
      logName?: string;
      textPayload?: string;
      jsonPayload?: Record<string, unknown>;
    }[];
  }>("https://logging.googleapis.com/v2/entries:list", token, {
    method: "POST",
    body: JSON.stringify({
      resourceNames: [`projects/${args.projectId}`],
      ...(args.filter?.trim() ? { filter: args.filter.trim() } : {}),
      orderBy: "timestamp desc",
      pageSize: Math.min(50, Math.max(1, args.pageSize ?? 20)),
    }),
  });
  return (data.entries ?? []).map((entry) => ({
    timestamp: entry.timestamp ?? "",
    severity: entry.severity ?? "DEFAULT",
    logName: entry.logName ?? "",
    message:
      entry.textPayload ??
      (entry.jsonPayload ? JSON.stringify(entry.jsonPayload).slice(0, 600) : ""),
  }));
}
