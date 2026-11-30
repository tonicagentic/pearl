import type { ChatBinding } from "./binding";

/** Chain async work on the binding persist queue; failures do not stall later saves. */
export function enqueueOnBinding(
  binding: ChatBinding,
  work: () => Promise<void>,
): void {
  binding.queue = binding.queue.then(work).catch(() => undefined);
}