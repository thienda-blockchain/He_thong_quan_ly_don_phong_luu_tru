import Link from "next/link";
import { requireAccess } from "../../server/auth/session";
import { canAccessPath } from "../../domain/auth/routing";
import { signOut } from "../actions";
import { SyncHealthBanner } from "../../components/sync/sync-health-banner";

const ROLE_LABEL = { admin: "Quản trị viên", receptionist: "Lễ tân", cleaner: "Nhân viên vệ sinh" } as const;

export default async function ManagerLayout({ children }: { children: React.ReactNode }) {
  const me = await requireAccess("/dashboard");
  const links = [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/bookings", label: "Booking" },
    { href: "/rooms", label: "Phòng" },
    { href: "/jobs", label: "Lịch dọn" },
    { href: "/feeds", label: "Đồng bộ Airbnb" },
    { href: "/users", label: "Người dùng" },
  ].filter((l) => canAccessPath(me.role, l.href));

  return (
    <div className="mx-auto max-w-5xl px-4 pb-10">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-200 py-3">
        <nav className="flex gap-4 text-sm font-medium">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="py-2">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span className="text-slate-600">
            {me.fullName} · {ROLE_LABEL[me.role]}
          </span>
          <form action={signOut}>
            <button type="submit" className="rounded-lg border border-slate-300 px-3 py-2 font-medium">
              Đăng xuất
            </button>
          </form>
        </div>
      </header>
      <main className="pt-6">
        <SyncHealthBanner isAdmin={me.role === "admin"} />
        {children}
      </main>
    </div>
  );
}
