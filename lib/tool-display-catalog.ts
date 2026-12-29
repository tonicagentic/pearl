/**
 * User-facing verbs and fallback labels for agent tools (web + mobile).
 */

export type ToolDisplayEntry = {
  readonly live: string;
  readonly settled: string;
  readonly infinitive: string;
  /** Chip when args are empty or opaque. */
  readonly defaultChip?: string;
  /** Mobile HITL / standalone card title. */
  readonly fallbackLabel: string;
};

export type VerbPair = Pick<ToolDisplayEntry, "live" | "settled" | "infinitive">;

function entry(
  live: string,
  settled: string,
  infinitive: string,
  fallbackLabel: string,
  defaultChip?: string,
): ToolDisplayEntry {
  return { live, settled, infinitive, fallbackLabel, defaultChip };
}

/** Overrides win over prefix inference. */
const EXPLICIT: Record<string, ToolDisplayEntry> = {
  read_file: entry("Reading", "Read", "read", "Read file"),
  read_attachment: entry("Reading", "Read", "read", "Read attachment"),
  glob: entry("Listing", "Listed", "list", "Find files"),
  grep: entry("Searching", "Searched", "search", "Search files"),
  bash: entry("Running", "Ran", "run", "Run command"),
  run_with_env: entry("Running", "Ran", "run", "Run with env"),
  edit_file: entry("Editing", "Edited", "edit", "Edit file"),
  write_file: entry("Writing", "Wrote", "write", "Write file"),
  generate_svg: entry("Writing", "Wrote", "write", "Generate SVG"),
  generate_image: entry("Generating", "Generated", "generate", "Generate image"),
  load_skill: entry("Loading", "Loaded", "load", "Skill"),
  web_search: entry("Searching", "Searched", "search", "Search the web"),
  web_fetch: entry("Opening", "Opened", "open", "Fetch page"),
  browser: entry("Browsing", "Browsed", "browse", "Browse the web"),
  desktop: entry("Opening", "Opened", "open", "Open desktop"),
  exa_agent_run: entry("Researching", "Researched", "research", "Research"),
  list_drive_files: entry("Searching", "Searched", "search", "Google Drive"),
  read_drive_file: entry("Reading", "Read", "read", "Drive file"),
  transcribe_drive_audio: entry(
    "Transcribing",
    "Transcribed",
    "transcribe",
    "Drive audio",
  ),
  search_gmail_threads: entry(
    "Checking",
    "Checked",
    "check",
    "Mail",
    "mail",
  ),
  get_gmail_thread: entry("Reading", "Read", "read", "Mail thread"),
  get_gmail_message: entry("Reading", "Read", "read", "Mail message"),
  get_gmail_mailbox_stats: entry(
    "Checking",
    "Checked",
    "check",
    "Unread mail",
    "unread",
  ),
  list_gmail_labels: entry("Checking", "Checked", "check", "Mail labels"),
  list_gmail_drafts: entry("Checking", "Checked", "check", "Drafts"),
  create_gmail_draft: entry("Creating", "Created", "create", "Mail draft"),
  send_gmail_message: entry("Sending", "Sent", "send", "Mail"),
  modify_gmail_threads: entry("Updating", "Updated", "update", "Mail"),
  scan_gmail_mailbox: entry("Scanning", "Scanned", "scan", "Mailbox"),
  list_mail_accounts: entry("Checking", "Checked", "check", "Mailboxes"),
  list_calendars: entry("Checking", "Checked", "check", "Calendars"),
  list_calendar_events: entry(
    "Checking",
    "Checked",
    "check",
    "Calendar",
    "calendar",
  ),
  get_calendar_event: entry("Reading", "Read", "read", "Calendar event"),
  create_calendar_event: entry(
    "Creating",
    "Created",
    "create",
    "Calendar event",
  ),
  list_apple_calendar_events: entry(
    "Checking",
    "Checked",
    "check",
    "Apple Calendar",
  ),
  create_apple_calendar_event: entry(
    "Adding",
    "Added",
    "add",
    "Apple Calendar",
  ),
  list_apple_reminders: entry(
    "Checking",
    "Checked",
    "check",
    "Apple Reminders",
  ),
  create_apple_reminder: entry("Adding", "Added", "add", "Apple Reminder"),
  complete_apple_reminder: entry("Updating", "Updated", "update", "Reminder"),
  search_apple_contacts: entry(
    "Searching",
    "Searched",
    "search",
    "Contacts",
  ),
  get_profile: entry("Loading", "Loaded", "load", "Profile", "profile"),
  update_profile: entry("Updating", "Updated", "update", "Profile"),
  list_capabilities: entry("Loading", "Loaded", "load", "Capabilities"),
  save_capability: entry("Saving", "Saved", "save", "Capability", "capability"),
  archive_capability: entry("Archiving", "Archived", "archive", "Capability", "capability"),
  profile__save_memory: entry(
    "Remembering",
    "Remembered",
    "remember",
    "Memory",
  ),
  profile__remove_memory: entry("Forgetting", "Forgot", "forget", "Memory"),
  profile__search_memory: entry("Recalling", "Recalled", "recall", "Memory"),
  file__save_memory: entry("Remembering", "Remembered", "remember", "Memory"),
  file__remove_memory: entry("Forgetting", "Forgot", "forget", "Memory"),
  add_agent_memory: entry("Remembering", "Remembered", "remember", "Memory"),
  remove_agent_memory: entry("Removing", "Removed", "remove", "Memory"),
  list_memories: entry("Reading", "Read", "read", "Memories"),
  update_memory: entry("Updating", "Updated", "update", "Memory"),
  get_weather: entry("Checking", "Checked", "check", "Weather", "weather"),
  deploy_vercel: entry("Deploying", "Deployed", "deploy", "Vercel", "Vercel"),
  create_deployment: entry("Deploying", "Deployed", "deploy", "Vercel", "Vercel"),
  deployment_logs: entry("Opening", "Opened", "open", "Deployment logs", "logs"),
  merge_pr: entry("Merging", "Merged", "merge", "Pull request"),
  preview_check: entry("Checking", "Checked", "check", "Preview", "preview"),
  publish_dev_server: entry(
    "Publishing",
    "Published",
    "publish",
    "Development preview",
  ),
  ensure_ship_access: entry("Checking", "Checked", "check", "Ship access"),
  build_run: entry("Starting", "Started", "start", "EAS build", "EAS build"),
  build_submit: entry("Submitting", "Submitted", "submit", "EAS submit", "EAS submit"),
  simulator_start: entry(
    "Starting",
    "Started",
    "start",
    "Expo simulator",
    "Expo simulator",
  ),
  pin_expo_preview: entry("Pinning", "Pinned", "pin", "Expo preview", "Expo preview"),
  list_expo_projects: entry("Listing", "Listed", "list", "Expo projects"),
  mac_list: entry("Listing", "Listed", "list", "Mac folder"),
  mac_search: entry("Searching", "Searched", "search", "Mac files"),
  mac_read: entry("Reading", "Read", "read", "Mac file"),
  mac_edit: entry("Editing", "Edited", "edit", "Mac file"),
  mac_write: entry("Writing", "Wrote", "write", "Mac file"),
  mac_files: entry("Organizing", "Organized", "organize", "Mac files"),
  mac_shell: entry("Running", "Ran", "run", "Mac command"),
  mac_computer: entry("Controlling", "Controlled", "control", "Mac app"),
  mac_wait: entry("Waiting", "Waited", "wait", "Mac operation"),
  repo_create: entry("Creating", "Created", "create", "Private repository"),
  repo_checkout: entry("Opening", "Opened", "open", "Repository"),
  repo_read: entry("Reading", "Read", "read", "Repository file"),
  repo_edit: entry("Editing", "Edited", "edit", "Repository file"),
  repo_shell: entry("Running", "Ran", "run", "Repository command"),
  repo_sync: entry("Syncing", "Synced", "sync", "Branch"),
  repo_push: entry("Pushing", "Pushed", "push", "Branch"),
  repo_draft_pr: entry("Opening", "Opened", "open", "Draft pull request"),
  repo_checks: entry("Checking", "Checked", "check", "Checks"),
  repo_inspect: entry("Inspecting", "Inspected", "inspect", "Repository"),
  report_handoff: entry("Preparing", "Prepared", "prepare", "Code summary"),
  search_github_repositories: entry(
    "Searching",
    "Searched",
    "search",
    "GitHub",
  ),
  get_github_file_contents: entry("Reading", "Read", "read", "GitHub file"),
  get_github_issue: entry("Reading", "Read", "read", "GitHub issue"),
  get_github_pull_request: entry("Reading", "Read", "read", "Pull request"),
  create_github_issue: entry("Creating", "Created", "create", "GitHub issue"),
  list_vercel_teams: entry("Checking", "Checked", "check", "Vercel teams"),
  list_vercel_projects: entry("Listing", "Listed", "list", "Vercel projects"),
  get_vercel_project: entry("Reading", "Read", "read", "Vercel project"),
  list_vercel_deployments: entry("Listing", "Listed", "list", "Deployments"),
  get_vercel_deployment: entry("Reading", "Read", "read", "Deployment"),
  list_vercel_project_domains: entry("Listing", "Listed", "list", "Domains"),
  search_wiki: entry("Searching", "Searched", "search", "Wiki"),
  read_wiki_page: entry("Reading", "Read", "read", "Wiki page"),
  write_wiki_page: entry("Saving", "Saved", "save", "Wiki page"),
  list_wiki_pages: entry("Listing", "Listed", "list", "Wiki pages"),
  list_goals: entry("Checking", "Checked", "check", "Goals"),
  create_goal: entry("Creating", "Created", "create", "Goal"),
  update_goal: entry("Updating", "Updated", "update", "Goal"),
  list_issues: entry("Checking", "Checked", "check", "Tasks"),
  create_issue: entry("Adding", "Added", "add", "Task"),
  resolve_issue: entry("Resolving", "Resolved", "resolve", "Task"),
  list_projects: entry("Listing", "Listed", "list", "Projects"),
  list_routines: entry("Reading", "Read", "read", "Routines"),
  read_routine: entry("Reading", "Read", "read", "Routine"),
  upsert_routine: entry("Saving", "Saved", "save", "Routine"),
  mark_routine_done: entry("Completing", "Completed", "complete", "Routine"),
  upsert_routine_template: entry("Saving", "Saved", "save", "Routine template"),
  list_responsibilities: entry("Reading", "Read", "read", "Routines"),
  read_responsibility: entry("Reading", "Read", "read", "Routine"),
  upsert_responsibility_routine: entry("Saving", "Saved", "save", "Routine"),
  mark_responsibility_routine_done: entry(
    "Completing",
    "Completed",
    "complete",
    "Routine",
  ),
  upsert_responsibility_template: entry(
    "Saving",
    "Saved",
    "save",
    "Routine template",
  ),
  search_flights: entry("Searching", "Searched", "search", "Flights"),
  search_hotels: entry("Searching", "Searched", "search", "Hotels"),
  search_places: entry("Searching", "Searched", "search", "Places"),
  search_shopping: entry("Searching", "Searched", "search", "Products"),
  send_notification: entry("Notifying", "Notified", "notify", "Notification"),
  task_cancel: entry("Cancelling", "Cancelled", "cancel", "Task"),
  todo: entry("Updating", "Updated", "update", "To-dos"),
  confirm_step: entry("Confirming", "Confirmed", "confirm", "Confirm step"),
  ask_question: entry("Asking", "Asked", "ask", "Question"),
  render_design: entry("Rendering", "Rendered", "render", "Design"),
  no_reply: entry("Finishing", "Finished", "finish", "No reply"),
  coder: entry("Coordinating", "Coordinated", "coordinate", "Coder"),
  researcher: entry("Coordinating", "Coordinated", "coordinate", "Researcher"),
  designer: entry("Coordinating", "Coordinated", "coordinate", "Designer"),
  editor: entry("Coordinating", "Coordinated", "coordinate", "Editor"),
  mail: entry("Coordinating", "Coordinated", "coordinate", "Mail specialist"),
  reviewer: entry("Coordinating", "Coordinated", "coordinate", "Reviewer"),
  updates: entry("Coordinating", "Coordinated", "coordinate", "Updates"),
  "list-builder": entry(
    "Coordinating",
    "Coordinated",
    "coordinate",
    "List builder",
  ),
  agent: entry("Coordinating", "Coordinated", "coordinate", "Agent"),
};

