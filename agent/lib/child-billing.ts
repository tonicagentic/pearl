import { defineHook } from "eve/hooks";
import gate from "../hooks/billing-gate.ts";
import billing from "../hooks/billing-usage.ts";

// Declared specialists don't inherit the parent's hooks. Bill their own
// model facts, not the parent's rollup or a guessed price for a provider's
// native search. Metered authored tools still record their own spend.
export default defineHook({
  events: {
    ...gate.events,
    "usage.recorded": billing.events["usage.recorded"],
  },
});
