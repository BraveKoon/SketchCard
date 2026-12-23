// 문서 블록(hangul.js 결과) → 카드 후보 [{ front, back }]. 순수 함수.
const HEADER_WORDS = new Set(['번호', '순번', '연번', 'no', 'no.', '단어', '영단어', '어휘', '용어', '뜻', '의미', '정의', '설명', '해설', '문제', '질문', '답', '정답', '해답', '앞면', '뒷면', '한자', '예문', 'word', 'meaning', 'question', 'answer', 'q', 'a', 'front', 'back']);
const MAX_SIDE = 600;
const tidy = (s) => s.replace(/[ \t]+/g, ' ').trim().slice(0, MAX_SIDE);

export const MODES = [
  { key: 'auto', label: '자동' },
  { key: 'pairs', label: '두 줄씩' },
  { key: 'lines', label: '한 줄씩' },
];

/** 한 줄을 "단어 - 뜻"처럼 나눕니다. 못 나누면 null */
export function splitLine(line) {
  const m = /^(.+?)(?:\t+|\s+[-–—=:→]\s+|\s*→\s*|[:：]\s+)(.+)$/s.exec(line.trim());
  return m ? { front: tidy(m[1]), back: tidy(m[2]) } : null;
}

function tableCards(rows) {
  let body = rows.map((r) => r.map(tidy));
  const isHeader = (r) => r.some(Boolean) && r.every((c) => !c || HEADER_WORDS.has(c.replace(/\s/g, '').toLowerCase()));
  if (body.length && isHeader(body[0])) body = body.slice(1);
  const width = Math.max(0, ...body.map((r) => r.length));
  // 첫 칸이 전부 번호면 버린다 (단, 버리고도 두 칸이 남을 때만)
  if (width > 2 && body.every((r) => /^\(?\d*[.)]?$/.test(r[0] || ''))) body = body.map((r) => r.slice(1));
  return body
    .map((r) => ({ front: r[0] || '', back: r.slice(1).filter(Boolean).join('\n') }))
    .filter((c) => c.front && c.back);
}

const QUESTION = /^(?:Q\s*\d*|문제?\s*\d*|질문\s*\d*)\s*[.:)]\s*/i;
const ANSWER = /^(?:A\s*\d*|정?답\s*\d*|해답\s*\d*)\s*[.:)]\s*/i;

export function cardsFromBlocks(blocks, mode = 'auto') {
  if (mode !== 'auto') {
    const lines = blocks
      .flatMap((b) => (b.type === 'p' ? b.text.split('\n') : b.rows.flat().flatMap((c) => c.split('\n'))))
      .map(tidy)
      .filter(Boolean);
    if (mode === 'lines') return lines.map((front) => ({ front, back: '' }));
    const out = [];
    for (let i = 0; i < lines.length; i += 2) out.push({ front: lines[i], back: lines[i + 1] || '' });
    return out;
  }
  const out = [];
  let question = null;
  for (const b of blocks) {
    if (b.type === 'table') {
      question = null;
      out.push(...tableCards(b.rows));
      continue;
    }
    for (const line of b.text.split('\n')) {
      if (!line.trim()) continue;
      if (question && ANSWER.test(line)) {
        out.push({ front: question, back: tidy(line.replace(ANSWER, '')) });
        question = null;
      } else if (QUESTION.test(line)) {
        question = tidy(line.replace(QUESTION, ''));
      } else {
        const pair = splitLine(line);
        if (pair) out.push(pair);
        question = null;
      }
    }
  }
  return out.filter((c) => c.front && c.back);
}
