import { defineHook } from "eve/hooks";
import billing from "../../../lib/child-billing.ts";
import sandbox from "../../../hooks/billing-sandbox.ts";

export default defineHook({ events: { ...billing.events, ...sandbox.events } });
