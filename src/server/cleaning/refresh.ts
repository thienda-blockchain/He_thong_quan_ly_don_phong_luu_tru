import { createClient } from "../../lib/supabase/server";
import { regenerateJobs } from "./regenerate";

/**
 * Tính lại lịch dọn sau khi booking đổi. KHÔNG BAO GIỜ làm hỏng thao tác chính: lỗi chỉ được ghi log.
 * (Lịch dọn luôn được tính lại ở lần sau hoặc bằng nút "Tính lại", nên kết quả cuối cùng vẫn đúng.)
 */
export async function refreshJobsAfterChange(): Promise<void> {
  try {
    await regenerateJobs(await createClient());
  } catch (e) {
    console.error("[jobs] tính lại lịch dọn thất bại:", e instanceof Error ? e.message : "lỗi không rõ");
  }
}
