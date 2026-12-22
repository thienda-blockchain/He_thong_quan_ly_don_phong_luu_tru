import { requireAccess } from "../../../server/auth/session";

export default async function DashboardPage() {
  const me = await requireAccess("/dashboard");
  return (
    <section>
      <h1 className="mb-2 text-2xl font-bold">Xin chào, {me.fullName}</h1>
      <p className="text-slate-600">
        Dashboard chưa có dữ liệu: booking, lịch dọn và phân công sẽ được bổ sung ở các giai đoạn tiếp theo.
      </p>
    </section>
  );
}
