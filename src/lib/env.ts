import { z } from "zod";

const publicSchema = z.object({
  url: z.url(),
  anonKey: z.string().min(20),
});

/** Biến công khai (được phép nằm ở trình duyệt). Phải tham chiếu tĩnh để Next nhúng giá trị. */
export function publicEnv() {
  const parsed = publicSchema.safeParse({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!parsed.success) {
    throw new Error(
      "Thiếu hoặc sai NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY. Xem .env.example.",
    );
  }
  return parsed.data;
}

/** Chỉ dùng ở server. Tuyệt đối không có tiền tố NEXT_PUBLIC_. */
export function serviceRoleKey(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || key.length < 20) {
    throw new Error("Thiếu SUPABASE_SERVICE_ROLE_KEY (chỉ cấu hình ở server).");
  }
  return key;
}
