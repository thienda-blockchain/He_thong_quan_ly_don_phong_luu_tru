"use server";

import { redirect } from "next/navigation";
import { loginSchema } from "../../domain/auth/schemas";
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
  // Thông báo chung, không tiết lộ email có tồn tại hay không.
  if (error) return { error: "Email hoặc mật khẩu không đúng." };
  redirect("/");
}
