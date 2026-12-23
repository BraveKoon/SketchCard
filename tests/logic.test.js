import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, newSrs, isDue, intervalLabel, bumpLog, streakOf, dayKey, shuffle } from '../app/js/srs.js';
import { strokeHit, distToSegment } from '../app/js/geometry.js';
import { parseBackup, buildBackup, mergeLogs } from '../app/js/backup.js';

const NOW = Date.UTC(2026, 0, 10, 12);
const DAY = 86400000;

test('새 카드는 항상 공부 대상', () => {
  assert.equal(isDue({}, NOW), true);
  assert.equal(isDue({ srs: { due: NOW + 1 } }, NOW), false);
  assert.equal(isDue({ srs: { due: NOW } }, NOW), true);
});

test('새 카드: 다시=10분, 어려움=1일, 알맞음=2일, 쉬움=4일', () => {
  assert.equal(schedule(null, 0, NOW).due, NOW + 600000);
  assert.equal(schedule(null, 1, NOW).due, NOW + DAY);
  assert.equal(schedule(null, 2, NOW).due, NOW + 2 * DAY);
  assert.equal(schedule(null, 3, NOW).due, NOW + 4 * DAY);
});

test('알맞음을 반복하면 간격이 늘어나고, 다시를 누르면 처음으로', () => {
  let s = schedule(null, 2, NOW);
  const i1 = s.interval;
  s = schedule(s, 2, NOW);
  assert.ok(s.interval > i1);
  const lapsed = schedule(s, 0, NOW);
  assert.equal(lapsed.interval, 0);
  assert.equal(lapsed.lapses, 1);
  assert.ok(lapsed.ease < s.ease);
  assert.equal(schedule(lapsed, 2, NOW).interval, 2);
});

test('쉬움 > 알맞음 > 어려움 이고 난이도(ease)는 1.3 아래로 내려가지 않는다', () => {
  const s = { ...newSrs(), interval: 10, reps: 3 };
  const [h, g, e] = [1, 2, 3].map((x) => schedule(s, x, NOW).interval);
  assert.ok(h < g && g < e);
  let t = s;
  for (let i = 0; i < 30; i++) t = schedule(t, 0, NOW);
  assert.equal(t.ease, 1.3);
});

test('schedule은 입력을 바꾸지 않는다', () => {
  const s = Object.freeze(newSrs());
  assert.doesNotThrow(() => schedule(s, 2, NOW));
});

test('intervalLabel', () => {
  assert.equal(intervalLabel(null, 0, NOW), '10분');
  assert.equal(intervalLabel(null, 1, NOW), '1일');
  assert.equal(intervalLabel({ ...newSrs(), interval: 60, reps: 4 }, 2, NOW), '5개월');
});

test('연속 공부 일수', () => {
  const d = new Date(2026, 0, 10);
  const y = (n) => dayKey(new Date(2026, 0, 10 - n));
  assert.equal(streakOf({}, d), 0);
  assert.equal(streakOf({ [y(0)]: 3, [y(1)]: 1, [y(2)]: 2 }, d), 3);
  assert.equal(streakOf({ [y(1)]: 1, [y(2)]: 2 }, d), 2, '오늘 아직 안 했어도 어제까지 이어지면 유지');
  assert.equal(streakOf({ [y(2)]: 2 }, d), 0);
  assert.equal(bumpLog({ [y(0)]: 2 }, 3, d)[y(0)], 5);
});

test('shuffle은 원소를 보존한다', () => {
  const a = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(shuffle(a).sort(), a);
});

test('지우개 판정', () => {
  const s = { w: 4, p: [[0, 0], [100, 0]] };
  assert.ok(strokeHit(s, 50, 10, 10));
  assert.ok(!strokeHit(s, 50, 30, 10));
  assert.ok(strokeHit({ w: 4, p: [[5, 5]] }, 8, 5, 2));
  assert.equal(distToSegment(5, 5, 0, 0, 0, 0), Math.hypot(5, 5));
});

const stroke = { c: '#000', w: 4, t: 'pen', p: [[1, 1, 0.5]] };
const good = () => ({
  app: 'sketchcard',
  decks: [{ id: 'd1', name: '영단어' }],
  cards: [{ id: 'c1', deckId: 'd1', front: [stroke], back: [stroke] }],
  log: { '2026-01-01': 3 },
});

