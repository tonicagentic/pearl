// Timeout/retry taxonomy for every authored tool.
//
// eve does not retry tools itself and gives authored tools no retry-policy
// primitive (see node_modules/eve/docs/tools/overview.mdx: "Authored tools
// have no public terminal-error class or retry policy"). The framework does
// replay interrupted workflow steps, so each tool MUST declare whether its
// side effect is safe to retry, and non-idempotent tools must never be
// auto-retried without a status check. This table is that declaration, and
// tests/retry-taxonomy.test.ts enforces it against the real tool files.

export type RetryPolicy = {
  /**
   * true — replaying the operation cannot double the side effect (pure reads,
   * idempotency-keyed writes). false — a retry without a status check may
   * double the effect.
   */
  readonly idempotent: boolean;
  /** What failures may be retried automatically. */
  readonly retryOn: readonly ("network" | "5xx" | "timeout")[];
  /** Upper bound for automatic attempts (only meaningful when idempotent). */
  readonly maxAttempts: number;
  /** Why this policy holds — printed by failing tests. */
  readonly rationale: string;
};

const policy = (
  idempotent: boolean,
  retryOn: RetryPolicy["retryOn"],
  maxAttempts: number,
  rationale: string,
): RetryPolicy => ({ idempotent, retryOn, maxAttempts, rationale });

const read = policy(true, ["network", "timeout"], 2, "Read-only lookup, no external write.");
const write = policy(false, [], 1, "Requires a status check or re-read before repeating a mutation.");
const metered = policy(false, [], 1, "A second provider request could be billed twice.");

