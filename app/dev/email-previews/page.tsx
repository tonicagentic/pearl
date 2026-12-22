import { notFound } from "next/navigation";
import { EmailPreviewGallery } from "./email-preview-gallery";
import { getEmailPreviews } from "@/lib/email/templates";

export const metadata = {
  title: "Email previews · Pearl",
};

export default function EmailPreviewsPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <EmailPreviewGallery previews={getEmailPreviews()} />;
}
