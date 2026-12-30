import type { RpcErrorLike } from "./booking-errors";

/** Mã lỗi riêng của các hàm việc dọn trong database (xem migration 20261228000100). */
export function jobRpcErrorMessage(e: RpcErrorLike): string {
  switch (e.code) {
    case "HK409":
    case "HK422":
      // Thông điệp do chính database viết bằng tiếng Việt, an toàn để hiển thị.
      return e.message && e.message.length > 0 ? e.message : "Dữ liệu hoặc trạng thái không hợp lệ.";
    case "HK412":
      return "Việc dọn vừa được người khác thay đổi. Hãy tải lại trang rồi thử lại.";
    case "HK403":
    case "42501":
      return "Bạn không có quyền thực hiện thao tác này.";
    case "HK404":
      return "Không tìm thấy việc dọn hoặc phòng.";
    default:
      return "Không thực hiện được thao tác. Vui lòng thử lại.";
  }
}
