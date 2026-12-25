/** @deprecated Import canonical routine symbols from `routines-client`. */
export {
  applyTemplate,
  fetchChecklist,
  fetchRoutines as fetchResponsibilities,
  postRoutines as postResponsibilities,
  setChecklistItem,
} from "./routines-client";
export type {
  ChecklistItemDto,
  RoutineAreaDto as ResponsibilityAreaDto,
  RoutineDto,
  RoutinesDto as ResponsibilitiesDto,
  TemplateDto,
} from "./routines-client";
