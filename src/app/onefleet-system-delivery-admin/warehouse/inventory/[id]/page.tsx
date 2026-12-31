import { InventoryWorkspace } from "@/components/inventory/inventory-workspace";

export default async function InventoryDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const { id } = await params;
  const { edit } = await searchParams;
  return (
    <InventoryWorkspace
      mode="view"
      itemId={decodeURIComponent(id)}
      initialEdit={edit === "1" || edit === "true"}
    />
  );
}
