import { defineDynamic, defineTool } from "eve/tools";
import { z } from "zod";

import { buildNotConnectedToolResult } from "@/lib/chat/connection-prompt";
import { listMailboxSummaries } from "@/lib/mail/accounts";
import { listMailRules } from "@/lib/mail/rules";
import { connectedToolExport } from "../lib/connected-tools.ts";
import { canAccessGmail } from "../lib/user-connection.ts";

const tool = defineTool({
  description: "List Gmail mailboxes, connection status and saved triage rules. Pass the chosen accountId to Gmail tools when there are several accounts.",
  inputSchema: z.object({}),
  async execute(_, ctx) {
    const principal = ctx.session.auth.current;
    if (!canAccessGmail(principal)) {
      return buildNotConnectedToolResult("gmail", "Sign in with a personal account and connect Gmail in Settings → Email.");
    }
    const [rows, rules] = await Promise.all([
      listMailboxSummaries(principal.principalId),
      listMailRules(principal.principalId),
    ]);
    const hasConnectedMailbox = rows.some((row) => row.status === "connected");
    const hasReconnectableMailbox = rows.some(
      (row) => row.status === "not-connected",
    );
    if (!hasConnectedMailbox && (rows.length === 0 || hasReconnectableMailbox)) {
      return {
        ...buildNotConnectedToolResult("gmail"),
        mailboxes: rows.map(
          ({ id, emailLabel, nickname, status, canModify, detail }) => ({
            accountId: id,
            email: emailLabel,
            nickname,
            status,
            canModify,
            detail,
          }),
        ),
      };
    }
    return {
      status: "ok",
      mailboxes: rows.map(({ id, emailLabel, nickname, status, canModify, detail }) => ({
        accountId: id, email: emailLabel, nickname, status, canModify, detail,
      })),
      rules: rules.slice(0, 50).map((rule) => ({
        id: rule.id,
        accountId: rule.mailAccountId,
        matchFrom: rule.matchFrom,
        matchList: rule.matchList,
        matchSubject: rule.matchSubject,
        action: rule.action,
        labelId: rule.labelId,
        labelName: rule.labelName,
      })),
      rulesTruncated: rules.length > 50,
    };
  },
});

export default defineDynamic(connectedToolExport("gmail", tool));
