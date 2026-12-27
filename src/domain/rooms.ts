export interface RoomOption {
  id: string;
  code: string;
  label: string;
  status: "active" | "maintenance" | "retired";
  buildingName: string;
  buildingOrder: number;
}

export interface BuildingGroup {
  buildingName: string;
  rooms: RoomOption[];
}

/** Nhóm phòng theo tòa, giữ thứ tự tòa rồi mã phòng (so sánh có tính số: 2 < 10, "P1" < "P2"). */
export function groupRoomsByBuilding(rooms: readonly RoomOption[]): BuildingGroup[] {
  const sorted = [...rooms].sort(
    (a, b) => a.buildingOrder - b.buildingOrder || a.code.localeCompare(b.code, "vi", { numeric: true }),
  );
  const groups: BuildingGroup[] = [];
  for (const r of sorted) {
    const last = groups[groups.length - 1];
    if (last && last.buildingName === r.buildingName) last.rooms.push(r);
    else groups.push({ buildingName: r.buildingName, rooms: [r] });
  }
  return groups;
}
