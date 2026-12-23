// 한글 문서(.hwp 5.x / .hwpx)에서 본문 글자와 표를 읽습니다. DOM 비의존, 외부 라이브러리 없음.
// 결과: [{ type: 'p', text } | { type: 'table', rows: string[][] }]
// 머리말·꼬리말·각주·숨은 설명은 카드 내용이 아니므로 건너뜁니다. 그림·수식은 읽지 않습니다.
import { inflateRaw } from './inflate.js';

const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const ascii = (b, from, to) => String.fromCharCode(...b.subarray(from, to));
const clean = (s) => s.replace(/[\u00a0\u2007\u3000]/g, ' ').replace(/[ ]+\n/g, '\n').trim();

export function readHangul(bytes) {
  const isCfb = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (ascii(bytes, 0, 17) === 'HWP Document File') {
    throw new Error('아주 오래된 한글 97 이전 형식이에요. 한글에서 hwp나 hwpx로 다시 저장해 주세요.');
  }
  if (!isCfb && !isZip) throw new Error('한글 파일(.hwp, .hwpx)이 아니에요.');
  try {
    return isCfb ? readHwp5(bytes) : readHwpx(bytes);
  } catch (e) {
    if (e.friendly) throw e;
    console.warn('한글 파일 읽기 실패', e);
    throw new Error('한글 파일을 읽지 못했어요. 파일이 손상되지 않았는지 확인해 주세요.');
  }
}

function friendly(message) {
  return Object.assign(new Error(message), { friendly: true });
}

/* ───────────── HWP 5.x (OLE 복합 문서) ───────────── */

function openCfb(b) {
  const dv = view(b);
  const size = 1 << dv.getUint16(30, true);
  const miniSize = 1 << dv.getUint16(32, true);
  const miniCutoff = dv.getUint32(56, true);
  const END = 0xfffffffa; // 이 값 이상은 특수 섹터 번호
  const sector = (i) => b.subarray((i + 1) * size, (i + 2) * size);

  const fatSectors = [];
  for (let i = 0; i < 109; i++) fatSectors.push(dv.getUint32(76 + i * 4, true));
  let dif = dv.getUint32(68, true);
  for (let guard = dv.getUint32(72, true); dif < END && guard > 0; guard--) {
    const s = view(sector(dif));
    for (let i = 0; i < size / 4 - 1; i++) fatSectors.push(s.getUint32(i * 4, true));
    dif = s.getUint32(size - 4, true);
  }
  const table = (chunks) => {
    const out = [];
    for (const c of chunks) {
      const d = view(c);
      for (let i = 0; i + 4 <= c.length; i += 4) out.push(d.getUint32(i, true));
    }
    return out;
  };
  const fat = table(fatSectors.filter((s) => s < END).map(sector));
  const chain = (start, next, read) => {
    const parts = [];
    for (let s = start; s < END; s = next[s]) {
      if (s === undefined || parts.length > next.length) throw new Error('CFB 섹터 연결이 깨졌습니다');
      parts.push(read(s));
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  };

  const dir = chain(dv.getUint32(48, true), fat, sector);
  const dd = view(dir);
  const entries = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const len = dd.getUint16(o + 64, true);
    let name = '';
    for (let i = 0; i < Math.min(len, 64) - 2; i += 2) name += String.fromCharCode(dd.getUint16(o + i, true));
    entries.push({
      name, type: dir[o + 66], left: dd.getUint32(o + 68, true), right: dd.getUint32(o + 72, true),
      child: dd.getUint32(o + 76, true), start: dd.getUint32(o + 116, true), size: dd.getUint32(o + 120, true),
    });
  }
  const files = new Map();
  const seen = new Set();
  const walk = (first, prefix) => {
    const todo = [first];
    while (todo.length) {
      const id = todo.pop();
      const e = entries[id];
      if (!e || seen.has(id)) continue;
      seen.add(id);
      if (e.type === 1) walk(e.child, prefix + e.name + '/');
      else if (e.type === 2) files.set(prefix + e.name, e);
      todo.push(e.left, e.right);
    }
  };
  walk(entries[0].child, '');
  const mini = chain(entries[0].start, fat, sector);
  const miniFat = table([chain(dv.getUint32(60, true), fat, sector)]);
  return {
    names: [...files.keys()],
    read(name) {
      const e = files.get(name);
      if (!e) return null;
      const data = e.size < miniCutoff
        ? chain(e.start, miniFat, (i) => mini.subarray(i * miniSize, (i + 1) * miniSize))
        : chain(e.start, fat, sector);
      return data.subarray(0, e.size);
    },
  };
}

