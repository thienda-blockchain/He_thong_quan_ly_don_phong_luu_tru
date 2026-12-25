import { describe, expect, it } from "vitest";
import { signInErrorMessage } from "../../src/domain/auth/signin-errors";

describe("signInErrorMessage", () => {
  it("sai email/mật khẩu ⇒ câu chung, không kèm chi tiết kỹ thuật", () => {
    expect(signInErrorMessage({ code: "invalid_credentials", status: 400 }, true)).toBe("Email hoặc mật khẩu không đúng.");
    expect(signInErrorMessage({ code: "invalid_credentials", status: 400 }, false)).toBe("Email hoặc mật khẩu không đúng.");
  });
  it("chưa xác nhận email được nói rõ", () => {
    expect(signInErrorMessage({ code: "email_not_confirmed", status: 400 }, false)).toMatch(/chưa được xác nhận email/);
  });
  it("khóa API sai ⇒ báo lỗi cấu hình, không bảo là sai mật khẩu", () => {
    const m = signInErrorMessage({ status: 401, code: "invalid_api_key" }, false);
    expect(m).toMatch(/Cấu hình/);
    expect(m).not.toMatch(/mật khẩu không đúng/);
  });
  it("mất kết nối ⇒ báo lỗi kết nối", () => {
    expect(signInErrorMessage({ name: "AuthRetryableFetchError", status: 0 }, false)).toMatch(/Không kết nối/);
  });
  it("chế độ chạy thật không lộ mã lỗi; chế độ dev thì có", () => {
    expect(signInErrorMessage({ code: "email_not_confirmed", status: 400 }, false)).not.toMatch(/mã:/);
    expect(signInErrorMessage({ code: "email_not_confirmed", status: 400 }, true)).toMatch(/mã: email_not_confirmed/);
  });
});
