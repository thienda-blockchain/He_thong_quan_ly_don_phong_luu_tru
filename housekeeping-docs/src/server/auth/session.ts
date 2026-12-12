import { cache } from "react";
import { redirect } from "next/navigation";
import { z } from "zod";
import { canAccessPath, homePathForRole, ROLES, type Role } from "../../domain/auth/routing";
import { createClient } from "../../lib/supabase/server";

const profileRow = z.object({
  id: z.string(),
  full_name: z.string(),
  role: z.enum(ROLES as [Role, ...Role[]]),
  can_assign: z.boolean(),
  is_active: z.boolean(),
});

export type SessionProfile = { id: string; fullName: string; role: Role; canAssign: boolean };
export type SessionState =
  | { status: "anonymous" }
  | { status: "no_profile" }
  | { status: "inactive" }
  | { status: "ok"; profile: SessionProfile };

/** Xác thực với máy chủ Auth (getUser) rồi đọc hồ sơ qua RLS. Cache theo từng request. */
export const getSession = cache(async (): Promise<SessionState> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { status: "anonymous" };

  const { data: row, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name, role, can_assign, is_active")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError) throw new Error("Không đọc được hồ sơ người dùng.");
  if (!row) return { status: "no_profile" };

  const p = profileRow.parse(row);
  if (!p.is_active) return { status: "inactive" };
  return { status: "ok", profile: { id: p.id, fullName: p.full_name, role: p.role, canAssign: p.can_assign } };
});

/** Dùng ở layout/page/action: chưa đăng nhập ⇒ /login; không đủ quyền ⇒ về trang chính của vai trò. */
export async function requireAccess(pathname: string): Promise<SessionProfile> {
  const s = await getSession();
  if (s.status === "anonymous") redirect("/login");
  if (s.status !== "ok") redirect("/no-access");
  if (!canAccessPath(s.profile.role, pathname)) redirect(homePathForRole(s.profile.role));
  return s.profile;
}
