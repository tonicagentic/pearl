import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

export const signedIn = [{ pearlSessionCookie: [] }, { pearlBearer: [] }];
export const publicAccess = [];
export const json = (description, schema) => ({
  description,
  content: { "application/json": { schema } },
});
export const body = (schema, required = true) => ({
  required,
  content: { "application/json": { schema } },
});
export const text = (description, mediaType = "text/plain") => ({
  description,
  content: { [mediaType]: { schema: { type: "string" } } },
});
export const error = (description) => json(description, z.object({ error: z.string() }));
export const redirect = (description) => ({
  description,
  headers: { Location: { schema: { type: "string" } } },
});
export const id = z.string().min(1);
