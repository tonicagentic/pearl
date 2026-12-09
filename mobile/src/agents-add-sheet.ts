/** Lets Agents chrome / FAB open the create sheet owned by AgentsHubBody. */

let opener: (() => void) | null = null;

export function registerAgentsAddSheetOpener(fn: (() => void) | null): void {
  opener = fn;
}

export function openAgentsAddSheet(): void {
  opener?.();
}
