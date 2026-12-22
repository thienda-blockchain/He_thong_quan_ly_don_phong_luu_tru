"use client";

import { useActionState } from "react";
import { createUserAction, type ActionState } from "./actions";

const field =
  "h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-base outline-none focus:border-slate-900";

export function CreateUserForm() {
  const [state, action, pending] = useActionState<ActionState, FormData>(createUserAction, {});
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Họ tên</span>
        <input name="fullName" required maxLength={100} className={field} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Email đăng nhập</span>
        <input name="email" type="email" required className={field} autoComplete="off" />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Vai trò</span>
        <select name="role" defaultValue="cleaner" className={field}>
          <option value="cleaner">Nhân viên vệ sinh</option>
          <option value="receptionist">Lễ tân</option>
          <option value="admin">Quản trị viên</option>
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Số điện thoại (tùy chọn)</span>
        <input name="phone" inputMode="tel" maxLength={20} className={field} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Mật khẩu tạm (≥ 10 ký tự)</span>
        <input name="password" type="password" required minLength={10} maxLength={72} className={field} autoComplete="new-password" />
      </label>
      <label className="flex items-center gap-2 self-end pb-2 text-sm">
        <input name="canAssign" type="checkbox" className="h-5 w-5" />
        Cho phép phân công/gửi lịch (chỉ áp dụng cho lễ tân)
      </label>
      <div className="sm:col-span-2">
        {state.error && (
          <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            ✕ {state.error}
          </p>
        )}
        {state.ok && (
          <p role="status" className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
            ✔ {state.message}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="h-12 rounded-lg bg-slate-900 px-6 font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Đang tạo…" : "Tạo tài khoản"}
        </button>
      </div>
    </form>
  );
}
