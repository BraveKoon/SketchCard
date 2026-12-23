// 덱 인쇄 / PDF 저장: A4 한 장에 8장, 앞면 페이지 → 뒷면 페이지(양면 인쇄 시 앞뒤가 맞도록 좌우 반전).
import { faceOf, faceToCanvas } from './draw.js';

const PER_PAGE = 8;
const COLS = 2;

export async function printDeck(deck, cards) {
  const root = document.getElementById('printRoot');
  root.replaceChildren();
  const img = (face) => {
    const el = document.createElement('img');
    el.src = faceToCanvas(face, 960).toDataURL('image/png');
    el.alt = '';
    return el;
  };
  const page = (cells, label) => {
    const p = document.createElement('section');
    p.className = 'print-page';
    const head = document.createElement('div');
    head.className = 'print-head';
    head.textContent = `${deck.name} · ${label}`;
    const grid = document.createElement('div');
    grid.className = 'print-grid';
    cells.forEach((c) => {
      const cell = document.createElement('div');
      cell.className = 'print-cell';
      if (c) cell.append(img(c));
      grid.append(cell);
    });
    p.append(head, grid);
    return p;
  };
  for (let i = 0; i < cards.length; i += PER_PAGE) {
    const chunk = cards.slice(i, i + PER_PAGE);
    const fronts = chunk.map((c) => faceOf(c, 'front'));
    const backs = chunk.map((c) => faceOf(c, 'back'));
    while (backs.length % COLS) backs.push(null);
    // 긴 변 기준 양면 인쇄: 뒷면 행의 좌우를 뒤집는다
    const mirrored = [];
    for (let r = 0; r < backs.length; r += COLS) mirrored.push(...backs.slice(r, r + COLS).reverse());
    root.append(page(fronts, '앞면'), page(mirrored, '뒷면'));
  }
  await Promise.all([...root.querySelectorAll('img')].map((im) => im.decode().catch(() => {})));
  document.body.classList.add('printing');
  const cleanup = () => {
    document.body.classList.remove('printing');
    root.replaceChildren();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
