// Công cụ chẩn đoán đăng nhập.
// Cách 1 (hỏi từng dòng):  node --env-file=.env.local scripts/check-login.mjs
// Cách 2 (truyền sẵn):     node --env-file=.env.local scripts/check-login.mjs "email" "matkhau"
// Chỉ in kết luận; KHÔNG in khóa API hay token đăng nhập.
import { createInterface } from "node:readline";
import { createClient } from "@supabase/supabase-js";

function ask(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const key = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim();
  if (!url || !key) {
    console.log("✕ .env.local đang thiếu NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_ANON_KEY (hoặc file chưa lưu / sai tên).");
    return;
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    console.log("✕ NEXT_PUBLIC_SUPABASE_URL không phải địa chỉ hợp lệ (phải dạng https://<mã>.supabase.co).");
    return;
  }
  console.log(`Project trong .env.local : ${parsed.host}`);
  const tail = parsed.pathname.replace(/\/+$/, "");
  if (tail) console.log(`✕ URL có phần đuôi thừa "${tail}". Chỉ được là https://${parsed.host} — hãy xóa phần đuôi.`);
  const kind = key.startsWith("sb_secret_")
    ? "SECRET — SAI! ô này phải chứa khóa publishable"
    : key.startsWith("sb_publishable_")
      ? "publishable (đúng)"
      : key.split(".").length === 3
        ? "dạng JWT cũ (anon hoặc service_role, không phân biệt được ở đây)"
        : "không nhận ra định dạng";
  console.log(`Loại khóa công khai      : ${kind}`);

  // Bước 1: kiểm tra địa chỉ + khóa, chưa cần đăng nhập.
  try {
    const r = await fetch(`${parsed.origin}/auth/v1/settings`, { headers: { apikey: key } });
    const note =
      r.status === 200 ? "✔ địa chỉ và khóa đều hợp lệ"
      : r.status === 404 ? "✕ địa chỉ project không tồn tại hoặc sai"
      : r.status === 401 || r.status === 403 ? "✕ khóa công khai sai hoặc không thuộc project này"
      : "(gợi ý, chưa kết luận)";
    console.log(`Kiểm tra kết nối         : HTTP ${r.status} ${note}`);
  } catch {
    console.log("✕ Không kết nối được tới địa chỉ này (sai tên miền hoặc mất mạng).");
    return;
  }

  // Bước 2: thử đăng nhập.
  const [argEmail, argPassword] = process.argv.slice(2);
  const email = (argEmail ?? (await ask("Email: "))).trim();
  const password = argPassword ?? (await ask("Mật khẩu (hiện trên màn hình; xong nhớ gõ cls): "));
  if (!email || !password) {
    console.log("✕ Chưa nhập email hoặc mật khẩu (đã bỏ qua bước đăng nhập).");
    return;
  }

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    console.log(`✕ Supabase từ chối đăng nhập: mã=${error.code ?? error.name}, HTTP=${error.status ?? "?"}`);
    console.log("  invalid_credentials = email/mật khẩu không khớp trong project NÀY.");
    console.log("  email_not_confirmed = chưa xác nhận email. HTTP 401 = sai khóa. HTTP 404 = sai địa chỉ project.");
    return;
  }
  console.log("✔ Đăng nhập Supabase THÀNH CÔNG: email + mật khẩu đúng, đúng project.");

  const { data: p, error: pe } = await supabase
    .from("profiles")
    .select("full_name, role, is_active")
    .eq("id", data.user.id)
    .maybeSingle();
  if (pe) console.log(`✕ Không đọc được bảng public.profiles (mã ${pe.code}). Migration có thể chưa chạy ở project này.`);
  else if (!p) console.log("✕ Đăng nhập được nhưng CHƯA có dòng trong public.profiles ⇒ cần chạy lệnh insert vào profiles.");
  else console.log(`✔ Hồ sơ: ${p.full_name} · vai trò=${p.role} · đang hoạt động=${p.is_active}`);
}

await main();
