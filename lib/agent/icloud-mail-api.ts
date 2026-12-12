import tls from "node:tls";

const IMAP_HOST = "imap.mail.me.com";
const IMAP_PORT = 993;

export type ICloudMailSummary = {
  readonly seq: number;
  readonly subject: string;
  readonly from: string;
  readonly date: string;
};

function imapQuote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Lightweight, strictly read-only IMAP over TLS client for iCloud Mail.
 * Opens `EXAMINE INBOX`, runs `SEARCH`, fetches headers for recent matches,
 * and logs out cleanly.
 */
export async function searchICloudMail(
  appleId: string,
  appPassword: string,
  options?: { readonly query?: string; readonly limit?: number },
): Promise<readonly ICloudMailSummary[]> {
  const limit = Math.min(Math.max(options?.limit ?? 10, 1), 25);
  const query = options?.query?.trim() ?? "";

  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: IMAP_HOST,
      port: IMAP_PORT,
      servername: IMAP_HOST,
      timeout: 15_000,
    });

    let buffer = "";
    let tagCounter = 1;
    let currentTag: string | null = null;
    let currentResolve: ((lines: string[]) => void) | null = null;
    let currentReject: ((err: Error) => void) | null = null;
    let currentLines: string[] = [];
    let greeted = false;
    let greetResolve: (() => void) | null = null;

    const cleanup = () => {
      socket.removeAllListeners();
      socket.destroy();
    };

    const fail = (err: Error) => {
      cleanup();
      reject(err);
    };

    socket.on("timeout", () => fail(new Error("iCloud Mail IMAP timed out.")));
    socket.on("error", (err) => fail(err));

    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      while (true) {
        const idx = buffer.indexOf("\r\n");
        if (idx === -1) break;
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);

        if (!greeted) {
          greeted = true;
          greetResolve?.();
          greetResolve = null;
          continue;
        }

        if (currentTag && line.startsWith(`${currentTag} `)) {
          const rest = line.slice(currentTag.length + 1);
          const res = currentResolve;
          const rej = currentReject;
          const lines = currentLines;
          currentTag = null;
          currentResolve = null;
          currentReject = null;
          currentLines = [];
          if (rest.startsWith("OK")) {
            res?.(lines);
          } else {
            rej?.(new Error(`IMAP error: ${rest}`));
          }
        } else {
          currentLines.push(line);
        }
      }
    });

    const waitGreeting = () =>
      new Promise<void>((res) => {
        if (greeted) res();
        else greetResolve = res;
      });

    const sendCommand = (cmd: string) =>
      new Promise<string[]>((res, rej) => {
        const tag = `A${String(tagCounter++).padStart(3, "0")}`;
        currentTag = tag;
        currentResolve = res;
        currentReject = rej;
        currentLines = [];
        socket.write(`${tag} ${cmd}\r\n`);
      });

    void (async () => {
      try {
        await waitGreeting();
        await sendCommand(`LOGIN ${imapQuote(appleId)} ${imapQuote(appPassword)}`);
        await sendCommand("EXAMINE INBOX");
        const searchCmd = query
          ? `SEARCH TEXT ${imapQuote(query)}`
          : "SEARCH ALL";
        const searchLines = await sendCommand(searchCmd);
        const searchLine = searchLines.find((l) => l.startsWith("* SEARCH"));
        const ids = searchLine
          ? searchLine
              .replace(/^\* SEARCH\s*/, "")
              .trim()
              .split(/\s+/)
              .map((n) => Number.parseInt(n, 10))
              .filter((n) => Number.isFinite(n) && n > 0)
          : [];

        const recent = ids.slice(-limit).reverse();
        const messages: ICloudMailSummary[] = [];

        if (recent.length > 0) {
          const seqSet = recent.join(",");
          const fetchLines = await sendCommand(
            `FETCH ${seqSet} (BODY.PEEK[HEADER.FIELDS (SUBJECT FROM DATE)])`,
          );
          let activeSeq = 0;
          let subject = "";
          let from = "";
          let date = "";
          const flush = () => {
            if (activeSeq > 0) {
              messages.push({
                seq: activeSeq,
                subject: subject || "(No subject)",
                from: from || "Unknown sender",
                date,
              });
            }
            activeSeq = 0;
            subject = "";
            from = "";
            date = "";
          };

          for (const line of fetchLines) {
            const match = line.match(/^\*\s+(\d+)\s+FETCH\b/i);
            if (match) {
              flush();
              activeSeq = Number.parseInt(match[1]!, 10);
              continue;
            }
            const lower = line.toLowerCase();
            if (lower.startsWith("subject:")) subject = line.slice(8).trim();
            else if (lower.startsWith("from:")) from = line.slice(5).trim();
            else if (lower.startsWith("date:")) date = line.slice(5).trim();
          }
          flush();
        }

        await sendCommand("LOGOUT").catch(() => {});
        cleanup();
        resolve(messages.reverse());
      } catch (err) {
        fail(err instanceof Error ? err : new Error("iCloud Mail IMAP failed."));
      }
    })();
  });
}
