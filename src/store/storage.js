// Persist only confirmed financial data, never the Redux store or auth token.
export const CACHE_VERSION = 2;
export const MAX_CACHE_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const DATASETS = {
  accounts: "accounts",
  transactions: "items",
  bills: "items",
  categories: "categories",
  invoices: "items",
};
const DB_NAME = "yenomplanner-cache";
const STORE_NAME = "snapshots";
const RECORD_KEY = "active";
const ACCOUNT_FIELDS = [
  "id", "externalId", "type", "name", "color", "active", "openingBalance", "limit",
  "limitCents", "usedLimitCents", "availableLimitCents", "openTxNotInvoicedCents",
  "closedInvoicesCents", "usedLimit", "availableLimit", "openTxNotInvoiced", "closedInvoices",
];
const USER_FIELDS = ["id", "first_name", "last_name", "email", "name", "nome", "username"];

const pick = (obj, keys) => Object.fromEntries(keys.filter((key) => obj[key] !== undefined).map((key) => [key, obj[key]]));
const validId = (id) => (typeof id === "string" && id.trim() !== "") || (typeof id === "number" && Number.isFinite(id));

export function snapshotAccount(account) {
  return {
    ...pick(account, ACCOUNT_FIELDS),
    statement: account.statement ? pick(account.statement, ["cutoffDay", "dueDay"]) : null,
  };
}

export function buildSnapshot(state, sessionKey) {
  const user = state.user?.user;
  if (!sessionKey || !validId(user?.id) || !state.bootstrap?.lastLoadedAt) return null;
  const data = {};
  for (const [name, field] of Object.entries(DATASETS)) {
    if (!state.bootstrap.loaded[name] || !Array.isArray(state[name]?.[field])) return null;
    const rows = state[name][field];
    data[name] = name === "accounts" ? rows.map(snapshotAccount) : rows;
  }
  return {
    version: CACHE_VERSION,
    sessionKey,
    user: pick(user, USER_FIELDS),
    lastLoadedAt: state.bootstrap.lastLoadedAt,
    invoicesComplete: Boolean(state.bootstrap.invoicesComplete),
    data,
  };
}

export function validateSnapshot(snapshot, sessionKey, now = Date.now()) {
  if (!snapshot || !sessionKey || snapshot.version !== CACHE_VERSION ||
      snapshot.sessionKey !== sessionKey || !validId(snapshot.user?.id) ||
      !Number.isFinite(snapshot.lastLoadedAt) || snapshot.lastLoadedAt > now ||
      now - snapshot.lastLoadedAt > MAX_CACHE_AGE_MS) return null;

  for (const name of Object.keys(DATASETS)) {
    const rows = snapshot.data?.[name];
    if (!Array.isArray(rows) || !rows.every((row) => row && validId(row.id))) return null;
  }

  return {
    ...snapshot,
    user: pick(snapshot.user, USER_FIELDS),
    data: {
      ...snapshot.data,
      accounts: snapshot.data.accounts.map((account) => ({
        ...snapshotAccount(account),
        // Never let an account edit or bank-data copy use redacted fields.
        detailsUnavailable: account.type === "checking",
      })),
    },
  };
}

export async function fingerprintToken(token) {
  if (!token || !globalThis.crypto?.subtle) return null;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

let dbPromise;
function openDatabase() {
  if (!globalThis.indexedDB) return Promise.reject(new Error("IndexedDB unavailable"));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("IndexedDB blocked"));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = undefined; };
        resolve(db);
      };
    }).catch((error) => { dbPromise = undefined; throw error; });
  }
  return dbPromise;
}

async function transaction(mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    let result;
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => reject(tx.error || new Error("Cache transaction failed"));
    operation(store, (value) => { result = value; });
  });
}

export const indexedDbStorage = {
  read: () => transaction("readonly", (store, setResult) => {
    const request = store.get(RECORD_KEY);
    request.onsuccess = () => setResult(request.result);
  }),
  write: (snapshot) => transaction("readwrite", (store) => {
    store.put(snapshot, RECORD_KEY);
  }),
  clear: (sessionKey) => transaction("readwrite", (store) => {
    const request = store.get(RECORD_KEY);
    // A different tab may already have signed in with a new token.
    request.onsuccess = () => {
      if (!sessionKey || request.result?.sessionKey === sessionKey) store.delete(RECORD_KEY);
    };
  }),
};

// One in-flight write at a time; coalesce updates from installment/recurring
// batches. Every write is rechecked against the live credential.
export function createSessionCache({ storage = indexedDbStorage, fingerprint = fingerprintToken, readToken }) {
  let queue = Promise.resolve();
  let next = null;
  let scheduled = false;
  let generation = 0;
  let memoToken = "";
  let memoKey = null;

  async function keyFor(token) {
    if (!token) return null;
    if (memoToken !== token) {
      memoToken = token;
      memoKey = fingerprint(token);
    }
    return memoKey;
  }
  function enqueue(job) {
    queue = queue.then(job).catch(() => {});
    return queue;
  }

  async function restore(token) {
    try {
      // The previous app version had an unscoped, unused localStorage snapshot.
      try { localStorage.removeItem("finance_state_v1"); } catch { /* optional storage */ }
      const key = await keyFor(token);
      const raw = await storage.read();
      if (readToken() !== token) return null;
      const restored = validateSnapshot(raw, key);
      if (raw && !restored) await storage.clear(raw.sessionKey);
      return restored;
    } catch {
      return null;
    }
  }

  function save(state, token) {
    if (!token || readToken() !== token) return;
    next = { state, token, generation };
    if (scheduled) return;
    scheduled = true;
    enqueue(async () => {
      try {
        while (next) {
          const current = next;
          next = null;
          const key = await keyFor(current.token);
          if (current.generation !== generation || readToken() !== current.token) continue;
          const snapshot = buildSnapshot(current.state, key);
          if (snapshot) await storage.write(snapshot);
        }
      } finally {
        scheduled = false;
      }
    });
  }

  function clear(token) {
    generation++;
    next = null;
    memoToken = "";
    memoKey = null;
    return enqueue(async () => {
      const key = await keyFor(token);
      if (key) await storage.clear(key);
      else if (!readToken()) await storage.clear();
    });
  }

  return { restore, save, clear, flush: () => queue };
}
