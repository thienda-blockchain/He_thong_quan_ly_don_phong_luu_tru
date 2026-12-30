export type CleaningStatus = "clean" | "dirty" | "unknown" | "in_progress" | "occupied";
export type Occupancy = "occupied" | "vacant" | "blocked";

export const JOB_TYPE_LABEL = { checkout: "Dọn sau trả phòng", vacant_refresh: "Dọn phòng trống", stayover: "Dọn giữa kỳ" } as const;

export const JOB_STATUS_LABEL = {
  pending_assignment: "Chưa giao",
  assigned: "Đã chọn người",
  sent: "Đã gửi",
  accepted: "Đã nhận",
  rejected: "Bị từ chối",
  in_progress: "Đang dọn",
  completed: "Hoàn thành",
  cancelled: "Đã hủy",
} as const;

export const CLEANING_STATUS_LABEL: Record<CleaningStatus, string> = {
  clean: "Sạch",
  dirty: "Chưa dọn",
  unknown: "Chưa rõ",
  in_progress: "Đang dọn",
  occupied: "Có khách",
};

export const OCCUPANCY_LABEL: Record<Occupancy, string> = { occupied: "Có khách", vacant: "Trống", blocked: "Bị chặn" };
