import { documentMutation } from "@/lib/finance/tax/document-api";
import { commitDocument, reopenDocument } from "@/lib/finance/tax/document-commit";

export const POST = documentMutation(commitDocument);
export const DELETE = documentMutation(reopenDocument);