function titleWords(snake: string): string {
  return snake
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function inferToolDisplay(toolName: string): ToolDisplayEntry {
  const name = catalogLookupKey(toolName);
  if (name.startsWith("search_")) {
    const subject = titleWords(name.slice("search_".length));
    return entry("Searching", "Searched", "search", subject);
  }
  if (name.startsWith("list_")) {
    const subject = titleWords(name.slice("list_".length));
    return entry("Checking", "Checked", "check", subject);
  }
  if (name.startsWith("get_")) {
    const subject = titleWords(name.slice("get_".length));
    return entry("Reading", "Read", "read", subject);
  }
  if (name.startsWith("read_")) {
    const subject = titleWords(name.slice("read_".length));
    return entry("Reading", "Read", "read", subject);
  }
  if (name.startsWith("create_")) {
    const subject = titleWords(name.slice("create_".length));
    return entry("Creating", "Created", "create", subject);
  }
  if (name.startsWith("update_")) {
    const subject = titleWords(name.slice("update_".length));
    return entry("Updating", "Updated", "update", subject);
  }
  if (name.startsWith("delete_")) {
    const subject = titleWords(name.slice("delete_".length));
    return entry("Deleting", "Deleted", "delete", subject);
  }
  if (name.startsWith("upsert_")) {
    const subject = titleWords(name.slice("upsert_".length));
    return entry("Updating", "Updated", "update", subject);
  }
  if (name.startsWith("save_")) {
    const subject = titleWords(name.slice("save_".length));
    return entry("Saving", "Saved", "save", subject);
  }
  if (name.startsWith("write_")) {
    const subject = titleWords(name.slice("write_".length));
    return entry("Saving", "Saved", "save", subject);
  }
  if (name.startsWith("send_")) {
    const subject = titleWords(name.slice("send_".length));
    return entry("Sending", "Sent", "send", subject);
  }
  if (name.startsWith("mark_")) {
    const subject = titleWords(name.slice("mark_".length));
    return entry("Updating", "Updated", "update", subject);
  }
  if (name.startsWith("set_")) {
    const subject = titleWords(name.slice("set_".length));
    return entry("Updating", "Updated", "update", subject);
  }
  if (name.startsWith("complete_")) {
    const subject = titleWords(name.slice("complete_".length));
    return entry("Updating", "Updated", "update", subject);
  }
  if (name.startsWith("apply_")) {
    const subject = titleWords(name.slice("apply_".length));
    return entry("Applying", "Applied", "apply", subject);
  }
  if (name.startsWith("record_")) {
    const subject = titleWords(name.slice("record_".length));
    return entry("Recording", "Recorded", "record", subject);
  }
  if (name.startsWith("publish_")) {
    const subject = titleWords(name.slice("publish_".length));
    return entry("Publishing", "Published", "publish", subject);
  }
  if (name.startsWith("summarize_")) {
    const subject = titleWords(name.slice("summarize_".length));
    return entry("Summarizing", "Summarized", "summarize", subject);
  }
  if (name.startsWith("inspect_")) {
    const subject = titleWords(name.slice("inspect_".length));
    return entry("Inspecting", "Inspected", "inspect", subject);
  }
  if (name.startsWith("resolve_")) {
    const subject = titleWords(name.slice("resolve_".length));
    return entry("Resolving", "Resolved", "resolve", subject);
  }
  if (name.startsWith("restore_")) {
    const subject = titleWords(name.slice("restore_".length));
    return entry("Restoring", "Restored", "restore", subject);
  }
  if (name.startsWith("schedule_")) {
    const subject = titleWords(name.slice("schedule_".length));
    return entry("Scheduling", "Scheduled", "schedule", subject);
  }
  if (name.startsWith("archive_")) {
    const subject = titleWords(name.slice("archive_".length));
    return entry("Archiving", "Archived", "archive", subject);
  }
  if (name.startsWith("add_")) {
    const subject = titleWords(name.slice("add_".length));
    return entry("Adding", "Added", "add", subject);
  }
  if (name.startsWith("remove_")) {
    const subject = titleWords(name.slice("remove_".length));
    return entry("Removing", "Removed", "remove", subject);
  }
  if (name.startsWith("recategorize_")) {
    return entry("Updating", "Updated", "update", "Transactions");
  }
  const label = titleWords(name);
  return entry("Handling", "Handled", "handle", label);
}

/** Namespace-safe catalog key (`user-neon__run_sql` → `run_sql`, keep `profile__x`). */
export function catalogLookupKey(toolName: string): string {
  if (toolName.includes("__") && !toolName.startsWith("profile__") && !toolName.startsWith("file__")) {
    const suffix = toolName.split("__").pop();
    if (suffix) return suffix;
  }
  return toolName;
}

export function getToolDisplay(toolName: string): ToolDisplayEntry {
  const key = catalogLookupKey(toolName);
  return EXPLICIT[key] ?? EXPLICIT[toolName] ?? inferToolDisplay(toolName);
}

export function getVerbPair(toolName: string): VerbPair {
  const { live, settled, infinitive } = getToolDisplay(toolName);
  return { live, settled, infinitive };
}

export function getDefaultChip(toolName: string): string | undefined {
  return getToolDisplay(toolName).defaultChip;
}

export function getFallbackLabel(toolName: string): string {
  return getToolDisplay(toolName).fallbackLabel;
}

const GENERIC_VERBS = new Set(["Using", "Used"]);

/** Tools with no user-facing thinking chrome. */
export const TOOL_DISPLAY_OPT_OUT = new Set(["no_reply"]);

export function assertCatalogQuality(entry: ToolDisplayEntry): void {
  if (!entry.live || !entry.settled || !entry.infinitive || !entry.fallbackLabel) {
    throw new Error("Incomplete tool display entry");
  }
  if (GENERIC_VERBS.has(entry.live) || GENERIC_VERBS.has(entry.settled)) {
    throw new Error(`Generic verb in ${entry.live}/${entry.settled}`);
  }
}