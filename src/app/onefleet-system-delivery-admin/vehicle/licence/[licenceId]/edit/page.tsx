import RecordEditor from "../../../RecordEditor";
export default async function Page({
  params,
}: {
  params: Promise<{ licenceId: string }>;
}) {
  return <RecordEditor kind="licence" id={(await params).licenceId} />;
}