export const TOOL_RETRY_POLICIES: Readonly<Record<string, RetryPolicy>> = {
  list_projects: read,
  list_calendar_events: read,
  get_calendar_event: read,
  list_calendars: read,
  list_apple_calendar_events: read,
  list_apple_reminders: read,
  search_apple_contacts: read,
  get_spend_summary: read,
  list_finance_accounts: read,
  search_finance_transactions: read,
  read_finance_chart_of_accounts: read,
  update_finance_chart_of_accounts: policy(
    false,
    [],
    1,
    "Re-read chart rows before retrying to avoid double-writing account-structure changes.",
  ),
  recategorize_finance_transactions: policy(
    false,
    [],
    1,
    "Re-read each transaction status before retrying to avoid double recategorization writes.",
  ),
  mark_finance_transactions_reviewed: policy(
    false,
    [],
    1,
    "Re-read reviewed state before retrying to avoid double reconcile writes.",
  ),
  resolve_finance_duplicate_review: policy(
    false,
    [],
    1,
    "A replay can resolve the same duplicate twice; re-read review status first.",
  ),
  write_finance_chart_of_accounts: write,
  list_saved_browser_sites: read,
  write_finance_reconciliation: write,
  list_web_monitors: read,
  list_pearl_automations: read,
  search_outlook_mail: read,
  list_drive_files: read,
  read_drive_file: read,
  transcribe_drive_audio: read,
  read_file: read,
  search_slack_messages: read,
  github_reads: read,
  search_github_repositories: read,
  get_github_file_contents: read,
  get_github_issue: read,
  get_github_pull_request: read,
  gmail_lists: read,
  mail: metered,
  vercel_reads: read,
  list_vercel_teams: read,
  list_vercel_projects: read,
  get_vercel_project: read,
  list_vercel_deployments: read,
  get_vercel_deployment: read,
  list_vercel_project_domains: read,
  list_memories: read,
  profile_edits: write,
  update_memory: write,
  complete_apple_reminder: write,
  create_apple_calendar_event: write,
  create_apple_reminder: write,
  create_calendar_event: write,
  create_outlook_draft: write,
  create_feed_panel: write,
  update_feed_panel: write,
  delete_feed_panel: write,
  add_update: write,
  update_project: write,
  schedule_action_card: write,
  create_web_monitor: write,
  delete_web_monitor: write,
  create_pearl_automation: write,
  delete_pearl_automation: write,
  update_pearl_automation: write,
  set_pearl_automation_enabled: write,
  save_user_skill: write,
  desktop: write,
  no_reply: write,
  summarize_slack_channel: metered,
  search_flights: metered,
  search_hotels: metered,
  search_shopping: metered,
  search_places: metered,
  web_search: metered,
  profile__search_memory: read,
  profile__save_memory: write,
  profile__remove_memory: write,
  // Older sessions can still report the original file provider names.
  file__save_memory: policy(true, ["network", "timeout"], 2, "Framework memory write; identical saves are a documented no-op."),
  file__remove_memory: policy(true, ["network", "timeout"], 2, "Framework memory removal by stable index; idempotent."),
  // Reads and idempotency-keyed operations: safe to retry.
  get_weather: policy(true, ["network", "timeout"], 2, "Static read, no side effect."),
  read_attachment: policy(true, ["network", "timeout"], 2, "DB read, no side effect."),
  confirm_step: policy(
    true,
    ["timeout"],
    2,
    "Approval-gated echo with no side effect; an identical retry returns the same summary.",
  ),
  send_notification: policy(
    false,
    [],
    1,
    "External side effect; retries require a delivery status check via the execution ledger, never a blind re-send.",
  ),
  send_gmail_message: policy(
    false,
    [],
    1,
    "Sends real email after approval; a retry must status check the execution ledger first — never blind re-send.",
  ),
  list_mail_accounts: policy(
    true,
    ["network", "timeout"],
    2,
    "DB + Connect status read of Gmail mailboxes, no side effect.",
  ),
  list_google_accounts: policy(
    true,
    ["network", "timeout"],
    2,
    "DB + Connect status read of Google accounts, no side effect.",
  ),
  search_gmail_threads: policy(
    true,
    ["network", "timeout"],
    2,
    "Gmail API search/read, no mutating side effect.",
  ),
  scan_gmail_mailbox: policy(
    true,
    ["network", "timeout"],
    2,
    "Paginated Gmail API thread reads only; resumable via nextPageToken.",
  ),
  get_gmail_mailbox_stats: policy(
    true,
    ["network", "timeout"],
    2,
    "Gmail labels counters read, no mutating side effect.",
  ),
  get_gmail_message: policy(
    true,
    ["network", "timeout"],
    2,
    "Gmail API message read, no side effect.",
  ),
  get_gmail_thread: policy(
    true,
    ["network", "timeout"],
    2,
    "Gmail API thread read, no side effect.",
  ),
  list_gmail_labels: policy(
    true,
    ["network", "timeout"],
    2,
    "Gmail API labels list, no side effect.",
  ),
  list_gmail_drafts: policy(
    true,
    ["network", "timeout"],
    2,
    "Gmail API drafts list, no side effect.",
  ),
  create_gmail_draft: policy(
    false,
    [],
    1,
    "Creates a draft in the user's mailbox; a blind retry can double drafts — re-read the draft list first.",
  ),
  exa_agent_run: policy(
    false,
    [],
    1,
    "Starts a billed Exa agent run; the polling phase is idempotent but a replay of the start call would double-bill.",
  ),
  browser: policy(
    false,
    [],
    1,
    "Live browser actions (click, type, navigate) mutate page state; a blind retry can double-submit or click twice. Re-snapshot and decide again.",
  ),
  write_file: policy(
    false,
    [],
    1,
    "Sandbox file write is last-write-wins but can interleave with user edits; retried writes must re-read first.",
  ),
  edit_file: policy(
    false,
    [],
    1,
    "Span replacement is not safe to blind-retry: a re-run after a partial success could double-apply the edit; re-read the file and recompute the span.",
  ),
  // Content-agent tools (ported from eve-content-agent-template).
  lint_against_style: policy(
    true,
    ["network", "timeout"],
    2,
    "Pure read: skill reference file plus in-memory regex scan, no side effect.",
  ),
  get_writer_preferences: policy(
    true,
    ["network", "timeout"],
    2,
    "Blob read of the caller's own preferences, no side effect.",
  ),
  save_writer_preferences: policy(
    true,
    ["network", "timeout"],
    2,
    "Principal-scoped write is last-write-wins; an identical retry stores identical content.",
  ),
  generate_image: policy(
    false,
    [],
    1,
    "Starts a billed image generation and Blob upload; a blind retry would double the spend and the object — retry only after a status check.",
  ),
  generate_svg: policy(
    false,
    [],
    1,
    "Starts a billed Quiver Arrow text-to-SVG call and workspace write; a blind retry would double the spend and the file — retry only after a status check.",
  ),
  render_design: policy(
    false,
    [],
    1,
    "Spins up a Vercel Sandbox and uploads a PDF/SVG; a blind retry would double sandbox cost and Blob objects — retry only after checking the first result.",
  ),
  sync_turn_intent: policy(
    true,
    ["timeout"],
    2,
    "In-memory turn intent sync with no external side effect; identical retries are a no-op.",
  ),
  create_project: policy(
    false,
    [],
    1,
    "Creating twice would duplicate the project; a retry must re-read the project list first instead of blind-inserting.",
  ),
  list_project_files: policy(
    true,
    ["network", "timeout"],
    2,
    "DB + Blob index read of project files, no side effect.",
  ),
  read_project_file: policy(
    true,
    ["network", "timeout"],
    2,
    "Blob read of one project file, no side effect.",
  ),
  list_business_hubs: policy(
    true,
    ["network", "timeout"],
    2,
    "Businesses hub index read, no side effect.",
  ),
  read_business_hub: policy(
    true,
    ["network", "timeout"],
    2,
    "Businesses hub detail read, no side effect.",
  ),
  list_business_payees: read,
  list_1099_candidates: read,
  upsert_business_payee: write,
  list_business_obligations: policy(
    true,
    ["network", "timeout"],
    2,
    "Businesses obligations list/filter read, no side effect.",
  ),
  update_business_setup_item: policy(
    false,
    [],
    1,
    "Checklist mutation; blind retry can double-write state changes.",
  ),
  upsert_business_obligation: policy(
    false,
    [],
    1,
    "Creates/updates due records; blind retry can duplicate obligations.",
  ),
  create_task_from_obligation: policy(
    false,
    [],
    1,
    "Creates an issue and links it; re-read obligations and issues before retrying to avoid double tasks.",
  ),
  write_project_file: policy(
    true,
    ["network", "timeout"],
    2,
    "Project file upsert is last-write-wins by slug; an identical retry stores identical content.",
  ),
  // Personal Wiki (encrypted life/systems docs).
  list_routines: policy(
    true,
    ["network", "timeout"],
    2,
    "DB read of routines, no side effect.",
  ),
  read_routine: policy(
    true,
    ["network", "timeout"],
    2,
    "DB read of one routine or template, no side effect.",
  ),
  mark_routine_done: write,
  upsert_routine: write,
  upsert_routine_template: write,
  // Deprecated aliases retained for durable eve sessions.
  list_responsibilities: policy(true, ["network", "timeout"], 2, "DB read of routines, no side effect."),
  read_responsibility: policy(true, ["network", "timeout"], 2, "DB read of one routine or template, no side effect."),
  mark_responsibility_routine_done: write,
  upsert_responsibility_routine: write,
  upsert_responsibility_template: write,
  list_wiki_pages: policy(
    true,
    ["network", "timeout"],
    2,
    "DB read of wiki outline, no side effect.",
  ),
  read_wiki_page: policy(
    true,
    ["network", "timeout"],
    2,
    "Decrypt-and-read one wiki page, no side effect.",
  ),
  search_wiki: policy(
    true,
    ["network", "timeout"],
    2,
    "Decrypt-and-scan wiki search, no side effect.",
  ),
  write_wiki_page: policy(
    false,
    [],
    1,
    "Create/update can double pages or race versions; a retry must re-read the page first instead of blind-writing.",
  ),
  delete_wiki_page: policy(
    false,
    [],
    1,
    "Soft-delete is approval-gated; a retry must status check that the page is still live first — never blind-delete again.",
  ),
  builder: policy(
    false,
    [],
    1,
    "Subagent delegation spawns a durable child run; a replay would double the run — resume via status check instead.",
  ),
  editor: policy(
    false,
    [],
    1,
    "Subagent delegation spawns a durable child run; a replay would double the run — resume via status check instead.",
  ),
  list_assets: policy(
    true,
    ["network", "timeout"],
    2,
    "Blob listing read, no side effect.",
  ),
  list_artifacts: policy(
    true,
    ["network", "timeout"],
    2,
    "Principal-scoped Blob listing read, no side effect.",
  ),
  restore_artifact: policy(
    true,
    ["network", "timeout"],
    2,
    "Restores a stored artifact into the sandbox; the sandbox write is idempotent for identical content.",
  ),
  get_asset_info: policy(
    true,
    ["network", "timeout"],
    2,
    "Blob metadata read, no side effect.",
  ),
  download_asset: policy(
    true,
    ["network", "timeout"],
    2,
    "Blob content read (URL-restricted), no side effect.",
  ),
  open_document: read,
  // Issues (docs/issues-areas-plan.md).
  list_issues: policy(
    true,
    ["network", "timeout"],
    2,
    "DB read, no side effect.",
  ),
  create_issue: policy(
    false,
    [],
    1,
    "Capturing twice would duplicate the open loop; a retry must re-read the issue list first (status check) instead of blind-inserting.",
  ),
  resolve_issue: policy(
    false,
    [],
    1,
    "Resolution is approval-gated; a retried resolve must status check that the issue is still open first — never blind-settle again.",
  ),
  // Goals (project_goal rows on Pearl's Goals list).
  list_goals: policy(
    true,
    ["network", "timeout"],
    2,
    "DB read, no side effect.",
  ),
  create_goal: policy(
    false,
    [],
    1,
    "Creating twice would duplicate the Goals row; re-read the list before retrying.",
  ),
  update_goal: policy(
    false,
    [],
    1,
    "Update is approval-gated; a retry must re-read the goal first — never blind-patch again.",
  ),
  // Custom-agent local memories (per-agent facts, not global file memory).
  add_agent_memory: policy(
    false,
    [],
    1,
    "Inserts a new agent memory row; a retry must re-list first instead of blind-inserting a duplicate.",
  ),
  remove_agent_memory: policy(
    false,
    [],
    1,
    "Deletes by id; a retry must status-check existence first.",
  ),
  // User-scoped skills (settings + agent tools).
  list_skills: policy(
    true,
    ["network", "timeout"],
    2,
    "DB read of the caller's own skills, no side effect.",
  ),
  get_skill: policy(
    true,
    ["network", "timeout"],
    2,
    "DB read of one skill row, no side effect.",
  ),
  // Structured identity profile (Settings → Identity).
  get_profile: policy(
    true,
    ["network", "timeout"],
    2,
    "DB read of the caller's own identity profile, no side effect.",
  ),
  update_profile: policy(
    false,
    [],
    1,
    "Re-read Profile before any new edit; a changed prior value needs fresh approval.",
  ),
  // Marketable capabilities (skills/products/services the user can sell).
  list_capabilities: policy(
    true,
    ["network", "timeout"],
    2,
    "DB read of the caller's capability catalog, no side effect.",
  ),
  save_capability: policy(
    true,
    ["network", "timeout"],
    2,
    "Upsert by id or case-insensitive name; identical retries converge on the same row.",
  ),
  archive_capability: policy(
    true,
    ["network", "timeout"],
    2,
    "Idempotent status write to archived; a second archive is a no-op.",
  ),
  // Opt-in HITL question (eve ask_question). Parks; no durable write.
  ask_question: policy(
    true,
    ["timeout"],
    2,
    "Parks for a user answer with no side effect; an identical retry reopens the same question.",
  ),
  // Dynamic concept-schema tool map (search_schemas / get_schema / propose_schema).
  // File-level policy: reads are idempotent; propose_schema is approval-gated
  // and must status-check before any blind rewrite.
  schemas: policy(
    false,
    [],
    1,
    "propose_schema writes account definitions after approval; a retry must re-read the current schema first — never blind-overwrite again.",
  ),
  // Declared subagents (agent/subagents/<name>/): the delegation call itself
  // is a background task spawn.
  coder: policy(
    false,
    [],
    1,
    "Coder delegation opens a durable sandbox task; a replay would spawn a second coding run — continue with taskId instead.",
  ),
  reviewer: policy(
    false,
    [],
    1,
    "Subagent delegation spawns a durable child run; a replay would double the run — resume via status check instead.",
  ),
  researcher: policy(
    false,
    [],
    1,
    "Subagent delegation spawns a durable child run; a replay would double the run and the research spend — resume via status check instead.",
  ),
  designer: policy(
    false,
    [],
    1,
    "Designer delegation spawns a durable child run; a replay would double the design pass — continue with taskId instead.",
  ),
  "list-builder": policy(
    false,
    [],
    1,
    "List Builder delegation spawns a durable child run; a replay would double Exa spend — continue with taskId instead.",
  ),
  updates: policy(
    false,
    [],
    1,
    "Updates delegation spawns a durable briefing run; a replay would double search and connection reads — continue with taskId instead.",
  ),
  search_x: policy(
    true,
    ["network", "timeout"],
    2,
    "Exa-backed public X search; no mutating side effect.",
  ),
  mail_triage: policy(false, [], 1, "Bundle includes mailbox mutations; never replay a batch."),
  apply_mail_batch: policy(false, [], 1, "Re-read affected threads after a partial failure."),
  save_mail_rule: policy(false, [], 1, "A replay can create duplicate mail rules."),
  mac: policy(false, [], 1, "The Mac bundle includes writes, commands, and app control."),
  mac_list: read,
  mac_search: read,
  mac_read: read,
  mac_edit: write,
  mac_write: write,
  mac_files: write,
  mac_shell: policy(false, [], 1, "Commands may be non-idempotent."),
  mac_computer: policy(false, [], 1, "App actions may be non-idempotent."),
  mac_wait: policy(true, ["network", "timeout"], 2, "Waits for an existing operation."),
  repo: policy(false, [], 1, "The repo bundle includes writes and arbitrary build commands."),
  repo_create: policy(false, [], 1, "Check GitHub before creating another repository."),
  repo_checkout: policy(false, [], 1, "Check the sandbox before opening another checkout."),
  repo_read: policy(true, ["network", "timeout"], 2, "Read-only checkout file access."),
  repo_edit: policy(false, [], 1, "Check the current file before applying another edit."),
  repo_shell: policy(false, [], 1, "Commands may be non-idempotent."),
  repo_sync: policy(false, [], 1, "Inspect the checkout after a failed sync before merging again."),
  repo_push: policy(false, [], 1, "Verify the remote commit before retrying a push."),
  repo_draft_pr: policy(false, [], 1, "Check for an existing pull request before creating another."),
  code_shipping: policy(false, [], 1, "Shipping includes approved deployments and merge actions."),
  publish_dev_server: policy(false, [], 1, "A second server may conflict with the first."),
  ensure_ship_access: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Connect grant preflight; safe to retry after the user updates authorization.",
  ),
  deploy_vercel: policy(
    false,
    [],
    1,
    "Approval-gated deploy; a blind retry can create a second deployment — check the first URL first.",
  ),
  merge_pr: policy(
    false,
    [],
    1,
    "Approval-gated squash merge; never blind-retry — re-read PR state first.",
  ),
  pin_expo_preview: policy(
    false,
    [],
    1,
    "Re-read the Computer tab before replacing a newer preview URL.",
  ),
  list_expo_projects: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only catalog of the signed-in user's Expo accounts and projects.",
  ),
  run_with_env: policy(
    false,
    [],
    1,
    "Approval-gated command with injected secrets; a replay can double side effects.",
  ),
  preview_check: policy(
    true,
    ["network", "timeout"],
    2,
    "HTTP status / screenshot / recording read of a public URL, no mutating side effect.",
  ),
  report_handoff: policy(
    true,
    ["network", "timeout"],
    2,
    "Pure receipt publish for the parent task card; no side effect.",
  ),
  deployment_logs: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Vercel log fetch, no side effect.",
  ),
  // Phase 1 & 2 real-API connector tools.
  read_google_doc: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Google Docs fetch, no side effect.",
  ),
  create_google_doc: policy(
    false,
    [],
    1,
    "Creates a Google Doc after approval; a blind retry can double documents — re-read Drive first.",
  ),
  append_google_doc: policy(
    false,
    [],
    1,
    "Appends text to a Google Doc after approval; a blind retry can double text — re-read the document first.",
  ),
  read_google_slides: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Google Slides presentation read, no side effect.",
  ),
  create_google_slides: policy(
    false,
    [],
    1,
    "Creates a Google Slides deck after approval; a blind retry can double presentations — re-read Drive first.",
  ),
  search_google_contacts: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Google People API contact search, no side effect.",
  ),
  list_gcp_projects: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Google Cloud Resource Manager project list, no side effect.",
  ),
  read_gcp_logs: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Google Cloud Logging query, no side effect.",
  ),
  inspect_figma_file: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Figma file inspection, no side effect.",
  ),
  list_docusign_envelopes: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only DocuSign envelope status list, no side effect.",
  ),
  search_openalex_works: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only public OpenAlex scholarly search, no side effect.",
  ),
  list_typefully_drafts: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Typefully draft list, no side effect.",
  ),
  create_typefully_draft: policy(
    false,
    [],
    1,
    "Creates a Typefully draft after approval; a blind retry can double drafts — re-read the draft list first.",
  ),
  read_tax_workspace: read,
  write_tax_workspace: write,
  list_luma_events: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Luma calendar event list, no side effect.",
  ),
  list_luma_guests: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Luma guest list, no side effect.",
  ),
  list_app_store_apps: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only App Store Connect app catalog, no side effect.",
  ),
  list_testflight_builds: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only App Store Connect TestFlight build list, no side effect.",
  ),
  search_icloud_mail: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only iCloud Mail IMAP inbox search, no side effect.",
  ),
  modify_gmail_threads: write,
  list_shopify_orders: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Shopify Admin API orders list, no side effect.",
  ),
  list_shopify_products: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Shopify Admin API products list, no side effect.",
  ),
  search_ticketmaster_events: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Ticketmaster Discovery API event search, no side effect.",
  ),
  publish_eas_update: policy(
    false, [], 1,
    "Publishing an update can create a second group if it is repeated without checking the saved release.",
  ),
  watch_release: policy(
    true, ["network", "timeout"], 2,
    "Reads GitHub check status and does not merge or publish.",
  ),
  search_apple_music: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Apple Music catalog search, no side effect.",
  ),
  list_apple_music_playlists: policy(
    true,
    ["network", "timeout"],
    2,
    "Read-only Apple Music library playlist list, no side effect.",
  ),
};

export function policyFor(toolName: string): RetryPolicy | undefined {
  return TOOL_RETRY_POLICIES[toolName];
}

/** Whether an automatic retry without a status check is allowed. */
export function mayAutoRetry(toolName: string): boolean {
  return policyFor(toolName)?.idempotent === true;
}
