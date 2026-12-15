import type { QueryClient } from "@tanstack/react-query";

import { isTransportFailure } from "../http";
import { queryKeys } from "../query-client";
import { postResponsibilities } from "../responsibilities-client";
import { enqueueAction, registerAction } from "./actions";
import { hasStore, transaction } from "./store";

registerAction<Record<string, unknown>>("responsibilities:write", async (body, _id, client) => {
  await postResponsibilities(body);
  await client.invalidateQueries({ queryKey: queryKeys.responsibilities });
});

/** Online writes hit the API. A dropped connection is queued with the other offline actions. */
export async function saveResponsibilities(
  client: QueryClient,
  body: Record<string, unknown>,
  offline = false,
) {
  if (offline && hasStore()) {
    transaction(() => {
      enqueueAction("responsibilities:write", "responsibilities", body);
    });
    return { queued: true as const };
  }
  try {
    const result = await postResponsibilities(body);
    await client.invalidateQueries({ queryKey: queryKeys.responsibilities });
    return { queued: false as const, result };
  } catch (error) {
    if (hasStore() && isTransportFailure(error)) {
      transaction(() => {
        enqueueAction("responsibilities:write", "responsibilities", body);
      });
      return { queued: true as const };
    }
    throw error;
  }
}
