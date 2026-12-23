// 아주 작은 DOM 헬퍼: 요소 생성, 토스트, 확인창, 입력창, 액션 시트.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [prop, val] of Object.entries(v)) {
        if (prop.startsWith('--')) el.style.setProperty(prop, val); // CSS 변수는 setProperty로만 적용됨
        else el.style[prop] = val;
      }
    }
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(kid));
  }
  return el;
}

let toastBox;
export function toast(message, { action, onAction, ms = 4500 } = {}) {
  if (!toastBox || !toastBox.isConnected) {
    toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastBox);
  }
  const t = h('div', { class: 'toast' }, h('span', null, message));
  const close = () => t.remove();
  if (action) {
    t.append(
      h('button', { class: 'toast-action', onclick: () => { close(); onAction && onAction(); } }, action),
    );
  }
  // 단순 알림은 하나만 남긴다 ("실행 취소"처럼 누를 수 있는 알림은 유지)
  [...toastBox.children].forEach((x) => { if (!x.querySelector('.toast-action')) x.remove(); });
  toastBox.append(t);
  setTimeout(close, ms);
}

function modal(build) {
  return new Promise((resolve) => {
    const overlay = h('div', { class: 'overlay' });
    const finish = (v) => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); finish(null); }
    };
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) finish(null); });
    const box = build(finish);
    overlay.append(box);
    document.body.append(overlay);
    const focus = box.querySelector('[data-autofocus]') || box.querySelector('button');
    focus && focus.focus();
  });
}

export function ask({ title, body, ok = '확인', cancel = '취소', danger = false }) {
  return modal((finish) =>
    h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('h2', null, title),
      body && h('p', null, body),
      h('div', { class: 'dialog-actions' },
        cancel && h('button', { class: 'btn ghost', onclick: () => finish(false) }, cancel),
        h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), 'data-autofocus': true, onclick: () => finish(true) }, ok),
      ),
    ),
  ).then(Boolean);
}

export function askText({ title, value = '', placeholder = '', ok = '확인', maxlength = 40, multiline = false }) {
  return modal((finish) => {
    const input = h(multiline ? 'textarea' : 'input', { class: 'input', type: multiline ? null : 'text', rows: multiline ? 5 : null, value: multiline ? null : value, placeholder, maxlength, 'data-autofocus': true, 'aria-label': title });
    if (multiline) input.value = value;
    const submit = () => {
      const v = input.value.trim();
      if (v || multiline) finish(v); // 여러 줄 입력은 비우기도 허용
      else input.focus();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && !multiline) submit(); });
    setTimeout(() => input.select(), 0);
    return h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('h2', null, title), input,
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn ghost', onclick: () => finish(null) }, '취소'),
        h('button', { class: 'btn primary', onclick: submit }, ok),
      ),
    );
  });
}

/** 아래에서 올라오는 메뉴. items: [{label, icon, danger, onClick}] */
export function sheet(title, items) {
  return modal((finish) =>
    h('div', { class: 'sheet', role: 'menu', 'aria-label': title },
      h('div', { class: 'sheet-title' }, title),
      items.map((it) =>
        h('button', {
          class: 'sheet-item' + (it.danger ? ' danger' : ''), role: 'menuitem',
          onclick: () => { finish(null); it.onClick && it.onClick(); },
        }, h('span', { class: 'sheet-icon', 'aria-hidden': 'true' }, it.icon || ''), it.label),
      ),
      h('button', { class: 'btn ghost block', onclick: () => finish(null) }, '닫기'),
    ),
  );
}
