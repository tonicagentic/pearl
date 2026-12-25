import type { QueryClient } from "@tanstack/react-query";

import { isTransportFailure } from "../http";
import { queryKeys } from "../query-client";
import { postRoutines } from "../routines-client";
import { enqueueAction, registerAction } from "./actions";
import { hasStore, transaction } from "./store";

async function replayRoutineWrite(
  body: Record<string, unknown>,
  _id: string,
  client: QueryClient,
) {
  await postRoutines(body);
  await client.invalidateQueries({ queryKey: queryKeys.routines });
}

registerAction<Record<string, unknown>>("routines:write", replayRoutineWrite);
// Old app versions may have persisted these. Keep the alias until their queues drain.
registerAction<Record<string, unknown>>("responsibilities:write", replayRoutineWrite);

/** Online writes hit the API. Transport failures join the encrypted outbox. */
export async function saveRoutines(
  client: QueryClient,
  body: Record<string, unknown>,
  offline = false,
) {
  if (offline && hasStore()) {
    transaction(() => {
      enqueueAction("routines:write", "routines", body);
    });
    return { queued: true as const };
  }
  try {
    const result = await postRoutines(body);
    await client.invalidateQueries({ queryKey: queryKeys.routines });
    return { queued: false as const, result };
  } catch (error) {
    if (hasStore() && isTransportFailure(error)) {
      transaction(() => {
        enqueueAction("routines:write", "routines", body);
      });
      return { queued: true as const };
    }
    throw error;
  }
}
