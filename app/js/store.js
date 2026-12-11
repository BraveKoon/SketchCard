// IndexedDB 저장소. 데이터는 전부 기기 안에만 저장됩니다(계정·서버 없음).
export function uid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

const req = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });

export function openStore(name = 'sketchcard') {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore('decks', { keyPath: 'id' });
      db.createObjectStore('cards', { keyPath: 'id' }).createIndex('deckId', 'deckId');
      db.createObjectStore('meta', { keyPath: 'key' });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(wrap(open.result));
  });
}

function wrap(db) {
  const store = (n, mode = 'readonly') => db.transaction(n, mode).objectStore(n);
  return {
    listDecks: async () => (await req(store('decks').getAll())).sort((a, b) => a.createdAt - b.createdAt),
    getDeck: (id) => req(store('decks').get(id)),
    putDeck: (d) => req(store('decks', 'readwrite').put(d)),
    async deleteDeck(id) {
      const tx = db.transaction(['decks', 'cards'], 'readwrite');
      const cards = await req(tx.objectStore('cards').index('deckId').getAllKeys(id));
      cards.forEach((k) => tx.objectStore('cards').delete(k));
      tx.objectStore('decks').delete(id);
      await done(tx);
    },
    listCards: async (deckId) => {
      const s = store('cards');
      const all = await req(deckId ? s.index('deckId').getAll(deckId) : s.getAll());
      return all.sort((a, b) => a.createdAt - b.createdAt);
    },
    getCard: (id) => req(store('cards').get(id)),
    putCard: (c) => req(store('cards', 'readwrite').put(c)),
    deleteCard: (id) => req(store('cards', 'readwrite').delete(id)),
    async getMeta(key) {
      const r = await req(store('meta').get(key));
      return r ? r.value : undefined;
    },
    setMeta: (key, value) => req(store('meta', 'readwrite').put({ key, value })),
    /** 백업 병합: 같은 id는 덮어쓰고 나머지는 그대로 둡니다. */
    async mergeAll({ decks, cards }) {
      const tx = db.transaction(['decks', 'cards'], 'readwrite');
      decks.forEach((d) => tx.objectStore('decks').put(d));
      cards.forEach((c) => tx.objectStore('cards').put(c));
      await done(tx);
    },
  };
}
