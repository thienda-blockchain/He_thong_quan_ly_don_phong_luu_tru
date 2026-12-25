/** Chuyển lỗi đăng nhập của Supabase thành thông báo cho người dùng (không lộ chi tiết khi chạy thật). */
export interface SignInErrorLike {
  code?: string | undefined;
  status?: number | undefined;
  name?: string | undefined;
}

export function signInErrorMessage(error: SignInErrorLike, isDev: boolean): string {
  const detail = isDev ? ` [mã: ${error.code ?? error.name ?? "?"}, HTTP: ${error.status ?? "?"}]` : "";

  // Sai email hoặc sai mật khẩu (Supabase trả cùng một mã, không lộ email có tồn tại hay không).
  if (error.code === "invalid_credentials") return "Email hoặc mật khẩu không đúng.";

  if (error.code === "email_not_confirmed") {
    return "Tài khoản chưa được xác nhận email. Vui lòng liên hệ quản trị viên." + detail;
  }
  if (error.code === "over_request_rate_limit" || error.status === 429) {
    return "Thử đăng nhập quá nhiều lần. Vui lòng đợi ít phút rồi thử lại." + detail;
  }
  if (error.code === "user_banned") return "Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên." + detail;

  // Lỗi cấu hình khóa/URL hoặc mạng: không phải lỗi của người dùng.
  if (error.status === 401 || error.status === 403 || error.code === "invalid_api_key" || error.code === "bad_jwt") {
    return "Cấu hình kết nối Supabase không đúng (khóa API). Vui lòng liên hệ quản trị viên." + detail;
  }
  if (error.status === 0 || error.status === undefined || (error.status ?? 0) >= 500 || error.name === "AuthRetryableFetchError") {
    return "Không kết nối được tới máy chủ đăng nhập. Kiểm tra mạng và cấu hình." + detail;
  }
  return "Không thể đăng nhập lúc này. Vui lòng thử lại hoặc liên hệ quản trị viên." + detail;
}