const TAG = { PARA_HEADER: 66, PARA_TEXT: 67, CTRL_HEADER: 71, LIST_HEADER: 72 };
const SKIP_CTRL = new Set(['head', 'foot', 'fn  ', 'en  ', 'tcmt']);

function readHwp5(bytes) {
  const cfb = openCfb(bytes);
  const header = cfb.read('FileHeader');
  if (!header || ascii(header, 0, 17) !== 'HWP Document File') throw friendly('한글 파일(.hwp, .hwpx)이 아니에요.');
  const flags = view(header).getUint32(36, true);
  if (flags & 2) throw friendly('암호가 걸린 한글 파일이에요. 한글에서 암호를 풀고 다시 저장해 주세요.');
  if (flags & 4) throw friendly('배포용(편집 제한) 한글 파일이라 내용을 읽을 수 없어요.');
  const blocks = [];
  for (const name of sectionsIn(cfb.names, /^BodyText\/Section(\d+)$/)) {
    const raw = cfb.read(name);
    for (const node of recordTree(flags & 1 ? inflateRaw(raw) : raw)) {
      if (node.tag === TAG.PARA_HEADER) hwpParagraph(node, blocks);
    }
  }
  return blocks;
}

function sectionsIn(names, re) {
  return names.filter((n) => re.test(n)).sort((a, b) => Number(re.exec(a)[1]) - Number(re.exec(b)[1]));
}

function recordTree(d) {
  const dv = view(d);
  const root = { level: -1, children: [] };
  const stack = [root];
  let o = 0;
  while (o + 4 <= d.length) {
    const h = dv.getUint32(o, true);
    o += 4;
    let size = h >>> 20;
    if (size === 0xfff) {
      if (o + 4 > d.length) break;
      size = dv.getUint32(o, true);
      o += 4;
    }
    const node = { tag: h & 0x3ff, level: (h >>> 10) & 0x3ff, data: d.subarray(o, o + size), children: [] };
    o += size;
    while (stack[stack.length - 1].level >= node.level) stack.pop();
    stack[stack.length - 1].children.push(node);
    stack.push(node);
  }
  return root.children;
}

function hwpText(d) {
  const dv = view(d);
  let s = '';
  for (let i = 0; i + 2 <= d.length; i += 2) {
    const c = dv.getUint16(i, true);
    if (c >= 32) s += String.fromCharCode(c);
    else if (c === 10) s += '\n';
    else if (c === 24) s += '-';
    else if (c === 30 || c === 31) s += ' ';
    else if (c !== 0 && c !== 13 && !(c >= 25 && c <= 29)) {
      if (c === 9) s += '\t';
      i += 14; // 인라인·확장 컨트롤은 글자 8개 자리를 차지
    }
  }
  return s;
}

function hwpParagraph(node, out) {
  const textNode = node.children.find((c) => c.tag === TAG.PARA_TEXT);
  const text = textNode ? clean(hwpText(textNode.data)) : '';
  if (text) out.push({ type: 'p', text });
  for (const c of node.children) {
    if (c.tag !== TAG.CTRL_HEADER || c.data.length < 4) continue;
    const id = String.fromCharCode(c.data[3], c.data[2], c.data[1], c.data[0]);
    if (SKIP_CTRL.has(id)) continue;
    if (id === 'tbl ') hwpTable(c, out);
    else nestedParagraphs(c, out); // 글상자 등
  }
}

function nestedParagraphs(node, out) {
  for (const c of node.children) {
    if (c.tag === TAG.PARA_HEADER) hwpParagraph(c, out);
    else nestedParagraphs(c, out);
  }
}

function hwpTable(ctrl, out) {
  const rows = new Map();
  const caption = [];
  let cell = caption;
  let inTable = false;
  for (const c of ctrl.children) {
    if (c.tag === 77) inTable = true; // HWPTAG_TABLE 이후의 목록이 셀 (그 전은 캡션)
    else if (c.tag === TAG.LIST_HEADER) {
      cell = [];
      if (inTable && c.data.length >= 12) {
        const row = view(c.data).getUint16(10, true);
        if (!rows.has(row)) rows.set(row, []);
        rows.get(row).push(cell);
      }
    } else if (c.tag === TAG.PARA_HEADER) hwpParagraph(c, cell);
  }
  out.push(...caption);
  pushTable([...rows.keys()].sort((a, b) => a - b).map((r) => rows.get(r)), out);
}

/** 셀 안의 블록을 글자로 합칩니다. 중첩 표는 바깥에 별도 표로 꺼냅니다. */
function pushTable(rows, out) {
  const nested = [];
  const plain = rows.map((r) => r.map((blocks) => {
    nested.push(...blocks.filter((b) => b.type === 'table'));
    return blocks.filter((b) => b.type === 'p').map((b) => b.text).join('\n');
  }));
  if (plain.some((r) => r.some(Boolean))) out.push({ type: 'table', rows: plain });
  out.push(...nested);
}

