import { requireAccess } from "../../../server/auth/session";

export default async function TodayPage() {
  await requireAccess("/today");
  return (
    <section>
      <h1 className="mb-2 text-xl font-bold">Hôm nay</h1>
      <p className="text-slate-600">Chưa có việc nào được giao.</p>
    </section>
  );
}
