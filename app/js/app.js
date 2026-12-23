import { h, toast, ask, askText, sheet } from './dom.js';
import { openStore, uid } from './store.js';
import { schedule, intervalLabel, isDue, isNew, bumpLog, streakOf, shuffle, GRADES } from './srs.js';
import { createPad, paintStatic, faceOf, COLORS, WIDTHS } from './draw.js';
import { buildBackup, parseBackup, mergeLogs, saveBlob, pickTextFile, pickFile } from './backup.js';
import { printDeck } from './print.js';
import { readHangul } from './hangul.js';
import { cardsFromBlocks, MODES } from './doc-cards.js';
import { decksByRecent, recentWork, agoLabel } from './recent.js';

const DECK_COLORS = ['#C85A2A', '#D6A21E', '#5E8A47', '#3A7F8C', '#7A5C99', '#B5476B'];

const ICONS = {
  back: 'M15 5l-7 7 7 7',
  plus: 'M12 5v14M5 12h14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  hl: 'M6 15l9-9 4 4-9 9H6zM4 21h10',
  eraser: 'M7 21h12M5 15l8-8 6 6-5 5H9z',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  check: 'M5 12l5 5 9-10',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  file: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  flip: 'M4 4v6h6M20 20v-6h-6M5 10a8 8 0 0114-3M19 14a8 8 0 01-14 3',
  play: 'M7 4l13 8-13 8z',
};
const icon = (name, size = 22) => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', name === 'play' ? 'currentColor' : 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name]);
  svg.append(p);
  return svg;
};

/**
 * SketchCard를 root 안에 마운트합니다. 단독 앱, Electron, iOS(Capacitor),
 * 그리고 이후 SketchTool 묶음 안에서 같은 코드로 동작하도록 옵션으로 분리했습니다.
 *  - dbName:      IndexedDB 이름 (다른 Sketch 앱과 충돌 방지)
 *  - routePrefix: 해시 라우트 접두어 (예: '/sketchcard' → #/sketchcard/deck/..)
 *  - storagePrefix: localStorage 키 접두어
 */
