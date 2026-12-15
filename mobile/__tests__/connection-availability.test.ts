import { canStartConnectionAuthorization } from "../../lib/connections/availability";
import { readResponseError } from "../../lib/connections/api-error";

test("Connect stays available for configured grants, including unknown status", () => {
  expect(canStartConnectionAuthorization("not-connected")).toBe(true);
  expect(canStartConnectionAuthorization("unknown")).toBe(true);
  expect(canStartConnectionAuthorization("unavailable")).toBe(false);
});

test("stale 409 responses surface the connector setup message", async () => {
  const response = new Response(
    JSON.stringify({ error: "A Figma connector has not been configured." }),
    { status: 409, headers: { "content-type": "application/json" } },
  );
  await expect(
    readResponseError(response, "Could not start authorization"),
  ).resolves.toBe("A Figma connector has not been configured.");
});
