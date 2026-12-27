import { defineDynamic } from "eve/tools";
import { noReply } from "eve/tools/no_reply";
import { allowsScheduledSilence } from "../lib/hosted-turn-finish.ts";

export default defineDynamic((ctx) => allowsScheduledSilence(ctx) ? noReply : null);
