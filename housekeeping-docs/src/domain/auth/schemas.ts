import { z } from "zod";
import { ROLES } from "./routing";

export const loginSchema = z.object({
  email: z.email({ error: "Email không hợp lệ." }),
  password: z.string().min(1, { error: "Vui lòng nhập mật khẩu." }),
});

export const createUserSchema = z
  .object({
    email: z.email({ error: "Email không hợp lệ." }).max(254, { error: "Email quá dài." }),
    fullName: z.string().trim().min(1, { error: "Vui lòng nhập họ tên." }).max(100, { error: "Họ tên quá dài." }),
    role: z.enum(ROLES as [string, ...string[]], { error: "Vai trò không hợp lệ." }),
    canAssign: z.boolean(),
    phone: z
      .string()
      .trim()
      .max(20, { error: "Số điện thoại quá dài." })
      .regex(/^[0-9+() .-]*$/, { error: "Số điện thoại chỉ gồm chữ số và + ( ) . -" }),
    password: z
      .string()
      .min(10, { error: "Mật khẩu phải có ít nhất 10 ký tự." })
      .max(72, { error: "Mật khẩu tối đa 72 ký tự." }),
  })
  .refine((v) => !v.canAssign || v.role === "receptionist", {
    error: "Quyền phân công chỉ áp dụng cho lễ tân.",
    path: ["canAssign"],
  });

export type CreateUserInput = z.infer<typeof createUserSchema>;
