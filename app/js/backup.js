// 백업 파일 형식과 저장/불러오기. parseBackup/mergeLogs는 순수 함수입니다.
export const BACKUP_VERSION = 1;

export function buildBackup({ decks, cards, log }) {
  return {
    app: 'sketchcard',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    decks,
    cards,
    log: log || {},
  };
}

const isStrokes = (v) => Array.isArray(v) && v.every((s) => s && Array.isArray(s.p) && s.p.length > 0 && typeof s.c === 'string');

export function parseBackup(text) {
  let o;
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error('파일을 읽을 수 없어요. SketchCard 백업 파일(.json)이 맞는지 확인해 주세요.');
  }
  if (!o || o.app !== 'sketchcard' || !Array.isArray(o.decks) || !Array.isArray(o.cards)) {
    throw new Error('SketchCard 백업 파일이 아니에요.');
  }
  const decks = o.decks.filter((d) => d && typeof d.id === 'string' && typeof d.name === 'string');
  const ids = new Set(decks.map((d) => d.id));
  const cards = o.cards.filter(
    (c) => c && typeof c.id === 'string' && ids.has(c.deckId) && isStrokes(c.front) && isStrokes(c.back),
  );
  for (const c of cards) {
    for (const k of ['frontText', 'backText']) if (k in c && typeof c[k] !== 'string') delete c[k];
  }
  const log = {};
  for (const [k, v] of Object.entries(o.log || {})) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(v)) log[k] = v;
  }
  return { decks, cards, log };
}

export function mergeLogs(a, b) {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) out[k] = Math.max(out[k] || 0, v);
  return out;
}

const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

/** 파일 저장: 모바일은 공유 시트("파일에 저장" 가능), 데스크톱은 다운로드 */
export async function saveBlob(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (isNative() && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e && e.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

export async function pickTextFile() {
  const f = await pickFile('.json,application/json');
  return f && f.text();
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    // iOS는 .hwp 같은 낯선 확장자를 accept에 쓰면 파일이 흐리게 막힐 수 있어 필터를 걸지 않는다
    if (!isNative()) input.accept = accept;
    input.onchange = () => resolve((input.files && input.files[0]) || null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
