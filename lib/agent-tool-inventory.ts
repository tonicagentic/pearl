/**
 * Registered Pearl agent tool ids for display-catalog completeness tests.
 * Filename tools, multi-export object keys, delegation roles, and framework tools.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  assertCatalogQuality,
  getToolDisplay,
  TOOL_DISPLAY_OPT_OUT,
  type ToolDisplayEntry,
} from "./tool-display-catalog.ts";

const TOOLS_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../agent/tools",
);

const FRAMEWORK_TOOL_NAMES = [
  "ask_question",
  "bash",
  "build_run",
  "build_submit",
  "confirm_step",
  "create_deployment",
  "file__remove_memory",
  "file__save_memory",
  "glob",
  "grep",
  "load_skill",
  "profile__remove_memory",
  "profile__save_memory",
  "profile__search_memory",
  "simulator_start",
  "task_cancel",
  "todo",
  "web_fetch",
] as const;

const CODE_SHIPPING_TOOL_NAMES = [
  "deploy_vercel",
  "deployment_logs",
  "ensure_ship_access",
  "list_expo_projects",
  "merge_pr",
  "pin_expo_preview",
  "preview_check",
  "publish_dev_server",
  "run_with_env",
] as const;

const DELEGATION_TOOL_NAMES = [
  "agent",
  "coder",
  "designer",
  "editor",
  "list-builder",
  "mail",
  "researcher",
  "reviewer",
  "updates",
] as const;

const SINGLE_FILE_TOOLS = [
  "add_agent_memory",
  "add_update",
  "append_google_doc",
  "archive_capability",
  "browser",
  "complete_apple_reminder",
  "create_apple_calendar_event",
  "create_apple_reminder",
  "create_calendar_event",
  "create_gmail_draft",
  "create_goal",
  "create_google_doc",
  "create_google_slides",
  "create_issue",
  "create_typefully_draft",
  "delete_wiki_page",
  "desktop",
  "exa_agent_run",
  "generate_image",
  "generate_svg",
  "get_calendar_event",
  "get_gmail_mailbox_stats",
  "get_gmail_message",
  "get_gmail_thread",
  "inspect_figma_file",
  "list_app_store_apps",
  "list_apple_calendar_events",
  "list_apple_music_playlists",
  "list_apple_reminders",
  "list_calendars",
  "list_calendar_events",
  "list_docusign_envelopes",
  "list_drive_files",
  "list_gcp_projects",
  "list_goals",
  "list_issues",
  "list_luma_events",
  "list_luma_guests",
  "list_mail_accounts",
  "list_shopify_orders",
  "list_shopify_products",
  "list_testflight_builds",
  "list_typefully_drafts",
  "modify_gmail_threads",
  "open_document",
  "publish_eas_update",
  "read_attachment",
  "read_drive_file",
  "read_google_doc",
  "read_google_slides",
  "remove_agent_memory",
  "resolve_issue",
  "scan_gmail_mailbox",
  "search_apple_contacts",
  "search_apple_music",
  "search_gmail_threads",
  "search_google_contacts",
  "search_icloud_mail",
  "search_ticketmaster_events",
  "search_x",
  "send_gmail_message",
  "transcribe_drive_audio",
  "update_goal",
  "update_profile",
  "watch_release",
  "web_search",
] as const;

const MULTI_EXPORT_ONLY = [
  "apply_mail_batch",
  "apply_mail_preset",
  "create_github_issue",
  "get_github_file_contents",
  "get_github_issue",
  "get_github_pull_request",
  "get_schema",
  "list_gmail_drafts",
  "list_gmail_labels",
  "list_vercel_deployments",
  "list_vercel_project_domains",
  "list_vercel_projects",
  "list_vercel_teams",
  "propose_schema",
  "read_finance_chart_of_accounts",
  "recategorize_finance_transactions",
  "save_mail_rule",
  "search_github_repositories",
  "search_schemas",
  "update_finance_chart_of_accounts",
] as const;

function scanToolNamesFromSource(src: string): string[] {
  const found: string[] = [];
  for (const re of [
    /^\s{2}([a-z][a-z0-9_]+):\s+defineTool/gm,
    /^\s{2}([a-z][a-z0-9_]+):\s+guarded\(/gm,
    /^\s{2}([a-z][a-z0-9_]+):\s+defineWorkflowTool/gm,
  ]) {
    let match: RegExpExecArray | null;
    while ((match = re.exec(src)) !== null) {
      found.push(match[1]!);
    }
  }
  return found;
}

/** Sorted unique tool ids Pearl may surface in thread activity. */
export function listAgentToolNames(): readonly string[] {
  const names = new Set<string>([
    ...FRAMEWORK_TOOL_NAMES,
    ...CODE_SHIPPING_TOOL_NAMES,
    ...DELEGATION_TOOL_NAMES,
    ...SINGLE_FILE_TOOLS,
    ...MULTI_EXPORT_ONLY,
  ]);

  for (const file of fs.readdirSync(TOOLS_DIR)) {
    if (!file.endsWith(".ts")) continue;
    const base = file.slice(0, -".ts".length);
    const src = fs.readFileSync(path.join(TOOLS_DIR, file), "utf8");
    for (const key of scanToolNamesFromSource(src)) {
      names.add(key);
    }
    if (/export default defineTool\(\{/.test(src)) {
      names.add(base);
    }
    if (/export default defineWorkflowTool\(\{/.test(src)) {
      names.add(base);
    }
  }

  names.delete("code_shipping");
  names.add("mac_wait");
  return [...names].sort();
}

/** Precomputed catalog for tests and dev tooling (Node only). */
export function buildToolDisplayCatalog(): Record<string, ToolDisplayEntry> {
  const out: Record<string, ToolDisplayEntry> = {};
  for (const name of listAgentToolNames()) {
    if (TOOL_DISPLAY_OPT_OUT.has(name)) continue;
    out[name] = getToolDisplay(name);
    assertCatalogQuality(out[name]!);
  }
  return out;
}