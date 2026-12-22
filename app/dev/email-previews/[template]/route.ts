import { getEmailPreviews } from "@/lib/email/templates";

export async function GET(
  request: Request,
  context: { params: Promise<{ template: string }> },
) {
  if (process.env.NODE_ENV === "production") {
    return new Response("Not found", { status: 404 });
  }
  const { template } = await context.params;
  const preview = getEmailPreviews().find(
    (candidate) => candidate.email.id === template,
  );
  if (!preview) return new Response("Unknown template", { status: 404 });

  const format = new URL(request.url).searchParams.get("format");
  const body =
    format === "text"
      ? preview.email.text
      : preview.email.html.replace(
          "https://pearl.diy/pearl-email-lockup.png",
          "/pearl-email-lockup.png",
        );
  return new Response(body, {
      headers: {
        "Content-Type":
          format === "text"
            ? "text/plain; charset=utf-8"
            : "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
}