test('백업 파싱: 정상', () => {
  const r = parseBackup(JSON.stringify(buildBackup(good())));
  assert.equal(r.decks.length, 1);
  assert.equal(r.cards.length, 1);
  assert.equal(r.log['2026-01-01'], 3);
});

test('백업 파싱: 잘못된 파일은 친절한 오류, 깨진 카드는 건너뜀', () => {
  assert.throws(() => parseBackup('not json'), /읽을 수 없어요/);
  assert.throws(() => parseBackup('{"app":"other"}'), /백업 파일이 아니에요/);
  const b = good();
  b.cards.push({ id: 'c2', deckId: 'missing', front: [stroke], back: [stroke] }, { id: 'c3', deckId: 'd1', front: 'x', back: [] });
  assert.equal(parseBackup(JSON.stringify(b)).cards.length, 1);
});

test('기록 병합은 날짜별 최댓값', () => {
  assert.deepEqual(mergeLogs({ a: 1, b: 5 }, { a: 3, b: 2, c: 1 }), { a: 3, b: 5, c: 1 });
});

// ── iOS 프로젝트 패치 스크립트 ──
import { patchPbxproj, patchInfoPlist, patchStoryboard } from '../scripts/ios-configure.mjs';

const PBX = [
  '\t\t\tbuildSettings = {',
  '\t\t\t\tCODE_SIGN_STYLE = Automatic;',
  '\t\t\t\tCURRENT_PROJECT_VERSION = 1;',
  '\t\t\t\tMARKETING_VERSION = 1.0;',
  '\t\t\t\tPRODUCT_BUNDLE_IDENTIFIER = com.bravekoon.sketchcard;',
  '\t\t\t};',
].join('\n');

test('pbxproj: 번들ID/버전/빌드번호 치환', () => {
  const out = patchPbxproj(PBX, { bundleId: 'com.x.y', version: '2.3.4', build: '57' });
  assert.match(out, /PRODUCT_BUNDLE_IDENTIFIER = com\.x\.y;/);
  assert.match(out, /MARKETING_VERSION = 2\.3\.4;/);
  assert.match(out, /CURRENT_PROJECT_VERSION = 57;/);
  assert.match(out, /CODE_SIGN_STYLE = Automatic;/, '팀 정보가 없으면 자동 서명 유지');
});

test('pbxproj: 팀+프로파일이 있으면 수동 서명으로 전환하고 들여쓰기를 유지', () => {
  const out = patchPbxproj(PBX, { bundleId: 'a.b', version: '1', build: '1', teamId: 'ABCDE12345', profileName: 'SketchCard AppStore' });
  assert.match(out, /\t{4}CODE_SIGN_STYLE = Manual;\n\t{4}DEVELOPMENT_TEAM = ABCDE12345;\n\t{4}CODE_SIGN_IDENTITY = "Apple Distribution";\n\t{4}PROVISIONING_PROFILE_SPECIFIER = "SketchCard AppStore";/);
  assert.doesNotMatch(out, /Automatic/);
});

test('Info.plist: 암호화 신고 키 추가는 한 번만, armv7→arm64', () => {
  const plist = '<plist>\n<dict>\n\t<array>\n\t\t<string>armv7</string>\n\t</array>\n</dict>\n</plist>';
  const once = patchInfoPlist(plist);
  assert.match(once, /ITSAppUsesNonExemptEncryption<\/key>\n\t<false\/>/);
  assert.match(once, /arm64/);
  assert.equal(patchInfoPlist(once), once, '멱등');
});

test('스토리보드 배경을 베이지로', () => {
  const out = patchStoryboard('<color key="backgroundColor" systemColor="systemBackgroundColor"/>');
  assert.match(out, /red="0\.9568/);
});

// ── 한글 파일(hwp/hwpx) 읽기 ──
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { inflateRaw } from '../app/js/inflate.js';
import { readHangul } from '../app/js/hangul.js';
import { cardsFromBlocks, splitLine } from '../app/js/doc-cards.js';
import { decksByRecent, recentWork, agoLabel } from '../app/js/recent.js';

const fixture = (n) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)));

