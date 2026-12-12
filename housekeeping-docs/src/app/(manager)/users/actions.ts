"use server";

import { revalidatePath } from "next/cache";
import { createUserSchema } from "../../../domain/auth/schemas";
import { createAdminClient } from "../../../lib/supabase/admin";
import { createClient } from "../../../lib/supabase/server";
import { getSession } from "../../../server/auth/session";

export type ActionState = { ok?: boolean; error?: string; message?: string };

async function requireAdmin() {
  const s = await getSession();
  return s.status === "ok" && s.profile.role === "admin" ? s.profile : null;
}

export async function createUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const me = await requireAdmin();
  if (!me) return { error: "Bạn không có quyền thực hiện thao tác này." };

  const parsed = createUserSchema.safeParse({
    email: String(formData.get("email") ?? "").trim().toLowerCase(),
    fullName: String(formData.get("fullName") ?? ""),
    role: String(formData.get("role") ?? ""),
    canAssign: formData.get("canAssign") === "on",
    phone: String(formData.get("phone") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };
  const input = parsed.data;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { error: "Máy chủ chưa được cấu hình khóa quản trị (SUPABASE_SERVICE_ROLE_KEY)." };
  }

  const created = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    const already = created.error?.code === "email_exists" || /already|registered/i.test(created.error?.message ?? "");
    return { error: already ? "Email này đã có tài khoản." : "Không tạo được tài khoản đăng nhập." };
  }
  const userId = created.data.user.id;

  // Ghi hồ sơ bằng quyền của admin đang đăng nhập (RLS + audit ghi đúng người thực hiện).
  const supabase = await createClient();
  const profileRes = await supabase.from("profiles").insert({
    id: userId,
    full_name: input.fullName,
    role: input.role,
    can_assign: input.canAssign,
    phone: input.phone || null,
  });
  let failed = Boolean(profileRes.error);
  if (!failed && input.role === "cleaner") {
    const staffRes = await supabase.from("staff").insert({ profile_id: userId, display_name: input.fullName });
    if (staffRes.error) {
      failed = true;
      await supabase.from("profiles").delete().eq("id", userId);
    }
  }
  if (failed) {
    console.error("createUser: ghi hồ sơ thất bại", profileRes.error?.code);
    const del = await admin.auth.admin.deleteUser(userId);
    return {
      error: del.error
        ? "Tạo hồ sơ thất bại và chưa gỡ được tài khoản đăng nhập; hãy xóa thủ công trong Supabase → Authentication."
        : "Không tạo được hồ sơ người dùng. Chưa có gì được lưu.",
    };
  }

  revalidatePath("/users");
  return { ok: true, message: `Đã tạo tài khoản ${input.email}.` };
}

export async function setUserActiveAction(formData: FormData): Promise<void> {
  const me = await requireAdmin();
  if (!me) return;
  const id = String(formData.get("id") ?? "");
  const active = formData.get("active") === "true";
  if (!/^[0-9a-f-]{36}$/i.test(id) || id === me.id) return; // không tự khóa chính mình

  const supabase = await createClient();
  await supabase.from("profiles").update({ is_active: active }).eq("id", id);
  await supabase.from("staff").update({ is_active: active }).eq("profile_id", id);
  revalidatePath("/users");
}
