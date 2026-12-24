import RecordEditor from "../../../RecordEditor";
export default async function Page({
  params,
}: {
  params: Promise<{ insuranceId: string }>;
}) {
  return <RecordEditor kind="insurance" id={(await params).insuranceId} />;
}
