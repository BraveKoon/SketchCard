// "최근에 편집한 것" 계산. 순수 함수.
export const editedAt = (x) => x.updatedAt || x.createdAt || 0;

/** 모든 덱을 최근 편집순으로. 카드나 작성 중 내용을 고친 것도 덱 편집으로 칩니다. */
export function decksByRecent(decks, cards, drafts = []) {
  const last = new Map(decks.map((d) => [d.id, editedAt(d)]));
  const bump = (id, at) => { if (last.has(id) && at > last.get(id)) last.set(id, at); };
  cards.forEach((c) => bump(c.deckId, editedAt(c)));
  drafts.forEach((d) => bump(d.deckId, d.at));
  return decks.map((d) => ({ ...d, editedAt: last.get(d.id) })).sort((a, b) => b.editedAt - a.editedAt);
}

/** 이어서 작업할 항목: 작성 중인 것과 최근 편집한 카드를 시간순으로 섞습니다. */
export function recentWork(decks, cards, drafts, limit = 12) {
  const names = new Map(decks.map((d) => [d.id, d.name]));
  const drafted = new Set(drafts.map((d) => d.cardId).filter(Boolean));
  const ids = new Set(cards.map((c) => c.id));
  return [
    ...drafts.filter((d) => !d.cardId || ids.has(d.cardId)).map((d) => ({ ...d, draft: true })),
    ...cards.filter((c) => !drafted.has(c.id)).map((c) => ({ deckId: c.deckId, cardId: c.id, front: c.front, frontText: c.frontText, at: editedAt(c), draft: false })),
  ]
    .filter((x) => names.has(x.deckId))
    .map((x) => ({ ...x, deckName: names.get(x.deckId) }))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);
}

export function agoLabel(at, now = Date.now()) {
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return '방금 전';
  if (min < 60) return `${min}분 전`;
  if (min < 1440) return `${Math.floor(min / 60)}시간 전`;
  if (min < 1440 * 30) return `${Math.floor(min / 1440)}일 전`;
  const d = new Date(at);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}
