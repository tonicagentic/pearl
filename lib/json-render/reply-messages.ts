/** Stable reply strings for answer-card confirm buttons (email / calendar / booking). */

function buildEmailReplyMessage(prefix: string, props: {
  readonly to: string;
  readonly cc?: string | null;
  readonly bcc?: string | null;
  readonly subject: string;
  readonly body: string;
  readonly accountId?: string | null;
  readonly threadId?: string | null;
}): string {
  const payload = {
    to: props.to,
    ...(props.cc ? { cc: props.cc } : {}),
    ...(props.bcc ? { bcc: props.bcc } : {}),
    subject: props.subject,
    body: props.body,
    ...(props.accountId ? { accountId: props.accountId } : {}),
    ...(props.threadId ? { threadId: props.threadId } : {}),
  };
  return `${prefix}\n${JSON.stringify(payload, null, 2)}`;
}

export function emailDraftSaveMessage(props: {
  readonly to: string;
  readonly cc?: string | null;
  readonly bcc?: string | null;
  readonly subject: string;
  readonly body: string;
  readonly accountId?: string | null;
  readonly threadId?: string | null;
}): string {
  return buildEmailReplyMessage(
    "Save this email as a draft with create_gmail_draft using exactly this JSON:",
    props,
  );
}

export function emailDraftSendMessage(props: {
  readonly to: string;
  readonly cc?: string | null;
  readonly bcc?: string | null;
  readonly subject: string;
  readonly body: string;
  readonly accountId?: string | null;
  readonly threadId?: string | null;
}): string {
  return buildEmailReplyMessage(
    "Send this email with send_gmail_message using exactly this JSON:",
    props,
  );
}

export function emailBatchConfirmMessage(
  items: readonly {
    readonly accountId: string;
    readonly threadId: string;
    readonly action: "archive" | "unarchive" | "mark_read" | "mark_unread";
    readonly subject?: string | null;
    readonly from?: string | null;
  }[],
): string {
  const lines = items.map((item, index) => {
    const bits = [
      `${index + 1}. accountId=${item.accountId}`,
      `threadId=${item.threadId}`,
      `action=${item.action}`,
      item.subject ? `subject=${item.subject}` : null,
      item.from ? `from=${item.from}` : null,
    ];
    return bits.filter(Boolean).join("; ");
  });
  return ["Apply this mail batch with apply_mail_batch:", ...lines].join("\n");
}

export function emailPresetCleanupMessage(props: {
  readonly preset:
    | "archive_read_promotions"
    | "archive_read_forums"
    | "archive_read_social"
    | "mark_updates_read";
  readonly accountId?: string | null;
  readonly limit?: number | null;
}): string {
  const parts = [
    "Run this inbox cleanup preset with apply_mail_preset:",
    `preset=${props.preset}`,
    props.accountId ? `accountId=${props.accountId}` : null,
    props.limit != null ? `limit=${props.limit}` : null,
  ];
  return parts.filter(Boolean).join("\n");
}

export function emailMessageDraftReplyMessage(props: {
  readonly accountId?: string | null;
  readonly threadId: string;
  readonly messageId?: string | null;
  readonly from: string;
  readonly subject: string;
}): string {
  const parts = [
    "Draft a reply to this email with create_gmail_draft:",
    `threadId=${props.threadId}`,
    props.accountId ? `accountId=${props.accountId}` : null,
    props.messageId ? `messageId=${props.messageId}` : null,
    `from=${props.from}`,
    `subject=${props.subject}`,
  ];
  return parts.filter(Boolean).join("\n");
}

export function createEventConfirmMessage(props: {
  readonly title: string;
  readonly start: string;
  readonly end?: string | null;
  readonly location?: string | null;
  readonly calendarId?: string | null;
}): string {
  const parts = [
    "Add this event to my calendar:",
    `title=${props.title}`,
    `start=${props.start}`,
    props.end ? `end=${props.end}` : null,
    props.location ? `location=${props.location}` : null,
    props.calendarId ? `calendarId=${props.calendarId}` : null,
  ];
  return parts.filter(Boolean).join("\n");
}

export function createEventDiscardMessage(title: string): string {
  return `Discard creating the calendar event "${title}".`;
}

export function bookingConfirmMessage(props: {
  readonly restaurant?: string | null;
  readonly name?: string | null;
  readonly partySize: number;
  readonly date: string;
  readonly seating?: "indoor" | "patio" | null;
  readonly reminder?: boolean | null;
}): string {
  const parts = [
    "Confirm this table reservation:",
    props.restaurant ? `restaurant=${props.restaurant}` : null,
    props.name ? `name=${props.name}` : null,
    `partySize=${props.partySize}`,
    `date=${props.date}`,
    props.seating ? `seating=${props.seating}` : null,
    props.reminder != null ? `reminder=${props.reminder ? "yes" : "no"}` : null,
  ];
  return parts.filter(Boolean).join("\n");
}

export function bookingCancelMessage(restaurant: string | null | undefined): string {
  return restaurant
    ? `Cancel the table reservation at ${restaurant}.`
    : "Cancel this table reservation.";
}

export function goalDefinitionSaveMessage(props: {
  readonly title: string;
  readonly notes?: string | null;
  readonly targetDate?: string | null;
  readonly projectName?: string | null;
}): string {
  const parts = [
    "Save this goal with create_goal:",
    `title=${props.title}`,
    props.notes ? `notes=${props.notes}` : null,
    props.targetDate ? `targetDate=${props.targetDate}` : null,
    props.projectName ? `projectName=${props.projectName}` : null,
  ];
  return parts.filter(Boolean).join("\n");
}

export function goalDefinitionChangeMessage(title: string): string {
  return `Change something about the goal "${title}" before saving.`;
}

export function goalDefinitionDiscardMessage(title: string): string {
  return `Discard creating the goal "${title}".`;
}
