import { redirect } from "next/navigation";

export const instant = false;

export default async function MoneyEntityDetailPage({
  params,
}: {
  readonly params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/businesses/${id}`);
}
