import type { LucideIcon } from "@/components/ui/icons";
import { inlineCodeToolName } from "../../../../lib/chat/inline-code-result";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BanIcon,
  BellIcon,
  BookUserIcon,
  BrainIcon,
  CircleCheckBigIcon,
  ClipboardCheckIcon,
  CloudSunIcon,
  ComputerIcon,
  DownloadIcon,
  EraserIcon,
  FilePenIcon,
  FilePenLineIcon,
  FileTextIcon,
  FolderSearchIcon,
  GlobeIcon,
  ImageIcon,
  InfoIcon,
  LayoutGridIcon,
  ListChecksIcon,
  ListPlusIcon,
  ListTodoIcon,
  PaperclipIcon,
  SaveIcon,
  ScanSearchIcon,
  SearchIcon,
  SparklesIcon,
  SpellCheckIcon,
  TerminalIcon,
  TextSearchIcon,
  Trash2Icon,
  UploadIcon,
  WrenchIcon,
} from "@/components/ui/icons";

export type ToolPresentation = {
  /** Short human label for headers and chips. */
  readonly label: string;
  readonly icon: LucideIcon;
};

const TOOL_PRESENTATION: Record<string, ToolPresentation> = {
  confirm_step: { label: "Confirm step", icon: ClipboardCheckIcon },
  write_file: { label: "Write file", icon: FilePenIcon },
  edit_file: { label: "Edit file", icon: FilePenLineIcon },
  read_file: { label: "Read file", icon: FileTextIcon },
  generate_image: { label: "Generate image", icon: ImageIcon },
  generate_svg: { label: "Generate SVG", icon: ImageIcon },
  bash: { label: "Run command", icon: TerminalIcon },
  web_search: { label: "Search the web", icon: SearchIcon },
  web_fetch: { label: "Fetch page", icon: GlobeIcon },
  browser: { label: "Browse the web", icon: GlobeIcon },
  desktop: { label: "Open desktop", icon: ComputerIcon },
  get_weather: { label: "Check weather", icon: CloudSunIcon },
  get_profile: { label: "Profile", icon: BookUserIcon },
  list_skills: { label: "List skills", icon: SparklesIcon },
  get_skill: { label: "Get skill", icon: SparklesIcon },
  create_skill: { label: "Create skill", icon: SparklesIcon },
  update_skill: { label: "Update skill", icon: SparklesIcon },
  delete_skill: { label: "Delete skill", icon: SparklesIcon },
  ask_question: { label: "Question", icon: ClipboardCheckIcon },
  search_schemas: { label: "Search schemas", icon: SearchIcon },
  get_schema: { label: "Get schema", icon: BookUserIcon },
  propose_schema: { label: "Propose schema", icon: SaveIcon },
  send_notification: { label: "Send notification", icon: BellIcon },
  create_issue: { label: "Create issue", icon: ListPlusIcon },
  list_issues: { label: "List issues", icon: ListTodoIcon },
  resolve_issue: { label: "Resolve issue", icon: CircleCheckBigIcon },
  create_goal: { label: "Create goal", icon: ListPlusIcon },
  list_goals: { label: "List goals", icon: ListTodoIcon },
  update_goal: { label: "Update goal", icon: CircleCheckBigIcon },
  read_attachment: { label: "Read attachment", icon: PaperclipIcon },
  exa_agent_run: { label: "Research", icon: ScanSearchIcon },
  list_artifacts: { label: "List artifacts", icon: ArchiveIcon },
  restore_artifact: { label: "Restore artifact", icon: ArchiveRestoreIcon },
  list_assets: { label: "List assets", icon: LayoutGridIcon },
  upload_asset: { label: "Upload asset", icon: UploadIcon },
  download_asset: { label: "Download asset", icon: DownloadIcon },
  delete_asset: { label: "Delete asset", icon: Trash2Icon },
  get_asset_info: { label: "Asset info", icon: InfoIcon },
  get_writer_preferences: { label: "Writer preferences", icon: BookUserIcon },
  save_writer_preferences: { label: "Save preferences", icon: SaveIcon },
  clear_writer_preferences: { label: "Clear preferences", icon: EraserIcon },
  lint_against_style: { label: "Lint style", icon: SpellCheckIcon },
  glob: { label: "Find files", icon: FolderSearchIcon },
  grep: { label: "Search files", icon: TextSearchIcon },
  todo: { label: "To-dos", icon: ListChecksIcon },
  task_cancel: { label: "Cancel task", icon: BanIcon },
  load_skill: { label: "Skill", icon: SparklesIcon },
  file__save_memory: { label: "Remember", icon: BrainIcon },
  file__remove_memory: { label: "Forget", icon: BrainIcon },
  list_capabilities: { label: "Capabilities", icon: SparklesIcon },
  save_capability: { label: "Save capability", icon: SaveIcon },
  archive_capability: { label: "Archive capability", icon: BanIcon },
  get_surface_rubric: { label: "Get rubric", icon: ClipboardCheckIcon },
  coder: { label: "Coder", icon: TerminalIcon },
  repo_create: { label: "Create private repository", icon: FolderSearchIcon },
  repo_checkout: { label: "Open repository", icon: FolderSearchIcon },
  repo_read: { label: "Read file", icon: TextSearchIcon },
  repo_edit: { label: "Edit file", icon: SaveIcon },
  repo_shell: { label: "Run command", icon: TerminalIcon },
  repo_push: { label: "Push branch", icon: UploadIcon },
  repo_draft_pr: { label: "Open draft pull request", icon: ClipboardCheckIcon },
  report_handoff: { label: "Code summary", icon: ClipboardCheckIcon },
  publish_dev_server: { label: "Development preview", icon: GlobeIcon },
  deploy_vercel: { label: "Deploy to Vercel", icon: UploadIcon },
  create_deployment: { label: "Deploy to Vercel", icon: UploadIcon },
  merge_pr: { label: "Merge pull request", icon: CircleCheckBigIcon },
  build_run: { label: "EAS build", icon: SparklesIcon },
  build_submit: { label: "EAS submit", icon: SparklesIcon },
  simulator_start: { label: "Expo simulator", icon: SparklesIcon },
  pin_expo_preview: { label: "Expo preview", icon: SparklesIcon },
  list_expo_projects: { label: "Expo projects", icon: SparklesIcon },
  run_with_env: { label: "Run with env", icon: WrenchIcon },
  preview_check: { label: "Check preview", icon: GlobeIcon },
  deployment_logs: { label: "Deployment logs", icon: TerminalIcon },
};

/** Turn `confirm_step` / `file__save_memory` into a readable fallback label. */
function humanizeToolName(toolName: string): string {
  const bare = toolName.includes("__")
    ? (toolName.split("__").pop() ?? toolName)
    : toolName;
  const spaced = bare.replace(/[_-]+/g, " ").trim();
  if (!spaced) return toolName;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Label + icon for a tool id; unknown tools get a humanized name and wrench. */
export function getToolPresentation(toolName: string): ToolPresentation {
  const known = TOOL_PRESENTATION[inlineCodeToolName(toolName) ?? toolName];
  if (known) return known;
  return { label: humanizeToolName(toolName), icon: WrenchIcon };
}
