const TZ = "Asia/Ho_Chi_Minh";
export const formatTimeVi = (iso: string | Date | null): string =>
  iso ? new Intl.DateTimeFormat("vi-VN", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) : "—";
export const formatDateTimeVi = (iso: string | Date | null): string =>
  iso ? new Intl.DateTimeFormat("vi-VN", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)) : "—";
