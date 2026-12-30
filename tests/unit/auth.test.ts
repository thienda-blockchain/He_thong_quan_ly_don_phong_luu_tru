import { describe, expect, it } from "vitest";
import { canAccessPath, homePathForRole } from "../../src/domain/auth/routing";
import { createUserSchema } from "../../src/domain/auth/schemas";

describe("phân quyền theo đường dẫn", () => {
  it("admin vào được dashboard và users, không vào today", () => {
    expect(canAccessPath("admin", "/dashboard")).toBe(true);
    expect(canAccessPath("admin", "/users")).toBe(true);
    expect(canAccessPath("admin", "/today")).toBe(false);
  });
  it("admin và lễ tân vào bookings, cleaner thì không", () => {
    expect(canAccessPath("admin", "/bookings")).toBe(true);
    expect(canAccessPath("receptionist", "/bookings/new")).toBe(true);
    expect(canAccessPath("cleaner", "/bookings")).toBe(false);
  });
  it("admin và lễ tân vào lịch dọn và trạng thái phòng, cleaner thì không", () => {
    for (const path of ["/jobs", "/rooms"]) {
      expect(canAccessPath("admin", path)).toBe(true);
      expect(canAccessPath("receptionist", path)).toBe(true);
      expect(canAccessPath("cleaner", path)).toBe(false);
    }
  });
  it("chỉ admin vào trang cấu hình đồng bộ Airbnb", () => {
    expect(canAccessPath("admin", "/feeds")).toBe(true);
    expect(canAccessPath("receptionist", "/feeds")).toBe(false);
    expect(canAccessPath("cleaner", "/feeds")).toBe(false);
  });
  it("lễ tân vào dashboard nhưng không vào users", () => {
    expect(canAccessPath("receptionist", "/dashboard")).toBe(true);
    expect(canAccessPath("receptionist", "/users")).toBe(false);
  });
  it("cleaner chỉ vào today", () => {
    expect(canAccessPath("cleaner", "/today")).toBe(true);
    expect(canAccessPath("cleaner", "/dashboard")).toBe(false);
    expect(canAccessPath("cleaner", "/users")).toBe(false);
  });
  it("khớp theo đoạn đầu, không khớp tiền tố gần giống", () => {
    expect(canAccessPath("admin", "/users/123")).toBe(true);
    expect(canAccessPath("admin", "/usersX")).toBe(false);
    expect(canAccessPath("admin", "/dashboard?x=1")).toBe(true);
  });
  it("đường dẫn không khai báo bị từ chối", () => {
    expect(canAccessPath("admin", "/")).toBe(false);
    expect(canAccessPath("admin", "/secret")).toBe(false);
  });
  it("trang chính theo vai trò", () => {
    expect(homePathForRole("cleaner")).toBe("/today");
    expect(homePathForRole("admin")).toBe("/dashboard");
    expect(homePathForRole("receptionist")).toBe("/dashboard");
  });
});

describe("createUserSchema", () => {
  const ok = { email: "a@b.vn", fullName: "Nguyễn Văn A", role: "cleaner", canAssign: false, phone: "0901 234 567", password: "matkhau-manh-1" };
  it("hợp lệ", () => {
    expect(createUserSchema.safeParse(ok).success).toBe(true);
  });
  it("từ chối email sai, mật khẩu ngắn, vai trò lạ, SĐT lạ", () => {
    expect(createUserSchema.safeParse({ ...ok, email: "abc" }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...ok, password: "123456789" }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...ok, role: "boss" }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...ok, phone: "<script>" }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...ok, fullName: "   " }).success).toBe(false);
  });
  it("can_assign chỉ cho lễ tân (khớp ràng buộc DB)", () => {
    expect(createUserSchema.safeParse({ ...ok, role: "cleaner", canAssign: true }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...ok, role: "admin", canAssign: true }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...ok, role: "receptionist", canAssign: true }).success).toBe(true);
  });
});
