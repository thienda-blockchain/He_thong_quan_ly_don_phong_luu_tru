import { requireAccess } from "../../server/auth/session";
import { signOut } from "../actions";

export default async function CleanerLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAccess("/today");
  return (
    <div className="mx-auto max-w-md px-4 pb-10">
      <header className="flex items-center justify-between py-3">
        <span className="font-semibold">{me.fullName}</span>
        <form action={signOut}>
          <button type="submit" className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium">
            Đăng xuất
          </button>
        </form>
      </header>
      <main>{children}</main>
    </div>
  );
}
