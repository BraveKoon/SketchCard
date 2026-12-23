// raw DEFLATE 해제 (RFC 1951). iOS 16.0에는 DecompressionStream이 없어 직접 구현합니다.
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function huffman(lengths) {
  const count = new Uint16Array(16);
  for (const l of lengths) count[l]++;
  count[0] = 0;
  const offs = new Uint16Array(16);
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + count[i - 1];
  const symbols = new Uint16Array(lengths.length);
  lengths.forEach((l, s) => { if (l) symbols[offs[l]++] = s; });
  return { count, symbols };
}

const FIXED_LIT = huffman(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
const FIXED_DIST = huffman(new Array(30).fill(5));

/** maxOutput을 넘으면 오류 (압축 폭탄 방지) */
export function inflateRaw(src, maxOutput = 64 * 1024 * 1024) {
  let out = new Uint8Array(Math.max(1024, Math.min(maxOutput, src.length * 4)));
  let n = 0;
  let pos = 0;
  let bitBuf = 0;
  let bitCnt = 0;

  const bits = (need) => {
    while (bitCnt < need) {
      if (pos >= src.length) throw new Error('압축 데이터가 잘렸습니다');
      bitBuf |= src[pos++] << bitCnt;
      bitCnt += 8;
    }
    const v = bitBuf & ((1 << need) - 1);
    bitBuf >>>= need;
    bitCnt -= need;
    return v;
  };
  const decode = (h) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const c = h.count[len];
      if (code - c < first) return h.symbols[index + (code - first)];
      index += c;
      first = (first + c) << 1;
      code <<= 1;
    }
    throw new Error('압축 데이터가 손상됐습니다');
  };
  const reserve = (extra) => {
    if (n + extra > maxOutput) throw new Error('압축을 풀면 너무 큰 파일입니다');
    if (n + extra <= out.length) return;
    const bigger = new Uint8Array(Math.min(maxOutput, Math.max(out.length * 2, n + extra)));
    bigger.set(out);
    out = bigger;
  };

  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0;
      bitCnt = 0;
      const len = src[pos] | (src[pos + 1] << 8);
      pos += 4;
      if (!(pos + len <= src.length)) throw new Error('압축 데이터가 잘렸습니다');
      reserve(len);
      out.set(src.subarray(pos, pos + len), n);
      n += len;
      pos += len;
      continue;
    }
    if (type === 3) throw new Error('압축 데이터가 손상됐습니다');
    let lit = FIXED_LIT;
    let dist = FIXED_DIST;
    if (type === 2) {
      const nlen = bits(5) + 257;
      const ndist = bits(5) + 1;
      const ncode = bits(4) + 4;
      const cl = new Array(19).fill(0);
      for (let i = 0; i < ncode; i++) cl[CL_ORDER[i]] = bits(3);
      const clTree = huffman(cl);
      const lens = [];
      while (lens.length < nlen + ndist) {
        const s = decode(clTree);
        if (s < 16) { lens.push(s); continue; }
        const prev = s === 16 ? lens[lens.length - 1] : 0;
        if (prev === undefined) throw new Error('압축 데이터가 손상됐습니다');
        let rep = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
        while (rep--) lens.push(prev);
      }
      lit = huffman(lens.slice(0, nlen));
      dist = huffman(lens.slice(nlen, nlen + ndist));
    }
    for (;;) {
      const s = decode(lit);
      if (s === 256) break;
      if (s < 256) {
        reserve(1);
        out[n++] = s;
        continue;
      }
      const len = LEN_BASE[s - 257] + bits(LEN_EXTRA[s - 257]);
      const ds = decode(dist);
      const d = DIST_BASE[ds] + bits(DIST_EXTRA[ds]);
      if (!(d <= n)) throw new Error('압축 데이터가 손상됐습니다');
      reserve(len);
      for (let i = 0; i < len; i++, n++) out[n] = out[n - d];
    }
  }
  return out.subarray(0, n);
}
