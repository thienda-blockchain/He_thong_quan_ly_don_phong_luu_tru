import { createAdminClient } from "../../../lib/supabase/admin";
import { createClient } from "../../../lib/supabase/server";
import { requireAccess } from "../../../server/auth/session";
import { CreateUserForm } from "./create-user-form";
import { setUserActiveAction } from "./actions";

const ROLE_LABEL: Record<string, string> = {
  admin: "Quản trị viên",
  receptionist: "Lễ tân",
  cleaner: "Nhân viên vệ sinh",
};

async function loadEmails(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const { data } = await createAdminClient().auth.admin.listUsers({ page: 1, perPage: 200 });
    data?.users.forEach((u) => u.email && map.set(u.id, u.email));
  } catch {
    // Thiếu khóa quản trị: vẫn hiển thị danh sách, chỉ không có cột email.
  }
  return map;
}

export default async function UsersPage() {
  const me = await requireAccess("/users");
  const supabase = await createClient();
  const [{ data: profiles, error }, emails] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, role, can_assign, is_active, phone")
      .order("created_at", { ascending: true }),
    loadEmails(),
  ]);
  if (error) throw new Error("Không đọc được danh sách người dùng.");

  return (
    <div className="space-y-10">
      <section>
        <h1 className="mb-4 text-2xl font-bold">Người dùng</h1>
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {(profiles ?? []).map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">
                  {p.full_name}{" "}
                  <span
                    className={`ml-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                      p.is_active ? "bg-green-100 text-green-800" : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {p.is_active ? "✔ Hoạt động" : "⊘ Đã khóa"}
                  </span>
                </p>
                <p className="truncate text-sm text-slate-600">
                  {ROLE_LABEL[p.role] ?? p.role}
                  {p.role === "receptionist" && p.can_assign ? " · được phân công" : ""}
                  {emails.get(p.id) ? ` · ${emails.get(p.id)}` : ""}
                  {p.phone ? ` · ${p.phone}` : ""}
                </p>
              </div>
              {p.id !== me.id && (
                <form action={setUserActiveAction}>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="active" value={String(!p.is_active)} />
                  <button type="submit" className="h-11 rounded-lg border border-slate-300 px-4 text-sm font-medium">
                    {p.is_active ? "Khóa" : "Mở khóa"}
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="mb-4 text-xl font-bold">Tạo tài khoản mới</h2>
        <CreateUserForm />
      </section>
    </div>
  );
}