export async function mount(root, { dbName = 'sketchcard', routePrefix = '', storagePrefix = 'sketchcard.' } = {}) {
  const store = await openStore(dbName);
  let cleanup = null;
  let token = 0;
  let pendingImport = null; // 한글 파일에서 읽은 내용 (미리보기 화면용)
  // 작성 중인 카드: 저장을 누르지 않고 나가거나 앱이 꺼져도 이어서 쓸 수 있게 보관
  const drafts = (await store.getMeta('drafts')) || {};
  const deckIds = new Set((await store.listDecks()).map((d) => d.id));
  for (const [k, d] of Object.entries(drafts)) if (!deckIds.has(d.deckId)) delete drafts[k]; // 삭제된 덱의 초안 정리
  const draftKey = (deckId, cardId) => `${deckId}/${cardId || 'new'}`;
  const saveDrafts = () => store.setMeta('drafts', drafts);
  const dropDraft = (key) => { if (key in drafts) { delete drafts[key]; return saveDrafts(); } };
  const pref = {
    get reverse() { return localStorage.getItem(storagePrefix + 'reverse') === '1'; },
    set reverse(v) { localStorage.setItem(storagePrefix + 'reverse', v ? '1' : '0'); },
  };

  const go = (path) => { location.hash = '#' + routePrefix + path; };
  const view = (...nodes) => { root.replaceChildren(...nodes); root.scrollTop = 0; window.scrollTo(0, 0); };

  /* ───────────── 하단 탭 · 공통 조각 (SketchPDF와 같은 구조) ───────────── */
  const TABS = [
    { path: '/', emoji: '🏠', label: '홈' },
    { path: '/decks', emoji: '🗂️', label: '덱' },
    { path: '/search', emoji: '🔍', label: '검색' },
    { path: '/tools', emoji: '🧰', label: '도구' },
  ];
  let lastTab = '/'; // 덱에서 "뒤로"를 누르면 들어온 탭으로 돌아간다
  const link = (path) => `#${routePrefix}${path}`;
  const tabView = (active, ...kids) => {
    lastTab = active;
    view(
      h('main', { class: 'page tabbed' }, ...kids),
      h('nav', { class: 'tabbar', 'aria-label': '주요 메뉴' }, TABS.map((t) =>
        h('a', { class: 'tab' + (t.path === active ? ' on' : ''), href: link(t.path), 'aria-current': t.path === active ? 'page' : null },
          h('span', { class: 'tab-emoji', 'aria-hidden': 'true' }, t.emoji), h('span', null, t.label)))));
  };
  const loadAll = async () => {
    const [allDecks, cards, log] = await Promise.all([store.listDecks(), store.listCards(), store.getMeta('log')]);
    const draftList = Object.values(drafts);
    return { decks: decksByRecent(allDecks, cards, draftList), cards, log, draftList, now: Date.now() };
  };
  const thumb = (face, tag) => {
    const cv = h('canvas', { class: 'thumb-canvas' });
    requestAnimationFrame(() => paintStatic(cv, face));
    return h('span', { class: 'row-thumb' }, cv, tag);
  };
  const deckRow = (d, cards, now) => {
    const mine = cards.filter((c) => c.deckId === d.id);
    const due = mine.filter((c) => isDue(c, now)).length;
    return h('a', { class: 'deck', href: link('/deck/' + d.id), style: { '--deck': d.color } },
      h('span', { class: 'deck-chip', 'aria-hidden': 'true' }, [...d.name][0]),
      h('span', { class: 'deck-main' },
        h('span', { class: 'deck-name' }, d.name),
        h('span', { class: 'deck-sub' }, `카드 ${mine.length}장 · ${agoLabel(d.editedAt, now)} 편집`)),
      due > 0 ? h('span', { class: 'badge', 'aria-label': `오늘 공부할 카드 ${due}장` }, due) : h('span', { class: 'deck-done' }, mine.length ? '완료' : ''));
  };
  /** 최근 작업 한 줄. 누르면 바로 편집, ⋯는 메뉴 */
  const workRow = (w, now) => {
    const name = w.frontText ? w.frontText.replace(/\s+/g, ' ') : '손글씨 카드';
    const menu = () => sheet(name, [
      { icon: '✏️', label: '이어서 편집', onClick: () => go(`/edit/${w.deckId}/${w.cardId || 'new'}`) },
      { icon: '🗂️', label: `'${w.deckName}' 덱 열기`, onClick: () => go('/deck/' + w.deckId) },
      w.draft
        ? { icon: '🗑️', label: '작성 중인 내용 버리기', danger: true, onClick: async () => {
            if (!(await ask({ title: '작성 중인 내용을 버릴까요?', body: w.cardId ? '저장된 카드는 그대로 남아요.' : '지금까지 쓴 내용이 사라져요.', ok: '버리기', danger: true }))) return;
            await dropDraft(draftKey(w.deckId, w.cardId));
            route();
          } }
        : { icon: '🗑️', label: '카드 삭제', danger: true, onClick: async () => {
            const gone = await store.getCard(w.cardId);
            if (!gone || !(await ask({ title: '이 카드를 삭제할까요?', ok: '삭제', danger: true }))) return;
            await store.deleteCard(gone.id);
            route();
            toast('카드를 삭제했어요', { action: '실행 취소', ms: 8000, onAction: async () => { await store.putCard(gone); toast('복구했어요'); route(); } });
          } },
    ]);
    return h('div', { class: 'work' },
      h('a', { class: 'work-link', href: link(`/edit/${w.deckId}/${w.cardId || 'new'}`) },
        thumb(faceOf(w, 'front')),
        h('span', { class: 'work-main' },
          h('b', null, name),
          h('small', null, w.draft && h('span', { class: 'draft-tag' }, '작성 중'), `${w.deckName} · ${agoLabel(w.at, now)}`))),
      h('button', { class: 'icon-btn work-more', 'aria-label': `${name} 메뉴`, onclick: menu }, icon('more', 26)));
  };

  /** 덱을 골라야 하는 도구: 하나면 바로, 여러 개면 목록에서 고른다 */
  async function withDeck(title, run, { filter = () => true, none = '덱을 먼저 만들어 주세요' } = {}) {
    const { decks, cards, now } = await loadAll();
    const usable = decks.map((d) => ({ deck: d, cards: cards.filter((c) => c.deckId === d.id) })).filter((x) => filter(x.cards, now));
    if (!usable.length) return toast(none);
    const start = async (x) => run(await store.getDeck(x.deck.id), x.cards);
    if (usable.length === 1) return start(usable[0]);
    sheet(title, usable.map((x) => ({ icon: '🗂️', label: x.deck.name, onClick: () => start(x) })));
  }
  const hasCards = { filter: (cards) => cards.length > 0, none: '카드를 먼저 만들어 주세요' };
  async function newDeck() {
    const name = await askText({ title: '새 덱 이름', placeholder: '예: 영어 단어, 한국사 연표', ok: '만들기' });
    if (!name) return;
    const count = (await store.listDecks()).length;
    const deck = { id: uid(), name, color: DECK_COLORS[count % DECK_COLORS.length], createdAt: Date.now() };
    await store.putDeck(deck);
    go('/deck/' + deck.id);
  }
  const TOOLS = [
    { cat: '만들기', emoji: '🗂️', name: '새 덱', desc: '과목이나 주제별로 카드를 묶어요', run: newDeck },
    { cat: '만들기', emoji: '✍️', name: '카드 쓰기', desc: '앞면에 문제, 뒷면에 답을 손으로 써요', run: () => withDeck('어느 덱에 쓸까요?', (d) => go(`/edit/${d.id}/new`)) },
    { cat: '만들기', emoji: '📄', name: '한글 파일 가져오기', desc: 'hwp, hwpx의 표와 단어장을 카드로 바꿔요', run: () => importHangul(null) },
    { cat: '공부', emoji: '🎯', name: '오늘 공부', desc: '오늘 복습할 카드만 모아서 봐요', run: () => withDeck('어느 덱을 공부할까요?', (d) => go(`/study/${d.id}/due`), { filter: (cards, now) => cards.some((c) => isDue(c, now)), none: '오늘 공부할 카드가 없어요' }) },
    { cat: '공부', emoji: '🔀', name: '섞어서 연습', desc: '복습 일정과 상관없이 전체 카드를 섞어 봐요', run: () => withDeck('어느 덱을 연습할까요?', (d) => go(`/study/${d.id}/all`), hasCards) },
    { cat: '저장·공유', emoji: '🖨️', name: '인쇄 / PDF', desc: 'A4 한 장에 8장, 양면 인쇄에 맞춰요', run: () => withDeck('어느 덱을 인쇄할까요?', printDeck, hasCards) },
    { cat: '저장·공유', emoji: '📤', name: '덱 내보내기', desc: '덱 하나를 파일로 저장하거나 공유해요', run: () => withDeck('어느 덱을 내보낼까요?', exportDeck) },
    { cat: '저장·공유', emoji: '⬇️', name: '전체 백업 저장', desc: '모든 덱과 공부 기록을 파일 하나로 저장해요', run: () => exportAll() },
    { cat: '저장·공유', emoji: '⬆️', name: '백업 불러오기', desc: '저장해 둔 백업이나 받은 덱을 가져와요', run: () => importBackup() },
    { cat: '안내', emoji: '💡', name: '사용법', desc: '쓰는 방법과 무료 기능을 안내해요', run: () => showHelp() },
  ];
  const tool = (name) => TOOLS.find((x) => x.name === name);
  const toolCard = (x) => h('button', { class: 'tool-card', onclick: () => x.run() },
    h('span', { class: 'tool-icon', 'aria-hidden': 'true' }, x.emoji), h('b', null, x.name), h('span', { class: 'tool-desc' }, x.desc));

  const bar = ({ left, title, right }) =>
    h('header', { class: 'topbar' },
      h('div', { class: 'topbar-side' }, left),
      title ? h('h1', { class: 'topbar-title' }, title) : h('span'),
      h('div', { class: 'topbar-side right' }, right));
  const backBtn = (onClick) =>
    h('button', { class: 'back-btn', 'aria-label': '뒤로', onclick: onClick }, icon('back', 20), '뒤로');

  /* ───────────── 홈 ───────────── */
  async function renderHome() {
    const t = token;
    const { decks, cards, draftList, now } = await loadAll();
    if (t !== token) return;
    const due = cards.filter((c) => isDue(c, now)).length;
    const work = recentWork(decks, cards, draftList, Infinity);
    const PAGE = 30;

    const guides = [
      due > 0 && { emoji: '🎯', title: `오늘 공부할 카드 ${due}장`, body: '지금 복습하면 오래 기억할 수 있어요. 눌러서 바로 시작하세요.', run: tool('오늘 공부').run },
      { emoji: '✍️', title: '손으로 쓰면 더 오래 남아요', body: '앞면에 문제를, 뒷면에 답을 직접 써서 나만의 카드를 만드세요.', run: decks.length ? tool('카드 쓰기').run : newDeck },
      { emoji: '📄', title: '한글 단어장을 카드로', body: 'hwp, hwpx 파일의 표를 읽어서 한 번에 카드로 만들어요.', run: tool('한글 파일 가져오기').run },
      { emoji: '🖨️', title: '종이 카드로 인쇄', body: 'A4 한 장에 8장씩, 양면 인쇄에 맞춰 배치해요.', run: tool('인쇄 / PDF').run },
    ].filter(Boolean);
    const quick = [['새 덱', '새 덱'], ['카드 쓰기', '카드 쓰기'], ['오늘 공부', '오늘 공부'], ['한글 파일 가져오기', '한글 파일'], ['섞어서 연습', '섞어서 연습'], ['인쇄 / PDF', '인쇄']];

    const list = h('div', { class: 'rows' });
    const more = h('button', { class: 'btn', onclick: () => addRows() }, '더 보기');
    const addRows = () => {
      const from = list.childElementCount;
      list.append(...work.slice(from, from + PAGE).map((w) => workRow(w, now)));
      more.hidden = list.childElementCount >= work.length;
    };
    addRows();

    tabView('/',
      h('div', { class: 'brand' }, logoSvg(), h('span', null, 'SketchCard')),
      h('h1', { class: 'hero-title' }, '환영합니다'),
      h('div', { class: 'guides hscroll' }, guides.map((g) =>
        h('button', { class: 'guide', onclick: () => g.run() },
          h('span', { class: 'guide-art', 'aria-hidden': 'true' }, g.emoji),
          h('span', { class: 'guide-main' }, h('b', null, g.title), h('span', null, g.body))))),
      h('h2', { class: 'ask-title' }, '무엇을 하시겠습니까?'),
      h('div', { class: 'quick hscroll' }, quick.map(([name, label]) =>
        h('button', { class: 'quick-item', onclick: () => tool(name).run() },
          h('span', { class: 'quick-tile', 'aria-hidden': 'true' }, tool(name).emoji), h('span', null, label)))),
      h('h2', { class: 'underlined' }, '최근 작업'),
      work.length ? list : h('div', { class: 'blank' },
        h('p', null, decks.length ? '아직 쓴 카드가 없어요. 덱을 열어 첫 카드를 써 보세요.' : '아직 만든 카드가 없어요. 덱을 만들면 최근에 쓴 카드가 여기에 모두 나타나요.'),
        !decks.length && h('button', { class: 'btn primary big', onclick: newDeck }, '첫 덱 만들기')),
      more,
    );
  }

  /* ───────────── 덱 목록 ───────────── */
  async function renderDecks() {
    const t = token;
    const { decks, cards, log, now } = await loadAll();
    if (t !== token) return;
    const due = cards.filter((c) => isDue(c, now)).length;
    const place = (emoji, label, run) => h('button', { class: 'place', onclick: () => run() },
      h('span', { class: 'place-icon', 'aria-hidden': 'true' }, emoji), h('span', null, label), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
    tabView('/decks',
      h('h1', { class: 'hero-title' }, '덱'),
      h('section', { class: 'stats', 'aria-label': '오늘의 학습 현황' },
        stat(due, '오늘 할 공부', due > 0), stat(streakOf(log), '연속 공부(일)'), stat(cards.length, '전체 카드')),
      h('div', { class: 'places' },
        place('➕', '새 덱 만들기', newDeck),
        place('📄', '한글 파일에서 가져오기', tool('한글 파일 가져오기').run),
        place('⬆️', '백업 파일 불러오기', tool('백업 불러오기').run)),
      h('h2', { class: 'small-title' }, '이 앱에 저장된 덱'),
      decks.length ? h('div', { class: 'deck-list' }, decks.map((d) => deckRow(d, cards, now))) : h('p', { class: 'blank' }, '저장된 덱이 없어요'),
    );
  }

  /* ───────────── 검색 ───────────── */
  let searchText = '';
  async function renderSearch() {
    const t = token;
    const { decks, cards, now } = await loadAll();
    if (t !== token) return;
    const names = new Map(decks.map((d) => [d.id, d.name]));
    const MAX = 50;
    const results = h('div', { class: 'results', 'aria-live': 'polite' });
    const input = h('input', { class: 'search', type: 'search', placeholder: '덱, 카드 글자, 도구 검색', 'aria-label': '검색', autocomplete: 'off', oninput: () => { searchText = input.value; update(); } });
    input.value = searchText;
    const norm = (x) => (x || '').normalize('NFC').toLowerCase().replace(/\s+/g, '');
    function update() {
      const q = norm(searchText);
      if (!q) return results.replaceChildren(h('p', { class: 'blank' }, '찾고 싶은 덱 이름이나 카드에 넣은 글자를 입력하세요. 손으로 쓴 글씨는 검색되지 않아요.'));
      const has = (...xs) => xs.some((x) => norm(x).includes(q));
      const foundTools = TOOLS.filter((x) => has(x.name, x.desc));
      const foundDecks = decks.filter((d) => has(d.name));
      const foundCards = cards.filter((c) => has(c.frontText, c.backText));
      const section = (title, body) => [h('h2', { class: 'small-title' }, title), body];
      results.replaceChildren(...[
        foundDecks.length && section('덱', h('div', { class: 'deck-list' }, foundDecks.map((d) => deckRow(d, cards, now)))),
        foundCards.length && section(`카드 ${foundCards.length}장`, h('div', { class: 'rows' }, foundCards.slice(0, MAX).map((c) =>
          h('a', { class: 'work-link', href: link(`/edit/${c.deckId}/${c.id}`) },
            thumb(faceOf(c, 'front')),
            h('span', { class: 'work-main' }, h('b', null, c.frontText || '손글씨 카드'), h('small', null, [c.backText, names.get(c.deckId)].filter(Boolean).join(' · '))))))),
        foundCards.length > MAX && [h('p', { class: 'muted' }, `처음 ${MAX}장만 표시했어요. 검색어를 더 길게 써 보세요.`)],
        foundTools.length && section('도구', h('div', { class: 'tool-grid' }, foundTools.map(toolCard))),
      ].filter(Boolean).flat());
      if (!results.childElementCount) results.replaceChildren(h('p', { class: 'blank' }, `'${searchText.trim()}' 검색 결과가 없어요`));
    }
    tabView('/search', h('h1', { class: 'sr-only' }, '검색'), input, results);
    update();
  }

  /* ───────────── 도구 ───────────── */
  let toolCat = '전체';
  function renderTools() {
    const cats = ['전체', ...new Set(TOOLS.map((x) => x.cat))];
    const grid = h('div', { class: 'tool-grid' });
    const catBtns = cats.map((c) => h('button', { class: 'cat', onclick: () => { toolCat = c; draw(); } }, c));
    const draw = () => {
      catBtns.forEach((b, i) => { b.classList.toggle('on', cats[i] === toolCat); b.setAttribute('aria-pressed', String(cats[i] === toolCat)); });
      grid.replaceChildren(...TOOLS.filter((x) => toolCat === '전체' || x.cat === toolCat).map(toolCard));
    };
    draw();
    tabView('/tools', h('h1', { class: 'hero-title' }, '도구'), h('div', { class: 'cats hscroll', role: 'group', 'aria-label': '도구 종류' }, catBtns), grid);
  }

  const stat = (n, label, hot) => h('div', { class: 'stat' + (hot ? ' hot' : '') }, h('b', null, n), h('span', null, label));

  /* ───────────── 덱 ───────────── */
  async function renderDeck(deckId) {
    const t = token;
    const deck = await store.getDeck(deckId);
    if (!deck) return go('/');
    const cards = await store.listCards(deckId);
    if (t !== token) return;
    const now = Date.now();
    const due = cards.filter((c) => isDue(c, now));
    const fresh = cards.filter(isNew).length;

    const rename = async () => {
      const name = await askText({ title: '덱 이름 바꾸기', value: deck.name, ok: '저장' });
      if (name) { await store.putDeck({ ...deck, name, updatedAt: Date.now() }); renderDeck(deckId); }
    };
    const remove = async () => {
      if (!(await ask({ title: `'${deck.name}' 덱을 삭제할까요?`, body: `카드 ${cards.length}장이 함께 삭제돼요. 삭제 직후에는 되돌릴 수 있어요.`, ok: '삭제', danger: true }))) return;
      await store.deleteDeck(deckId);
      go(lastTab);
      toast('덱을 삭제했어요', {
        action: '실행 취소',
        ms: 8000,
        onAction: async () => { await store.mergeAll({ decks: [deck], cards }); toast('복구했어요'); route(); },
      });
    };
    const menu = () =>
      sheet(deck.name, [
        { icon: '✏️', label: '이름 바꾸기', onClick: rename },
        { icon: '📄', label: '한글 파일에서 카드 가져오기 (.hwp, .hwpx)', onClick: () => importHangul(deckId) },
        { icon: '🖨️', label: '인쇄 / PDF로 저장', onClick: () => cards.length ? printDeck(deck, cards) : toast('카드를 먼저 만들어 주세요') },
        { icon: '📤', label: '이 덱만 내보내기 (.json)', onClick: () => exportDeck(deck, cards) },
        { icon: '🗑️', label: '덱 삭제', danger: true, onClick: remove },
      ]);

    const reverse = h('input', { type: 'checkbox', id: 'rev', checked: pref.reverse || null, onchange: (e) => { pref.reverse = e.target.checked; } });
    reverse.checked = pref.reverse;

    const startDue = () => go(`/study/${deckId}/due`);
    const startAll = () => go(`/study/${deckId}/all`);

    view(
      bar({ left: backBtn(() => go(lastTab)), right: h('button', { class: 'icon-btn', 'aria-label': '덱 메뉴', onclick: menu }, icon('more')) }),
      h('main', { class: 'page' },
        h('h1', { class: 'work-title' }, deck.name),
        h('section', { class: 'study-card', style: { '--deck': deck.color } },
          cards.length === 0
            ? [h('h2', null, '아직 카드가 없어요'), h('p', null, '카드를 추가하면 바로 공부할 수 있어요.')]
            : due.length > 0
              ? [h('h2', null, `오늘 공부할 카드 ${due.length}장`), h('p', null, `복습 ${due.length - fresh}장 · 새 카드 ${fresh}장`),
                 h('button', { class: 'btn primary big', onclick: startDue }, icon('play', 18), ' 공부 시작')]
              : [h('h2', null, '오늘 공부를 모두 마쳤어요 🎉'), h('p', null, '그래도 더 하고 싶다면 전체 카드를 섞어서 연습할 수 있어요.')],
          cards.length > 0 && h('button', { class: 'btn ' + (due.length ? 'ghost' : 'primary big'), onclick: startAll }, icon('flip', 18), ' 전체 카드 섞어서 연습'),
          cards.length > 0 && h('label', { class: 'check', for: 'rev' }, reverse, h('span', null, '뒷면(답)부터 보기')),
        ),
        h('div', { class: 'section-head' },
          h('h2', null, `카드 ${cards.length}장`),
          h('button', { class: 'btn small primary', onclick: () => go(`/edit/${deckId}/new`) }, icon('plus', 18), ' 카드 추가')),
        cards.length
          ? h('div', { class: 'grid' }, cards.map((c) => {
              const cv = h('canvas', { class: 'thumb-canvas' });
              const el = h('button', { class: 'thumb', 'aria-label': '카드 편집', onclick: () => go(`/edit/${deckId}/${c.id}`) },
                cv, isDue(c, now) && h('span', { class: 'dot', title: '오늘 공부할 카드' }));
              requestAnimationFrame(() => paintStatic(cv, faceOf(c, 'front')));
              return el;
            }))
          : h('div', { class: 'hint-box' }, '오른쪽 위의 “카드 추가”를 눌러 첫 카드를 만들어 보세요. 한글 파일(.hwp, .hwpx)이 있다면 오른쪽 위 메뉴에서 가져올 수 있어요.'),
      ),
    );
  }

  /* ───────────── 카드 편집 ───────────── */
  async function renderEdit(deckId, cardId) {
    const t = token;
    const deck = await store.getDeck(deckId);
    if (!deck) return go('/');
    let card = cardId === 'new' ? null : await store.getCard(cardId);
    if (cardId !== 'new' && !card) return go('/deck/' + deckId);
    if (t !== token) return;

    let key = draftKey(deckId, card && card.id);
    const draft = drafts[key];
    const source = draft || card;
    const blank = () => ({ strokes: [], text: '' });
    const sides = { front: source ? faceOf(source, 'front') : blank(), back: source ? faceOf(source, 'back') : blank() };
    let side = draft ? draft.side : 'front';
    let dirty = !!draft;
    const isEmpty = (f) => !f.strokes.length && !f.text;
    const fields = () => ({ front: sides.front.strokes, frontText: sides.front.text, back: sides.back.strokes, backText: sides.back.text });

    let draftTimer = 0;
    const keepDraft = () => {
      clearTimeout(draftTimer);
      draftTimer = 0;
      sides[side] = pad.getFace();
      if (!card && isEmpty(sides.front) && isEmpty(sides.back)) return dropDraft(key);
      drafts[key] = { deckId, cardId: card ? card.id : null, ...fields(), side, at: Date.now() };
      return saveDrafts();
    };
    const flushDraft = () => { if (draftTimer) keepDraft(); };
    const discardDraft = () => { clearTimeout(draftTimer); draftTimer = 0; dirty = false; return dropDraft(key); };
    const onHide = () => { if (document.hidden) flushDraft(); };

    const canvas = h('canvas', { class: 'pad-canvas', 'aria-label': '손글씨 캔버스' });
    const pad = createPad(canvas, { onChange: () => { dirty = true; clearTimeout(draftTimer); draftTimer = setTimeout(keepDraft, 400); sync(); } });
    pad.setFace(sides[side]);

    const tabs = {
      front: h('button', { class: 'seg', role: 'tab', onclick: () => switchSide('front') }, '앞면 (문제)'),
      back: h('button', { class: 'seg', role: 'tab', onclick: () => switchSide('back') }, '뒷면 (답)'),
    };
    const undoBtn = h('button', { class: 'tool', 'aria-label': '되돌리기', onclick: () => pad.undo() }, icon('undo'), h('span', null, '되돌리기'));
    const redoBtn = h('button', { class: 'tool', 'aria-label': '다시 실행', onclick: () => pad.redo() }, icon('redo'), h('span', null, '다시'));
    const sideLabel = h('span', { class: 'pad-label' });

    function sync() {
      for (const k of ['front', 'back']) {
        tabs[k].setAttribute('aria-selected', String(k === side));
        tabs[k].classList.toggle('on', k === side);
      }
      sideLabel.textContent = side === 'front' ? '앞면' : '뒷면';
      undoBtn.disabled = !pad.canUndo();
      redoBtn.disabled = !pad.canRedo();
    }
    function switchSide(next) {
      if (next === side) return;
      sides[side] = pad.getFace();
      side = next;
      pad.setFace(sides[side]);
      sync();
    }

    const toolButtons = {};
    let color = COLORS[0];
    const pickColor = (c) => {
      color = c;
      pad.setColor(c);
      colorBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(COLORS[i] === c)));
    };
    const setTool = (name) => {
      pad.setTool(name);
      if (name === 'hl' && color === COLORS[0]) pickColor(COLORS[5]); // 형광펜은 노란색이 기본
      for (const [k, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', String(k === name));
    };
    const mkTool = (name, ic, label) => (toolButtons[name] = h('button', { class: 'tool', 'aria-pressed': 'false', onclick: () => setTool(name) }, icon(ic), h('span', null, label)));
    const toolRow = h('div', { class: 'toolrow', role: 'toolbar', 'aria-label': '도구' },
      mkTool('pen', 'pen', '펜'), mkTool('hl', 'hl', '형광펜'), mkTool('eraser', 'eraser', '지우개'),
      h('button', { class: 'tool', 'aria-label': '글자 입력', onclick: async () => {
        const at = side;
        const text = await askText({ title: `${side === 'front' ? '앞면' : '뒷면'} 글자`, value: pad.getFace().text, placeholder: '키보드로 쓸 내용을 입력하세요', ok: '넣기', maxlength: 600, multiline: true });
        if (text != null && at === side) pad.setText(text);
      } }, icon('text'), h('span', null, '글자')),
      h('span', { class: 'sep' }), undoBtn, redoBtn,
      h('button', { class: 'tool', 'aria-label': '이 면 모두 지우기', onclick: async () => {
        if (isEmpty(pad.getFace())) return;
        if (await ask({ title: `${side === 'front' ? '앞면' : '뒷면'}을 모두 지울까요?`, body: '지운 뒤에도 “되돌리기”로 복구할 수 있어요.', ok: '모두 지우기', danger: true })) pad.clear();
      } }, icon('trash'), h('span', null, '모두 지우기')));

    const colorBtns = COLORS.map((c, i) => {
      return h('button', { class: 'swatch', style: { '--c': c }, 'aria-label': `색상 ${i + 1}`, 'aria-pressed': String(i === 0), onclick: () => {
        pickColor(c);
        if (toolButtons.eraser.getAttribute('aria-pressed') === 'true') setTool('pen');
      } });
    });
    const widthBtns = Object.entries(WIDTHS).map(([k, w]) => {
      const b = h('button', { class: 'wbtn', 'aria-label': { S: '가는 선', M: '보통 선', L: '굵은 선' }[k], 'aria-pressed': String(k === 'M'), onclick: () => {
        pad.setWidth(w);
        widthBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      } }, h('i', { style: { height: Math.max(2, w / 1.5) + 'px' } }));
      return b;
    });
    setTool('pen');

    async function save() {
      sides[side] = pad.getFace();
      if (isEmpty(sides.front)) { switchSide('front'); toast('앞면에 먼저 글씨를 써 주세요'); return false; }
      if (isEmpty(sides.back)) {
        switchSide('back');
        if (!(await ask({ title: '뒷면이 비어 있어요', body: '답을 쓰지 않고 저장할까요?', ok: '그대로 저장', cancel: '뒷면 쓰기' }))) return false;
      }
      const next = card
        ? { ...card, ...fields(), updatedAt: Date.now() }
        : { id: uid(), deckId, ...fields(), createdAt: Date.now(), updatedAt: Date.now(), srs: null };
      await store.putCard(next);
      await discardDraft();
      card = next;
      return true;
    }
    const leave = () => {
      if (dirty) { flushDraft(); if (drafts[key]) toast('작성 중인 내용을 보관했어요. 홈에서 이어서 쓸 수 있어요'); }
      go('/deck/' + deckId);
    };
    const del = async () => {
      if (!card) {
        if (dirty && !(await ask({ title: '쓰던 카드를 버릴까요?', body: '지금까지 쓴 내용이 사라져요.', ok: '버리기', cancel: '계속 쓰기', danger: true }))) return;
        await discardDraft();
        go('/deck/' + deckId);
        return;
      }
      if (!(await ask({ title: '이 카드를 삭제할까요?', ok: '삭제', danger: true }))) return;
      const gone = card;
      await discardDraft();
      await store.deleteCard(gone.id);
      go('/deck/' + deckId);
      toast('카드를 삭제했어요', { action: '실행 취소', ms: 8000, onAction: async () => { await store.putCard(gone); toast('복구했어요'); route(); } });
    };

    const onKey = (e) => {
      if (e.target.matches('input,textarea')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? pad.redo() : pad.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); pad.redo(); }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', onHide);
    cleanup = () => {
      flushDraft();
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onHide);
      pad.destroy();
    };

    view(
      bar({
        left: backBtn(leave),
        title: card ? '카드 편집' : '새 카드',
        right: h('button', { class: 'btn small primary', onclick: async () => { if (await save()) { go('/deck/' + deckId); toast('저장했어요'); } } }, icon('check', 18), ' 저장'),
      }),
      h('main', { class: 'page editor' },
        h('div', { class: 'segs', role: 'tablist', 'aria-label': '카드 면' }, tabs.front, tabs.back),
        h('div', { class: 'pad' }, canvas, sideLabel),
        h('div', { class: 'palette' },
          h('div', { class: 'swatches', role: 'group', 'aria-label': '색상' }, colorBtns),
          h('div', { class: 'widths', role: 'group', 'aria-label': '굵기' }, widthBtns)),
        toolRow,
        h('div', { class: 'editor-actions' },
          h('button', { class: 'btn ghost', onclick: del }, icon('trash', 18), card ? ' 카드 삭제' : ' 취소'),
          h('button', { class: 'btn', onclick: async () => {
            if (!(await save())) return;
            if (cardId !== 'new') { go(`/edit/${deckId}/new`); toast('저장했어요. 다음 카드를 써 보세요'); return; }
            card = null; key = draftKey(deckId, null); sides.front = blank(); sides.back = blank(); side = 'front'; pad.setFace(blank()); sync();
            toast('저장했어요. 다음 카드를 써 보세요');
          } }, icon('plus', 18), ' 저장하고 다음 카드')),
        h('p', { class: 'tip' }, '💡 애플 펜슬은 힘을 줄수록 굵어지고, 펜슬을 쓰는 동안 손바닥은 무시돼요.'),
      ),
    );
    sync();
    if (draft) {
      toast('작성하던 내용을 이어서 불러왔어요', card ? { action: '저장된 카드로', onAction: async () => { await discardDraft(); route(); } } : {});
    }
  }

  /* ───────────── 공부 ───────────── */
  async function renderStudy(deckId, mode) {
    const t = token;
    const deck = await store.getDeck(deckId);
    if (!deck) return go('/');
    const all = await store.listCards(deckId);
    if (t !== token) return;
    const now = Date.now();
    const practice = mode === 'all';
    let queue = practice
      ? shuffle(all)
      : all.filter((c) => isDue(c, now)).sort((a, b) => (a.srs ? a.srs.due : Infinity) - (b.srs ? b.srs.due : Infinity));
    if (!queue.length) { toast(all.length ? '오늘 공부할 카드가 없어요' : '카드를 먼저 만들어 주세요'); return go('/deck/' + deckId); }

    const total = queue.length;
    let finished = 0;
    let relearn = 0;
    let flipped = false;
    let log = (await store.getMeta('log')) || {};

    const progress = h('div', { class: 'progress-fill' });
    const counter = h('span', { class: 'counter' });
    const frontFace = h('div', { class: 'face front' });
    const backFace = h('div', { class: 'face back' });
    const inner = h('div', { class: 'flip-inner' }, frontFace, backFace);
    const flip = h('div', { class: 'flip', role: 'button', tabindex: '0', 'aria-label': '카드 뒤집기', onclick: () => reveal() }, inner);
    const controls = h('div', { class: 'study-controls' });

    function paintFace(face, content) {
      const cv = h('canvas', { class: 'face-canvas' });
      face.replaceChildren(cv, h('span', { class: 'face-tag' }, face === frontFace ? '문제' : '답'));
      requestAnimationFrame(() => paintStatic(cv, content));
    }
    function showCard() {
      const c = queue[0];
      const [first, second] = (pref.reverse ? ['back', 'front'] : ['front', 'back']).map((x) => faceOf(c, x));
      // 다음 카드의 답이 뒤집히는 순간 보이지 않도록 애니메이션 없이 되돌린다
      inner.style.transition = 'none';
      flipped = false;
      flip.classList.remove('flipped');
      void inner.offsetWidth;
      inner.style.transition = '';
      paintFace(frontFace, first);
      paintFace(backFace, second);
      counter.textContent = `${Math.min(finished + 1, total)} / ${total}`;
      progress.style.width = `${(finished / total) * 100}%`;
      renderControls();
    }
    function reveal() {
      if (flipped) return;
      flipped = true;
      flip.classList.add('flipped');
      renderControls();
    }
    function renderControls() {
      if (!flipped) {
        controls.replaceChildren(h('button', { class: 'btn primary big wide', onclick: reveal }, icon('flip', 20), ' 답 확인하기', h('kbd', null, 'Space')));
        return;
      }
      const c = queue[0];
      controls.replaceChildren(
        h('div', { class: 'grades', role: 'group', 'aria-label': '얼마나 잘 기억했나요?' },
          GRADES.map((g) =>
            h('button', { class: 'grade g' + g.id, onclick: () => grade(g.id) },
              h('b', null, g.label),
              h('small', null, practice ? (g.id === 0 ? '다시 보기' : '통과') : intervalLabel(c.srs, g.id)),
              h('kbd', null, g.id + 1)))),
      );
    }
    function grade(g) {
      if (!flipped) return;
      flipped = false; // 저장을 기다리는 동안 같은 카드가 두 번 채점되지 않도록 즉시 잠금
      const c = queue.shift();
      if (!practice) c.srs = schedule(c.srs, g);
      log = bumpLog(log);
      if (g === 0) { queue.push(c); relearn++; } else finished++;
      const saves = Promise.all([!practice && store.putCard(c), store.setMeta('log', log)]);
      if (!queue.length) { saves.then(summary); return; }
      showCard();
    }
    function summary() {
      cleanup && cleanup();
      cleanup = null;
      view(
        bar({ left: backBtn(() => go('/deck/' + deckId)), title: deck.name, right: null }),
        h('main', { class: 'page center' },
          h('div', { class: 'celebrate', 'aria-hidden': 'true' }, '🎉'),
          h('h2', null, '오늘 공부 끝!'),
          h('p', null, `${total}장을 공부했어요${relearn ? ` (다시 본 횟수 ${relearn}번)` : ''}.`),
          h('div', { class: 'stats' }, stat(streakOf(log), '연속 공부(일)'), stat(total, '이번에 공부한 카드')),
          h('div', { class: 'col' },
            h('button', { class: 'btn primary big', onclick: () => go('/deck/' + deckId) }, '덱으로 돌아가기'),
            h('button', { class: 'btn ghost', onclick: () => { go('/study/' + deckId + '/all'); } }, '전체 섞어서 한 번 더')),
        ),
      );
    }

    const onKey = (e) => {
      if (e.target.matches('input,textarea') || e.metaKey || e.ctrlKey) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); reveal(); }
      else if (flipped && /^[1-4]$/.test(e.key)) grade(Number(e.key) - 1);
      else if (e.key === 'Escape') go('/deck/' + deckId);
    };
    document.addEventListener('keydown', onKey);
    cleanup = () => document.removeEventListener('keydown', onKey);

    view(
      bar({ left: h('button', { class: 'back-btn', 'aria-label': '공부 그만하기', onclick: () => go('/deck/' + deckId) }, icon('back', 20), '뒤로'), title: deck.name, right: counter }),
      h('div', { class: 'progress', role: 'progressbar', 'aria-label': '진행률' }, progress),
      h('main', { class: 'page study' },
        practice && h('div', { class: 'hint-box small' }, '연습 모드: 복습 일정에는 영향을 주지 않아요.'),
        flip,
        h('p', { class: 'flip-hint' }, flipped ? '' : '카드를 눌러도 뒤집혀요'),
        controls),
    );
    showCard();
  }

  /* ───────────── 한글 파일 가져오기 ───────────── */
  async function importHangul(deckId) {
    const file = await pickFile('.hwp,.hwpx');
    if (!file) return;
    if (file.size > 100 * 1024 * 1024) return toast('파일이 너무 커요 (100MB까지 읽을 수 있어요)');
    try {
      const blocks = readHangul(new Uint8Array(await file.arrayBuffer()));
      if (!blocks.length) return toast('이 파일에서 글자를 찾지 못했어요. 그림으로 된 글자는 읽을 수 없어요', { ms: 7000 });
      pendingImport = { deckId, name: file.name.replace(/\.hwpx?$/i, '').normalize('NFC').slice(0, 40) || '한글 문서', blocks };
      go('/import');
    } catch (e) {
      toast(e.message, { ms: 7000 });
    }
  }

  async function renderImport() {
    if (!pendingImport) return go('/'); // 새로고침하면 읽은 내용이 없으므로 홈으로
    const t = token;
    const { deckId, name, blocks } = pendingImport;
    const deck = deckId ? await store.getDeck(deckId) : null;
    if (t !== token) return;
    let mode = cardsFromBlocks(blocks).length ? 'auto' : 'pairs';
    let swap = false;
    let items = [];
    const PREVIEW = 200;

    const list = h('div', { class: 'import-list' });
    const note = h('p', { class: 'muted' });
    const addBtn = h('button', { class: 'btn primary big wide', onclick: () => add() });
    const segs = MODES.map((m) => h('button', { class: 'seg', role: 'tab', onclick: () => { mode = m.key; rebuild(); } }, m.label));
    const picked = () => items.filter((x) => x.on);
    const syncButton = () => {
      const n = picked().length;
      addBtn.textContent = n ? `카드 ${n}장 만들기` : '만들 카드를 골라 주세요';
      addBtn.disabled = !n;
    };
    const rebuild = () => {
      segs.forEach((b, i) => { const on = MODES[i].key === mode; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      items = cardsFromBlocks(blocks, mode).map((c) => ({ ...c, on: true }));
      note.textContent = {
        auto: '표의 첫 칸을 앞면, 나머지를 뒷면으로 넣어요. “단어 - 뜻”, “문제: / 답:” 형식도 알아봐요.',
        pairs: '첫 줄은 앞면, 다음 줄은 뒷면으로 번갈아 넣어요.',
        lines: '한 줄을 카드 한 장의 앞면으로 넣어요. 뒷면은 나중에 직접 써 보세요.',
      }[mode];
      draw();
    };
    const draw = () => {
      list.replaceChildren(
        ...items.slice(0, PREVIEW).map((it) => {
          const box = h('input', { type: 'checkbox', onchange: (e) => { it.on = e.target.checked; syncButton(); } });
          box.checked = it.on;
          const [a, b] = swap ? [it.back, it.front] : [it.front, it.back];
          return h('label', { class: 'import-item' }, box, h('span', { class: 'import-front' }, a || '(비어 있음)'), h('span', { class: 'import-back' }, b || '(비어 있음)'));
        }),
        items.length > PREVIEW ? h('p', { class: 'hint-box small' }, `나머지 ${items.length - PREVIEW}장은 줄여서 표시했어요. 만들 때는 모두 들어가요.`) : '',
        items.length ? '' : h('div', { class: 'hint-box' }, '이 방식으로는 카드를 찾지 못했어요. 위에서 다른 방식을 골라 보세요.'),
      );
      syncButton();
    };
    async function add() {
      addBtn.disabled = true;
      const now = Date.now();
      const chosen = picked().map((x) => (swap ? { front: x.back, back: x.front } : x)).filter((x) => x.front);
      if (!chosen.length) { toast('앞면이 모두 비어 있어요. 앞뒤 바꾸기를 꺼 주세요'); syncButton(); return; }
      const target = deck || { id: uid(), name, color: DECK_COLORS[(await store.listDecks()).length % DECK_COLORS.length], createdAt: now };
      const cards = chosen.map((x, i) => ({ id: uid(), deckId: target.id, front: [], back: [], frontText: x.front, backText: x.back, createdAt: now + i, updatedAt: now, srs: null }));
      await store.mergeAll({ decks: [target], cards });
      pendingImport = null;
      go('/deck/' + target.id);
      toast(`카드 ${cards.length}장을 만들었어요`);
    }

    view(
      bar({ left: backBtn(() => { pendingImport = null; go(deck ? '/deck/' + deck.id : lastTab); }) }),
      h('main', { class: 'page' },
        h('h1', { class: 'work-title' }, '한글 파일에서 가져오기'),
        h('p', null, h('b', null, name), deck ? ` → '${deck.name}' 덱에 추가` : ' → 새 덱으로 만들기'),
        h('div', { class: 'segs three', role: 'tablist', 'aria-label': '카드로 나누는 방식' }, segs),
        note,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (e) => { swap = e.target.checked; draw(); } }), h('span', null, '앞뒤 바꾸기')),
        list,
        h('div', { class: 'import-actions' }, addBtn)),
    );
    rebuild();
  }

  /* ───────────── 백업 / 도움말 ───────────── */
  async function exportAll() {
    const [decks, cards, log] = await Promise.all([store.listDecks(), store.listCards(), store.getMeta('log')]);
    if (!decks.length) return toast('저장할 덱이 아직 없어요');
    const blob = new Blob([JSON.stringify(buildBackup({ decks, cards, log }))], { type: 'application/json' });
    const stamp = new Date().toISOString().slice(0, 10);
    if (await saveBlob(blob, `SketchCard-백업-${stamp}.json`)) toast(`덱 ${decks.length}개, 카드 ${cards.length}장을 저장했어요`);
  }
  async function exportDeck(deck, cards) {
    const blob = new Blob([JSON.stringify(buildBackup({ decks: [deck], cards, log: {} }))], { type: 'application/json' });
    if (await saveBlob(blob, `SketchCard-${deck.name}.json`)) toast('덱 파일을 저장했어요. 다른 기기에서 “백업 불러오기”로 열 수 있어요');
  }
  async function importBackup() {
    const text = await pickTextFile();
    if (text == null) return;
    try {
      const data = parseBackup(text);
      if (!data.decks.length) return toast('불러올 덱이 없는 파일이에요');
      await store.mergeAll(data);
      await store.setMeta('log', mergeLogs(await store.getMeta('log'), data.log));
      toast(`덱 ${data.decks.length}개, 카드 ${data.cards.length}장을 불러왔어요`);
      route();
    } catch (e) {
      toast(e.message, { ms: 7000 });
    }
  }
  function showHelp() {
    ask({
      title: 'SketchCard 사용법',
      ok: '알겠어요',
      cancel: null,
      body: h('div', { class: 'help' },
        h('p', null, h('b', null, '모든 기능이 무료예요.'), ' 광고도, 카드 개수 제한도, 로그인도 없어요.'),
        h('ul', null,
          h('li', null, '덱·카드 무제한, 펜 · 형광펜 · 지우개 · 6가지 색'),
          h('li', null, '복습 일정 자동 관리 (헷갈린 카드는 더 자주)'),
          h('li', null, '뒷면부터 보기, 전체 섞어서 연습'),
          h('li', null, '한글 파일(.hwp, .hwpx)의 표·단어장을 카드로 가져오기'),
          h('li', null, '쓰던 카드는 자동 보관, 홈의 “최근 작업”에서 이어서 쓰기'),
          h('li', null, '덱 이름과 카드에 넣은 글자 검색'),
          h('li', null, '인쇄 / PDF 저장 (A4 한 장 8장, 양면 인쇄 대응)'),
          h('li', null, '백업 저장·불러오기로 기기 간 옮기기')),
        h('p', { class: 'muted' }, '모든 데이터는 이 기기에만 저장돼요. 기기를 바꿀 때는 “전체 백업 저장”을 사용하세요.')),
    });
  }

  /* ───────────── 라우터 ───────────── */
  async function route() {
    token++;
    if (cleanup) { cleanup(); cleanup = null; }
    const path = location.hash.replace(/^#/, '').slice(routePrefix.length) || '/';
    const [, name, a, b] = path.split('/');
    try {
      if (name === 'deck' && a) await renderDeck(a);
      else if (name === 'edit' && a && b) await renderEdit(a, b);
      else if (name === 'decks') await renderDecks();
      else if (name === 'search') await renderSearch();
      else if (name === 'tools') renderTools();
      else if (name === 'import') await renderImport();
      else if (name === 'study' && a) await renderStudy(a, b === 'all' ? 'all' : 'due');
      else await renderHome();
    } catch (e) {
      console.error(e);
      view(h('main', { class: 'page center' }, h('h2', null, '앗, 문제가 생겼어요'), h('p', null, '앱을 다시 열어 주세요. 저장한 카드는 안전해요.'), h('button', { class: 'btn primary', onclick: () => go('/') }, '처음으로')));
    }
  }
  window.addEventListener('hashchange', route);
  await route();
}

function logoSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 32 32');
  s.setAttribute('width', '34');
  s.setAttribute('height', '34');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = '<rect width="32" height="32" rx="8" fill="#C85A2A"/><rect x="7" y="9" width="16" height="12" rx="2" fill="#fff" opacity=".55" transform="rotate(-8 15 15)"/><rect x="9" y="11" width="16" height="12" rx="2" fill="#fff"/><path d="M12 19c2-5 3 2 5-2s3 1 5-1" fill="none" stroke="#C85A2A" stroke-width="1.8" stroke-linecap="round"/>';
  return s;
}
