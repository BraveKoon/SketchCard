// 지우개 판정용 기하 함수 (DOM 비의존).
export function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** 점 (x,y) 반경 r 안에 획이 닿으면 true. 획 굵기의 절반만큼 여유를 줍니다. */
export function strokeHit(stroke, x, y, r) {
  const pad = r + (stroke.w || 0) / 2;
  const p = stroke.p;
  if (p.length === 1) return Math.hypot(x - p[0][0], y - p[0][1]) <= pad;
  for (let i = 1; i < p.length; i++) {
    if (distToSegment(x, y, p[i - 1][0], p[i - 1][1], p[i][0], p[i][1]) <= pad) return true;
  }
  return false;
}