test('inflate: 무압축·고정·동적 블록 모두 zlib 결과와 일치', () => {
  const random = new Uint8Array(70000).map((_, i) => (i * 7919 + (i >> 3) * 31) & 255);
  const text = new TextEncoder().encode('손글씨 암기 카드 '.repeat(5000));
  for (const data of [new Uint8Array(0), new Uint8Array([1]), text.slice(0, 20), text, random]) {
    for (const opt of [{ level: 0 }, { level: 9 }, { strategy: 4 }]) {
      assert.deepEqual(inflateRaw(new Uint8Array(deflateRawSync(data, opt))), data);
    }
  }
  const packed = new Uint8Array(deflateRawSync(text));
  assert.throws(() => inflateRaw(packed, 1000), /너무 큰/);
  assert.throws(() => inflateRaw(packed.subarray(0, 20)), /잘렸/);
});

for (const file of ['words.hwp', 'words.hwpx']) {
  test(`${file}: 문단과 표를 읽어 카드로 바꾼다`, () => {
    const blocks = readHangul(fixture(file));
    assert.deepEqual(blocks[0], { type: 'p', text: '영어 단어장' });
    assert.deepEqual(blocks[2].rows[2], ['2', 'river', '강 <큰 & 긴>']);
    assert.deepEqual(cardsFromBlocks(blocks), [
      { front: 'photosynthesis', back: '광합성' },
      { front: 'apple', back: '사과' },
      { front: 'river', back: '강 <큰 & 긴>' },
      { front: 'library', back: '도서관' },
    ]);
  });
}

test('한글 파일: 암호·다른 형식·깨진 파일은 이유를 알려 준다', () => {
  assert.throws(() => readHangul(fixture('locked.hwp')), /암호가 걸린/);
  assert.throws(() => readHangul(fixture('locked.hwpx')), /암호가 걸린/);
  assert.throws(() => readHangul(new TextEncoder().encode('그냥 글자')), /한글 파일.*아니에요/);
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.throws(() => readHangul(fixture('words.hwp').subarray(0, 3000)), /읽지 못했어요|아니에요/);
    assert.throws(() => readHangul(fixture('words.hwpx').subarray(0, 3000)), /읽지 못했어요/);
  } finally { console.warn = warn; }
});

test('줄 나누기: 구분자가 있을 때만, 시각·하이픈 단어는 나누지 않는다', () => {
  assert.deepEqual(splitLine('apple - 사과'), { front: 'apple', back: '사과' });
  assert.deepEqual(splitLine('조선 건국: 1392년'), { front: '조선 건국', back: '1392년' });
  assert.deepEqual(splitLine('apple\t사과'), { front: 'apple', back: '사과' });
  assert.equal(splitLine('well-known'), null);
  assert.equal(splitLine('회의는 10:30에 시작'), null);
});

test('문제/답 형식과 줄 단위 방식', () => {
  const p = (text) => ({ type: 'p', text });
  assert.deepEqual(cardsFromBlocks([p('문제 1. 수도는?'), p('답: 서울'), p('그냥 문장')]), [{ front: '수도는?', back: '서울' }]);
  assert.deepEqual(cardsFromBlocks([p('가'), p('나'), p('다')], 'pairs'), [{ front: '가', back: '나' }, { front: '다', back: '' }]);
  assert.equal(cardsFromBlocks([p('가\n나')], 'lines').length, 2);
});

test('최근 작업: 카드나 초안을 고친 덱이 위로, 초안은 원본 카드를 대신한다', () => {
  const decks = [{ id: 'a', name: 'A', createdAt: 1 }, { id: 'b', name: 'B', createdAt: 2 }];
  const cards = [{ id: 'c1', deckId: 'a', createdAt: 3, updatedAt: 9 }, { id: 'c2', deckId: 'b', createdAt: 4 }];
  assert.deepEqual(decksByRecent(decks, cards).map((d) => d.id), ['a', 'b']);
  const drafts = [{ deckId: 'b', cardId: 'c2', at: 20 }, { deckId: 'gone', cardId: null, at: 30 }];
  assert.deepEqual(decksByRecent(decks, cards, drafts).map((d) => d.id), ['b', 'a']);
  assert.deepEqual(recentWork(decks, cards, drafts).map((r) => [r.cardId, r.draft]), [['c2', true], ['c1', false]]);
  assert.equal(agoLabel(0, 5 * 60000), '5분 전');
});
