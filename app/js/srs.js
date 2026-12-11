// 간격 반복(SM-2 변형). 순수 함수만 모아 두어 테스트하기 쉽게 했습니다.
const MIN = 60000;
const DAY = 86400000;

export const GRADES = [
  { id: 0, key: 'again', label: '다시' },
  { id: 1, key: 'hard', label: '어려움' },
  { id: 2, key: 'good', label: '알맞음' },
  { id: 3, key: 'easy', label: '쉬움' },
];

export function newSrs() {
  return { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: 0 };
}

/** 새 카드이거나 복습 시점이 지났으면 true */
export function isDue(card, now = Date.now()) {
  return !card.srs || card.srs.due <= now;
}
export function isNew(card) {
  return !card.srs;
}

/** grade(0~3)를 반영한 다음 srs 상태를 돌려줍니다. 입력은 바꾸지 않습니다. */
export function schedule(prev, grade, now = Date.now()) {
  const s = { ...(prev || newSrs()) };
  const base = s.interval;
  if (grade === 0) {
    s.reps = 0;
    s.lapses += 1;
    s.ease = Math.max(1.3, s.ease - 0.2);
    s.interval = 0;
    s.due = now + 10 * MIN;
    return s;
  }
  let days;
  if (base === 0) {
    days = [0, 1, 2, 4][grade];
  } else if (grade === 1) {
    days = Math.max(base + 1, Math.round(base * 1.2));
    s.ease = Math.max(1.3, s.ease - 0.15);
  } else if (grade === 2) {
    days = Math.max(base + 1, Math.round(base * s.ease));
  } else {
    days = Math.max(base + 2, Math.round(base * s.ease * 1.3));
    s.ease += 0.15;
  }
  s.reps += 1;
  s.interval = days;
  s.due = now + days * DAY;
  return s;
}

/** 버튼 위에 보여 줄 "다음 복습까지" 라벨 */
export function intervalLabel(prev, grade, now = Date.now()) {
  const ms = schedule(prev, grade, now).due - now;
  if (ms < 60 * MIN) return `${Math.max(1, Math.round(ms / MIN))}분`;
  if (ms < DAY) return `${Math.round(ms / (60 * MIN))}시간`;
  const d = Math.round(ms / DAY);
  if (d < 30) return `${d}일`;
  if (d < 365) return `${Math.round(d / 30)}개월`;
  return `${(d / 365).toFixed(1)}년`;
}

export function dayKey(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** 오늘 복습 횟수를 기록에 더합니다. */
export function bumpLog(log, n = 1, date = new Date()) {
  const next = { ...(log || {}) };
  const k = dayKey(date);
  next[k] = (next[k] || 0) + n;
  return next;
}

/** 오늘(또는 어제)까지 이어진 연속 공부 일수 */
export function streakOf(log, date = new Date()) {
  if (!log) return 0;
  const d = new Date(date);
  if (!log[dayKey(d)]) d.setDate(d.getDate() - 1); // 오늘 아직 안 했으면 어제부터 센다
  let n = 0;
  while (log[dayKey(d)]) {
    n += 1;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export function shuffle(arr, rnd = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
