import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6 py-10">
      <h1 className="mb-1 text-2xl font-bold">Quản lý dọn phòng</h1>
      <p className="mb-8 text-sm text-slate-600">Đăng nhập bằng tài khoản do quản trị viên cấp.</p>
      <LoginForm />
    </main>
  );
}
