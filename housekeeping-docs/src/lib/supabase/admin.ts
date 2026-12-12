import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv, serviceRoleKey } from "../env";

/**
 * Client service-role: BỎ QUA RLS. Chỉ dùng ở server cho việc bắt buộc (vd tạo tài khoản đăng nhập).
 * Luôn kiểm tra quyền người gọi TRƯỚC khi dùng.
 */
export function createAdminClient() {
  return createClient(publicEnv().url, serviceRoleKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
