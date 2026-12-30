export type Role = "admin" | "receptionist" | "cleaner";
export const ROLES: readonly Role[] = ["admin", "receptionist", "cleaner"];

/** Phân quyền theo đoạn đường dẫn đầu tiên. Đường dẫn không có trong bảng ⇒ từ chối. */
export const ROUTE_ROLES: Readonly<Record<string, readonly Role[]>> = {
  "/dashboard": ["admin", "receptionist"],
  "/bookings": ["admin", "receptionist"],
  "/feeds": ["admin"],
  "/jobs": ["admin", "receptionist"],
  "/rooms": ["admin", "receptionist"],
  "/users": ["admin"],
  "/today": ["cleaner"],
};

export function homePathForRole(role: Role): string {
  return role === "cleaner" ? "/today" : "/dashboard";
}

export function canAccessPath(role: Role, pathname: string): boolean {
  const first = "/" + (pathname.split("?")[0] ?? "").split("/").filter(Boolean)[0];
  const allowed = ROUTE_ROLES[first];
  return allowed ? allowed.includes(role) : false;
}
