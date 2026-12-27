export interface RpcErrorLike {
  code?: string | undefined;
  message?: string | undefined;
}

/** Mã lỗi riêng của các hàm booking trong database (xem migration 20261225000100). */
export function bookingRpcErrorMessage(e: RpcErrorLike): string {
  switch (e.code) {
    case "HK409":
      return "Trùng lịch với booking khác của phòng này. Hãy đổi phòng/ngày; chỉ Quản trị viên mới được ghi đè (kèm lý do).";
    case "HK412":
      return "Booking vừa được người khác thay đổi. Hãy tải lại trang rồi thử lại.";
    case "HK403":
      return "Bạn không có quyền thực hiện thao tác này.";
    case "HK404":
      return "Không tìm thấy booking hoặc phòng.";
    case "HK422":
      // Thông điệp HK422 do chính database viết bằng tiếng Việt, an toàn để hiển thị.
      return e.message && e.message.length > 0 ? e.message : "Dữ liệu hoặc trạng thái không hợp lệ.";
    case "42501":
      return "Bạn không có quyền thực hiện thao tác này.";
    default:
      return "Không thực hiện được thao tác. Vui lòng thử lại.";
  }
}
