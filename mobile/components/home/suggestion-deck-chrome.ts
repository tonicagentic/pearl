type Listener = () => void;

let expanded = false;
let collapseHandler: (() => void) | null = null;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeSuggestionDeckChrome(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSuggestionDeckExpanded(): boolean {
  return expanded;
}

export function setSuggestionDeckChrome(state: {
  readonly expanded: boolean;
  readonly collapse?: (() => void) | null;
}): void {
  expanded = state.expanded;
  if ("collapse" in state) {
    collapseHandler = state.collapse ?? null;
  }
  emit();
}

export function collapseSuggestionDeck(): void {
  collapseHandler?.();
}