export interface Stop {
  buildingId: string;
  minutes: number;
}

/**
 * Thời gian một nhân viên làm xong một lộ trình:
 * Σ thời lượng + travelMinutes × số lần chuyển tòa.
 * Lần đến tòa đầu tiên không tính (nhân viên có mặt từ đầu ca).
 */
export function routeMinutes(stops: readonly Stop[], travelMinutes: number): number {
  if (travelMinutes < 0) throw new RangeError("travelMinutes không được âm");
  let total = 0;
  let prev: string | null = null;
  for (const s of stops) {
    if (!(s.minutes > 0)) throw new RangeError("Thời lượng job phải > 0");
    if (prev !== null && prev !== s.buildingId) total += travelMinutes;
    total += s.minutes;
    prev = s.buildingId;
  }
  return total;
}

export function buildingSwitches(stops: readonly Stop[]): number {
  let n = 0;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i]!.buildingId !== stops[i - 1]!.buildingId) n++;
  }
  return n;
}

export function fitsWindow(totalMinutes: number, windowMinutes: number): boolean {
  return totalMinutes <= windowMinutes;
}