/* ───────────── HWPX (zip + XML) ───────────── */

export function openZip(b) {
  const dv = view(b);
  let end = b.length - 22;
  while (end >= 0 && dv.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('zip 목차가 없습니다');
  const count = dv.getUint16(end + 10, true);
  let o = dv.getUint32(end + 16, true);
  const files = new Map();
  const utf8 = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(o, true) !== 0x02014b50) throw new Error('zip 목차가 깨졌습니다');
    const nameLen = dv.getUint16(o + 28, true);
    files.set(utf8.decode(b.subarray(o + 46, o + 46 + nameLen)), {
      method: dv.getUint16(o + 10, true), packed: dv.getUint32(o + 20, true), at: dv.getUint32(o + 42, true),
    });
    o += 46 + nameLen + dv.getUint16(o + 30, true) + dv.getUint16(o + 32, true);
  }
  return {
    names: [...files.keys()],
    text(name) {
      const f = files.get(name);
      if (!f) return '';
      const start = f.at + 30 + dv.getUint16(f.at + 26, true) + dv.getUint16(f.at + 28, true);
      const data = b.subarray(start, start + f.packed);
      if (f.method !== 0 && f.method !== 8) throw new Error('지원하지 않는 zip 압축 방식');
      return utf8.decode(f.method === 8 ? inflateRaw(data) : data);
    },
  };
}

function readHwpx(bytes) {
  const zip = openZip(bytes);
  const sections = sectionsIn(zip.names, /^Contents\/section(\d+)\.xml$/i);
  if (!sections.length) throw friendly('한글 파일(.hwp, .hwpx)이 아니에요.');
  if (/<(\w+:)?encryption-data/.test(zip.text('META-INF/manifest.xml'))) {
    throw friendly('암호가 걸린 한글 파일이에요. 한글에서 암호를 풀고 다시 저장해 주세요.');
  }
  const blocks = [];
  for (const s of sections) {
    const root = parseXml(zip.text(s));
    root.children.forEach((c) => xmlBlocks(c, blocks));
  }
  return blocks;
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescapeXml = (s) =>
  s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] !== '#') return ENTITIES[e] ?? m;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

/** 필요한 만큼만 하는 XML 파서: 이름공간 접두어는 버리고, 글자는 문자열 자식으로 둡니다. */
function parseXml(xml) {
  const root = { name: '', children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<(\/?)([\w.:-]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.children.push(m[1]);
    else if (m[5] !== undefined) top.children.push(unescapeXml(m[5]));
    else if (m[3] !== undefined) {
      if (m[2]) { if (stack.length > 1) stack.pop(); continue; }
      const node = { name: m[3].replace(/^.*:/, ''), children: [] };
      top.children.push(node);
      if (!m[4].endsWith('/')) stack.push(node);
    }
  }
  return root;
}

const SKIP_XML = new Set(['header', 'footer', 'footNote', 'endNote', 'hiddenComment']);

function xmlBlocks(node, out) {
  if (typeof node === 'string' || SKIP_XML.has(node.name)) return;
  if (node.name === 'p') {
    const inner = [];
    let text = '';
    const visit = (n) => {
      if (typeof n === 'string') return;
      if (n.name === 't') text += xmlText(n);
      else if (n.name === 'run' || n.name === 'ctrl') n.children.forEach(visit);
      else xmlBlocks(n, inner);
    };
    node.children.forEach(visit);
    text = clean(text);
    if (text) out.push({ type: 'p', text });
    out.push(...inner);
  } else if (node.name === 'tbl') {
    const rows = [];
    for (const c of node.children) {
      if (c.name === 'caption') xmlBlocks(c, out);
      if (c.name !== 'tr') continue;
      rows.push(c.children.filter((x) => x.name === 'tc').map((tc) => {
        const cell = [];
        tc.children.forEach((x) => xmlBlocks(x, cell));
        return cell;
      }));
    }
    pushTable(rows, out);
  } else {
    node.children.forEach((c) => xmlBlocks(c, out));
  }
}

function xmlText(node) {
  let s = '';
  for (const c of node.children) {
    if (typeof c === 'string') s += c;
    else if (c.name === 'tab') s += '\t';
    else if (c.name === 'lineBreak') s += '\n';
    else if (c.name === 'nbSpace' || c.name === 'fwSpace') s += ' ';
    else if (c.name === 'hyphen') s += '-';
    else s += xmlText(c); // 형광펜 표시 등 글자를 감싸는 요소
  }
  return s;
}
