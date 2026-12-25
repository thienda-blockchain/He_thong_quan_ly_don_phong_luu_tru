"use server";

import { redirect } from "next/navigation";
import { loginSchema } from "../../domain/auth/schemas";
import { signInErrorMessage } from "../../domain/auth/signin-errors";
import { createClient } from "../../lib/supabase/server";

export type LoginState = { error?: string };

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: String(formData.get("email") ?? "").trim(),
    password: String(formData.get("password") ?? ""),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Ghi mã lỗi thật vào log máy chủ (không ghi email/mật khẩu).
    console.error("[login] đăng nhập thất bại:", { code: error.code, status: error.status, name: error.name });
    return { error: signInErrorMessage(error, process.env.NODE_ENV !== "production") };
  }
  redirect("/");
}
