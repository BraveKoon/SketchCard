import { h, toast, ask, askText, sheet } from './dom.js';
import { openStore, uid } from './store.js';
import { schedule, intervalLabel, isDue, isNew, bumpLog, streakOf, shuffle, GRADES } from './srs.js';
import { createPad, paintStatic, strokesToCanvas, COLORS, WIDTHS } from './draw.js';
import { buildBackup, parseBackup, mergeLogs, saveBlob, pickTextFile } from './backup.js';
import { printDeck } from './print.js';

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
  const pref = {
    get reverse() { return localStorage.getItem(storagePrefix + 'reverse') === '1'; },
    set reverse(v) { localStorage.setItem(storagePrefix + 'reverse', v ? '1' : '0'); },
  };

  const go = (path) => { location.hash = '#' + routePrefix + path; };
  const view = (...nodes) => { root.replaceChildren(...nodes); root.scrollTop = 0; window.scrollTo(0, 0); };

  const bar = ({ left, title, right }) =>
    h('header', { class: 'topbar' },
      h('div', { class: 'topbar-side' }, left),
      h('h1', { class: 'topbar-title' }, title),
      h('div', { class: 'topbar-side right' }, right));
  const backBtn = (onClick) =>
    h('button', { class: 'icon-btn', 'aria-label': '뒤로', onclick: onClick }, icon('back'));

  /* ───────────── 홈 ───────────── */
  async function renderHome() {
    const t = token;
    const [decks, cards, log] = await Promise.all([store.listDecks(), store.listCards(), store.getMeta('log')]);
    if (t !== token) return;
    const now = Date.now();
    const dueTotal = cards.filter((c) => isDue(c, now)).length;
    const streak = streakOf(log);

    const newDeck = async () => {
      const name = await askText({ title: '새 덱 이름', placeholder: '예: 영어 단어, 한국사 연표', ok: '만들기' });
      if (!name) return;
      const deck = { id: uid(), name, color: DECK_COLORS[decks.length % DECK_COLORS.length], createdAt: Date.now() };
      await store.putDeck(deck);
      go('/deck/' + deck.id);
    };

    const menu = () =>
      sheet('SketchCard', [
        { icon: '⬇️', label: '전체 백업 저장 (.json)', onClick: exportAll },
        { icon: '⬆️', label: '백업 불러오기', onClick: importBackup },
        { icon: '💡', label: '사용법 · 무료 기능 안내', onClick: showHelp },
      ]);

    const body = decks.length
      ? h('div', { class: 'deck-list' },
          decks.map((d) => {
            const mine = cards.filter((c) => c.deckId === d.id);
            const due = mine.filter((c) => isDue(c, now)).length;
            return h('a', { class: 'deck', href: `#${routePrefix}/deck/${d.id}`, style: { '--deck': d.color } },
              h('span', { class: 'deck-chip', 'aria-hidden': 'true' }, [...d.name][0]),
              h('span', { class: 'deck-main' },
                h('span', { class: 'deck-name' }, d.name),
                h('span', { class: 'deck-sub' }, `카드 ${mine.length}장`)),
              due > 0 ? h('span', { class: 'badge', 'aria-label': `오늘 공부할 카드 ${due}장` }, due) : h('span', { class: 'deck-done' }, mine.length ? '완료' : ''));
          }))
      : emptyHome(newDeck);

    view(
      bar({
        left: h('div', { class: 'logo', 'aria-hidden': 'true' }, logoSvg()),
        title: 'SketchCard',
        right: h('button', { class: 'icon-btn', 'aria-label': '메뉴', onclick: menu }, icon('more')),
      }),
      h('main', { class: 'page' },
        decks.length > 0 && h('section', { class: 'stats', 'aria-label': '오늘의 학습 현황' },
          stat(dueTotal, '오늘 할 공부', dueTotal > 0),
          stat(streak, '연속 공부(일)'),
          stat(cards.length, '전체 카드')),
        body,
        decks.length > 0 && h('button', { class: 'fab', onclick: newDeck }, icon('plus'), ' 새 덱'),
      ),
    );
  }

  const stat = (n, label, hot) => h('div', { class: 'stat' + (hot ? ' hot' : '') }, h('b', null, n), h('span', null, label));

  function emptyHome(newDeck) {
    return h('div', { class: 'empty' },
      h('div', { class: 'empty-art', 'aria-hidden': 'true' }, heroSvg()),
      h('h2', null, '손글씨로 나만의 암기 카드를 만들어요'),
      h('p', null, '앞면에 문제를, 뒷면에 답을 직접 쓰면 기억에 훨씬 오래 남아요.'),
      h('button', { class: 'btn primary big', onclick: newDeck }, icon('plus'), ' 첫 덱 만들기'),
      h('ol', { class: 'steps' },
        h('li', null, h('b', null, '덱 만들기'), ' — 과목이나 주제별로 묶어요'),
        h('li', null, h('b', null, '카드 쓰기'), ' — 펜·형광펜으로 앞뒷면을 써요'),
        h('li', null, h('b', null, '공부하기'), ' — 알쏭달쏭한 카드는 더 자주 보여 드려요')),
    );
  }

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
      if (name) { await store.putDeck({ ...deck, name }); renderDeck(deckId); }
    };
    const remove = async () => {
      if (!(await ask({ title: `'${deck.name}' 덱을 삭제할까요?`, body: `카드 ${cards.length}장이 함께 삭제돼요. 삭제 직후에는 되돌릴 수 있어요.`, ok: '삭제', danger: true }))) return;
      await store.deleteDeck(deckId);
      go('/');
      toast('덱을 삭제했어요', {
        action: '실행 취소',
        ms: 8000,
        onAction: async () => { await store.mergeAll({ decks: [deck], cards }); toast('복구했어요'); renderHome(); },
      });
    };
    const menu = () =>
      sheet(deck.name, [
        { icon: '✏️', label: '이름 바꾸기', onClick: rename },
        { icon: '🖨️', label: '인쇄 / PDF로 저장', onClick: () => cards.length ? printDeck(deck, cards) : toast('카드를 먼저 만들어 주세요') },
        { icon: '📤', label: '이 덱만 내보내기 (.json)', onClick: () => exportDeck(deck, cards) },
        { icon: '🗑️', label: '덱 삭제', danger: true, onClick: remove },
      ]);

    const reverse = h('input', { type: 'checkbox', id: 'rev', checked: pref.reverse || null, onchange: (e) => { pref.reverse = e.target.checked; } });
    reverse.checked = pref.reverse;

    const startDue = () => go(`/study/${deckId}/due`);
    const startAll = () => go(`/study/${deckId}/all`);

    view(
      bar({ left: backBtn(() => go('/')), title: deck.name, right: h('button', { class: 'icon-btn', 'aria-label': '덱 메뉴', onclick: menu }, icon('more')) }),
      h('main', { class: 'page' },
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
              requestAnimationFrame(() => paintStatic(cv, c.front));
              return el;
            }))
          : h('div', { class: 'hint-box' }, '오른쪽 위의 “카드 추가”를 눌러 첫 카드를 만들어 보세요.'),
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

    const sides = { front: card ? card.front : [], back: card ? card.back : [] };
    let side = 'front';
    let dirty = false;

    const canvas = h('canvas', { class: 'pad-canvas', 'aria-label': '손글씨 캔버스' });
    const pad = createPad(canvas, { onChange: () => { dirty = true; sync(); } });
    pad.setStrokes(sides.front);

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
      sides[side] = pad.getStrokes();
      side = next;
      pad.setStrokes(sides[side]);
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
      h('span', { class: 'sep' }), undoBtn, redoBtn,
      h('button', { class: 'tool', 'aria-label': '이 면 모두 지우기', onclick: async () => {
        if (!pad.getStrokes().length) return;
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
      sides[side] = pad.getStrokes();
      if (!sides.front.length) { switchSide('front'); toast('앞면에 먼저 글씨를 써 주세요'); return false; }
      if (!sides.back.length) {
        switchSide('back');
        if (!(await ask({ title: '뒷면이 비어 있어요', body: '답을 쓰지 않고 저장할까요?', ok: '그대로 저장', cancel: '뒷면 쓰기' }))) return false;
      }
      const next = card
        ? { ...card, front: sides.front, back: sides.back }
        : { id: uid(), deckId, front: sides.front, back: sides.back, createdAt: Date.now(), srs: null };
      await store.putCard(next);
      card = next;
      dirty = false;
      return true;
    }
    const leave = async () => {
      if (dirty && !(await ask({ title: '저장하지 않고 나갈까요?', body: '지금까지 쓴 내용이 사라져요.', ok: '나가기', cancel: '계속 쓰기', danger: true }))) return;
      go('/deck/' + deckId);
    };
    const del = async () => {
      if (!card) return leave();
      if (!(await ask({ title: '이 카드를 삭제할까요?', ok: '삭제', danger: true }))) return;
      const gone = card;
      await store.deleteCard(gone.id);
      dirty = false;
      go('/deck/' + deckId);
      toast('카드를 삭제했어요', { action: '실행 취소', ms: 8000, onAction: async () => { await store.putCard(gone); toast('복구했어요'); renderDeck(deckId); } });
    };
    const leaveNow = () => { dirty = false; go('/deck/' + deckId); };

    const onKey = (e) => {
      if (e.target.matches('input,textarea')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? pad.redo() : pad.undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); pad.redo(); }
    };
    document.addEventListener('keydown', onKey);
    cleanup = () => { document.removeEventListener('keydown', onKey); pad.destroy(); };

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
            card = null; sides.front = []; sides.back = []; side = 'front'; pad.setStrokes([]); sync();
            toast('저장했어요. 다음 카드를 써 보세요');
          } }, icon('plus', 18), ' 저장하고 다음 카드')),
        h('p', { class: 'tip' }, '💡 애플 펜슬은 힘을 줄수록 굵어지고, 펜슬을 쓰는 동안 손바닥은 무시돼요.'),
      ),
    );
    sync();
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

    function paintFace(face, strokes) {
      const cv = h('canvas', { class: 'face-canvas' });
      face.replaceChildren(cv, h('span', { class: 'face-tag' }, face === frontFace ? '문제' : '답'));
      requestAnimationFrame(() => paintStatic(cv, strokes));
    }
    function showCard() {
      const c = queue[0];
      const [first, second] = pref.reverse ? [c.back, c.front] : [c.front, c.back];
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
      bar({ left: h('button', { class: 'icon-btn', 'aria-label': '공부 그만하기', onclick: () => go('/deck/' + deckId) }, icon('back')), title: deck.name, right: counter }),
      h('div', { class: 'progress', role: 'progressbar', 'aria-label': '진행률' }, progress),
      h('main', { class: 'page study' },
        practice && h('div', { class: 'hint-box small' }, '연습 모드: 복습 일정에는 영향을 주지 않아요.'),
        flip,
        h('p', { class: 'flip-hint' }, flipped ? '' : '카드를 눌러도 뒤집혀요'),
        controls),
    );
    showCard();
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
  s.setAttribute('width', '30');
  s.setAttribute('height', '30');
  s.innerHTML = '<rect width="32" height="32" rx="8" fill="#C85A2A"/><rect x="7" y="9" width="16" height="12" rx="2" fill="#fff" opacity=".55" transform="rotate(-8 15 15)"/><rect x="9" y="11" width="16" height="12" rx="2" fill="#fff"/><path d="M12 19c2-5 3 2 5-2s3 1 5-1" fill="none" stroke="#C85A2A" stroke-width="1.8" stroke-linecap="round"/>';
  return s;
}
function heroSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 220 140');
  s.setAttribute('width', '220');
  s.innerHTML = '<rect x="30" y="28" width="130" height="86" rx="10" fill="#EBE1CF" transform="rotate(-8 95 71)"/><rect x="52" y="24" width="140" height="92" rx="10" fill="#fff" stroke="#E0D5C2" stroke-width="2" transform="rotate(4 122 70)"/><path d="M76 74c6-18 10 8 17-6s11 5 17-3 10 6 17-2" fill="none" stroke="#C85A2A" stroke-width="5" stroke-linecap="round" transform="rotate(4 122 70)"/><circle cx="178" cy="34" r="14" fill="#C85A2A"/><path d="M172 34l4 4 8-9" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
  return s;
}
