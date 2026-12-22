import type { LucideIcon } from "@/components/ui/icons";
import { inlineCodeToolName } from "../../../../lib/chat/inline-code-result";
import { getFallbackLabel } from "../../../../lib/tool-display-catalog";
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

/** Icons for standalone / HITL tool cards. Labels come from the shared catalog. */
const TOOL_ICONS: Record<string, LucideIcon> = {
  confirm_step: ClipboardCheckIcon,
  write_file: FilePenIcon,
  edit_file: FilePenLineIcon,
  read_file: FileTextIcon,
  generate_image: ImageIcon,
  generate_svg: ImageIcon,
  bash: TerminalIcon,
  web_search: SearchIcon,
  web_fetch: GlobeIcon,
  browser: GlobeIcon,
  desktop: ComputerIcon,
  get_weather: CloudSunIcon,
  get_profile: BookUserIcon,
  list_skills: SparklesIcon,
  get_skill: SparklesIcon,
  ask_question: ClipboardCheckIcon,
  search_schemas: SearchIcon,
  get_schema: BookUserIcon,
  propose_schema: SaveIcon,
  send_notification: BellIcon,
  create_issue: ListPlusIcon,
  list_issues: ListTodoIcon,
  resolve_issue: CircleCheckBigIcon,
  create_goal: ListPlusIcon,
  list_goals: ListTodoIcon,
  update_goal: CircleCheckBigIcon,
  read_attachment: PaperclipIcon,
  exa_agent_run: ScanSearchIcon,
  list_artifacts: ArchiveIcon,
  restore_artifact: ArchiveRestoreIcon,
  list_assets: LayoutGridIcon,
  download_asset: DownloadIcon,
  get_asset_info: InfoIcon,
  get_writer_preferences: BookUserIcon,
  save_writer_preferences: SaveIcon,
  lint_against_style: SpellCheckIcon,
  glob: FolderSearchIcon,
  grep: TextSearchIcon,
  todo: ListChecksIcon,
  task_cancel: BanIcon,
  load_skill: SparklesIcon,
  file__save_memory: BrainIcon,
  file__remove_memory: BrainIcon,
  list_capabilities: SparklesIcon,
  save_capability: SaveIcon,
  archive_capability: BanIcon,
  coder: TerminalIcon,
  search_gmail_threads: SearchIcon,
  list_calendar_events: ListTodoIcon,
  read_drive_file: FileTextIcon,
};

/** Label + icon for a tool id; unknown tools use catalog copy and a wrench icon. */
export function getToolPresentation(toolName: string): ToolPresentation {
  const key = inlineCodeToolName(toolName) ?? toolName;
  const icon = TOOL_ICONS[key] ?? WrenchIcon;
  return { label: getFallbackLabel(key), icon };
}
