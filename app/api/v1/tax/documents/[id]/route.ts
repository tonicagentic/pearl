import { documentMutation } from "@/lib/finance/tax/document-api";
import { reviewDocument } from "@/lib/finance/tax/document-service";

export const PATCH = documentMutation((id, body) => reviewDocument(id, body, "assign"));
export const DELETE = documentMutation((id, body) => reviewDocument(id, body, "reject"));
