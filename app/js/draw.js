// 손글씨 엔진: 획(stroke)을 벡터로 저장해 어떤 크기에서도 선명하게 그립니다.
import { strokeHit } from './geometry.js';

export const W = 800; // 카드의 논리 좌표계 (8:5)
export const H = 500;
export const COLORS = ['#2B2420', '#C85A2A', '#2F6FB5', '#3F8F55', '#B5476B', '#D6A21E'];
export const WIDTHS = { S: 3, M: 6, L: 12 };

export function drawStroke(ctx, s, k = 1) {
  const p = s.p;
  if (!p.length) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = s.c;
  ctx.fillStyle = s.c;
  const hl = s.t === 'hl';
  ctx.globalAlpha = hl ? 0.35 : 1;
  if (p.length === 1) {
    ctx.beginPath();
    ctx.arc(p[0][0] * k, p[0][1] * k, (s.w * k * (hl ? 1 : 0.5 + (p[0][2] ?? 0.5))) / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (hl) {
    // 형광펜: 압력 무시, 한 번에 그려 겹침이 진해지지 않게 함
    ctx.lineWidth = s.w * k;
    ctx.beginPath();
    ctx.moveTo(p[0][0] * k, p[0][1] * k);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0] * k, p[i][1] * k);
    ctx.stroke();
  } else {
    // 펜: 점 사이를 중점 곡선으로 부드럽게, 필압에 따라 굵기 변화
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (let i = 1; i < p.length; i++) {
      const a = i === 1 ? p[0] : mid(p[i - 2], p[i - 1]);
      const b = i === p.length - 1 ? p[i] : mid(p[i - 1], p[i]);
      const pr = ((p[i - 1][2] ?? 0.5) + (p[i][2] ?? 0.5)) / 2;
      ctx.lineWidth = s.w * k * (0.5 + pr);
      ctx.beginPath();
      ctx.moveTo(a[0] * k, a[1] * k);
      ctx.quadraticCurveTo(p[i - 1][0] * k, p[i - 1][1] * k, b[0] * k, b[1] * k);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function renderStrokes(ctx, strokes, k = 1) {
  for (const s of strokes) drawStroke(ctx, s, k);
}

/** 카드 한 면 = 손글씨 획 + 글자(선택) */
export const faceOf = (card, side) => ({ strokes: card[side], text: card[side + 'Text'] || '' });

const TEXT_FONT = '-apple-system, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif';

function wrapText(ctx, text, max) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.match(/\S+\s*|\s+/g) || []) {
      if (ctx.measureText((line + word).trimEnd()).width <= max) { line += word; continue; }
      if (line) lines.push(line.trimEnd());
      line = '';
      for (const ch of word) { // 한 줄보다 긴 단어는 글자 단위로 자른다
        if (line && ctx.measureText(line + ch).width > max) { lines.push(line); line = ''; }
        line += ch;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** 글자를 카드 가운데에, 다 들어가는 가장 큰 크기로 그립니다. */
export function drawText(ctx, text, k = 1) {
  if (!text) return;
  ctx.save();
  ctx.scale(k, k);
  ctx.fillStyle = COLORS[0];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 72;
  let lines;
  for (; ; size -= 4) {
    ctx.font = `600 ${size}px ${TEXT_FONT}`;
    lines = wrapText(ctx, text, W - 90);
    if (lines.length * size * 1.35 <= H - 90 || size <= 16) break;
  }
  const lh = size * 1.35;
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * lh));
  ctx.restore();
}

/** 화면용 읽기 전용 캔버스: 크기가 바뀌면 다시 그립니다. */
export function paintStatic(canvas, { strokes, text }) {
  if (text) { canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', text); }
  const paint = () => {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(r.width * dpr);
    const hh = Math.round(r.height * dpr);
    if (canvas.width !== w || canvas.height !== hh) {
      canvas.width = w;
      canvas.height = hh;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, hh);
    drawText(ctx, text, w / W);
    renderStrokes(ctx, strokes, w / W);
  };
  new ResizeObserver(paint).observe(canvas);
  paint();
}

/** 흰 배경의 PNG(dataURL)로 내보내기 */
export function faceToCanvas({ strokes, text }, width = W) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = Math.round((width * H) / W);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  drawText(ctx, text, width / W);
  renderStrokes(ctx, strokes, width / W);
  return c;
}

export function createPad(canvas, { onChange } = {}) {
  let strokes = [];
  let text = '';
  let hist = [{ strokes, text }];
  let pos = 0;
  let cur = null;
  let active = null;
  let erased = false;
  let penSeen = false;
  let raf = 0;
  const tool = { type: 'pen', color: COLORS[0], width: WIDTHS.M };
  const ctx = canvas.getContext('2d');
  const ERASE_R = 14;

  const redraw = () => {
    raf = 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const k = canvas.width / W;
    drawText(ctx, text, k);
    renderStrokes(ctx, strokes, k);
    if (cur) drawStroke(ctx, cur, k);
  };
  const request = () => { if (!raf) raf = requestAnimationFrame(redraw); };
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(r.width * dpr);
    if (canvas.width !== w) {
      canvas.width = w;
      canvas.height = Math.round((w * H) / W);
    }
    redraw();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  const commit = (nextStrokes, nextText = text) => {
    strokes = nextStrokes;
    text = nextText;
    hist = hist.slice(0, pos + 1);
    hist.push({ strokes, text });
    pos = hist.length - 1;
    onChange && onChange();
    request();
  };
  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    const pr = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10, Math.round(pr * 100) / 100];
  };
  const eraseAt = (pt) => {
    const next = strokes.filter((s) => !strokeHit(s, pt[0], pt[1], ERASE_R));
    if (next.length !== strokes.length) { strokes = next; erased = true; request(); }
  };

  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    if (active !== null) return;
    if (e.pointerType === 'pen') penSeen = true;
    if (e.pointerType === 'touch' && penSeen) return; // 애플펜슬 사용 중 손바닥 무시
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    active = e.pointerId;
    const pt = point(e);
    if (tool.type === 'eraser') {
      erased = false;
      eraseAt(pt);
    } else {
      const hl = tool.type === 'hl';
      cur = { t: hl ? 'hl' : 'pen', c: tool.color, w: hl ? tool.width * 3 : tool.width, p: [pt] };
    }
    request();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== active) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of evs.length ? evs : [e]) {
      const pt = point(ev);
      if (tool.type === 'eraser') eraseAt(pt);
      else if (cur) {
        const last = cur.p[cur.p.length - 1];
        if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) >= 0.8) cur.p.push(pt);
      }
    }
    request();
  });
  const end = (e) => {
    if (e.pointerId !== active) return;
    active = null;
    if (cur) {
      const s = cur;
      cur = null;
      commit([...strokes, s]);
    } else if (erased) {
      erased = false;
      commit(strokes);
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    setTool: (t) => { tool.type = t; },
    setColor: (c) => { tool.color = c; },
    setWidth: (w) => { tool.width = w; },
    getFace: () => ({ strokes, text }),
    setFace(face) { ({ strokes, text } = face); hist = [face]; pos = 0; request(); },
    setText(next) { if (next !== text) commit(strokes, next); },
    canUndo: () => pos > 0,
    canRedo: () => pos < hist.length - 1,
    undo() { if (pos > 0) { pos--; ({ strokes, text } = hist[pos]); onChange && onChange(); request(); } },
    redo() { if (pos < hist.length - 1) { pos++; ({ strokes, text } = hist[pos]); onChange && onChange(); request(); } },
    clear() { if (strokes.length || text) commit([], ''); },
    destroy() { ro.disconnect(); cancelAnimationFrame(raf); },
  };
}
