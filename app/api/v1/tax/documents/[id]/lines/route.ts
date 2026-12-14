import { documentMutation } from "@/lib/finance/tax/document-api";
import { reviewDocument } from "@/lib/finance/tax/document-service";

export const POST = documentMutation((id, body) => reviewDocument(id, body, "add"));
export const PATCH = documentMutation((id, body) => reviewDocument(id, body, "edit"));
