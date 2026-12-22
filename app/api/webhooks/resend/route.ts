import { NextResponse } from "next/server";
import { Resend } from "resend";
import { handleResendSupportEvent } from "@/lib/email/support-webhook";

export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: "Resend webhook is not configured." },
      { status: 503 },
    );
  }

  const id = request.headers.get("svix-id");
  const timestamp = request.headers.get("svix-timestamp");
  const signature = request.headers.get("svix-signature");
  if (!id || !timestamp || !signature) {
    return NextResponse.json(
      { error: "Missing webhook signature." },
      { status: 400 },
    );
  }

  const payload = await request.text();
  let event;
  try {
    event = new Resend().webhooks.verify({
      payload,
      headers: { id, timestamp, signature },
      webhookSecret: secret,
    });
  } catch (error) {
    console.error("[resend/webhook] invalid signature", error);
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  try {
    const result = await handleResendSupportEvent(event);
    return NextResponse.json({ received: true, result });
  } catch (error) {
    console.error("[resend/webhook] handler failed", event.type, error);
    return NextResponse.json(
      { error: "Webhook handler failed." },
      { status: 500 },
    );
  }
}
