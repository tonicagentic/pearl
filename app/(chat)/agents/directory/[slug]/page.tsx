import type { Metadata } from "next";
import { notFound } from "next/navigation";

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Agent" };
}

export default async function AgentDirectoryDetailPage() {
  notFound();
}
