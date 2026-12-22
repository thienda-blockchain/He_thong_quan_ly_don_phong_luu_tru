import { redirect } from "next/navigation";
import { homePathForRole } from "../../domain/auth/routing";
import { getSession } from "../../server/auth/session";
import { signOut } from "../actions";

export default async function NoAccessPage() {
  const s = await getSession();
  if (s.status === "anonymous") redirect("/login");
  if (s.status === "ok") redirect(homePathForRole(s.profile.role));

  const message =
    s.status === "inactive"
      ? "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên."
      : "Tài khoản của bạn chưa được cấp quyền sử dụng hệ thống. Vui lòng liên hệ quản trị viên.";

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6 py-10">
      <h1 className="mb-3 text-xl font-bold">Chưa thể truy cập</h1>
      <p className="mb-6 text-slate-700">{message}</p>
      <form action={signOut}>
        <button type="submit" className="h-12 w-full rounded-lg border border-slate-300 bg-white font-semibold">
          Đăng xuất
        </button>
      </form>
    </main>
  );
}
