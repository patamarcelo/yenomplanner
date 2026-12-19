import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers";
import {
  buildSnapshot, validateSnapshot, createSessionCache, fingerprintToken, CACHE_VERSION, MAX_CACHE_AGE_MS,
} from "../src/store/storage.js";

const now = Date.now();
function state(amount = 1234) {
  return {
    user: { token: "secret", user: { id: 1, first_name: "Demo", email: "a@example.test", fone: "private" } },
    bootstrap: {
      lastLoadedAt: now,
      loaded: { accounts: true, categories: true, transactions: true, bills: true, invoices: true },
      invoicesComplete: true,
    },
    accounts: { accounts: [{
      id: 8, type: "checking", name: "Banco", openingBalance: 12.34, bankDetails: {
        documentNumber: "private", pixKey: "private", accountNumber: "private",
      }, shareText: "private", statement: null,
    }], saveStatus: "loading" },
    categories: { categories: [] },
    transactions: { items: [{ id: 99, amount_cents: amount, direction: "expense" }], status: "loading" },
    bills: { items: [] },
    invoices: { items: [], preview: "private" },
  };
}
function memoryStorage() {
  let record;
  return {
    read: async () => record,
    write: async (snapshot) => { record = structuredClone(snapshot); },
    clear: async (key) => { if (!key || key === record?.sessionKey) record = undefined; },
  };
}
test("snapshot is selective, leaves integer cents intact and restores empty loaded datasets", () => {
  const snap = buildSnapshot(state(), "session");
  assert.equal(snap.version, CACHE_VERSION);
  assert.equal(snap.data.accounts[0].openingBalance, 12.34);
  const serialized = JSON.stringify(snap);
  for (const key of ["private", "secret", "bankDetails", "shareText", "saveStatus", "preview"]) {
    assert.equal(serialized.includes(key), false, key);
  }
  const restored = validateSnapshot(snap, "session", now);
  assert.equal(restored.data.accounts[0].detailsUnavailable, true);
  assert.equal(restored.data.transactions[0].amount_cents, 1234);
  assert.deepEqual(restored.data.categories, []);
  assert.equal(restored.invoicesComplete, true);
});
test("incomplete, malformed, old or different-credential snapshots are not restored", () => {
  const snap = buildSnapshot(state(), "session");
  assert.equal(validateSnapshot(snap, "other", now), null);
  assert.equal(validateSnapshot({ ...snap, version: 1 }, "session", now), null);
  assert.equal(validateSnapshot(snap, "session", now + MAX_CACHE_AGE_MS + 1), null);
  assert.equal(validateSnapshot({ ...snap, data: { ...snap.data, transactions: [{}] } }, "session", now), null);
  const incomplete = state();
  incomplete.bootstrap.loaded.categories = false;
  assert.equal(buildSnapshot(incomplete, "session"), null);
});
test("coalesces snapshots, persists confirmed mutations and removes the snapshot on logout", async () => {
  let token = "a";
  const storage = memoryStorage();
  const cache = createSessionCache({ storage, fingerprint: async (t) => `digest-${t}`, readToken: () => token });
  cache.save(state(100), token);
  cache.save(state(220), token);
  await cache.flush();
  assert.equal((await cache.restore("a")).data.transactions[0].amount_cents, 220);
  token = "";
  await cache.clear("a");
  assert.equal(await storage.read(), undefined);
  assert.equal(await cache.restore(""), null);
});
test("a pending write cannot recreate the old session cache after logout", async () => {
  let token = "a";
  let release;
  const storage = memoryStorage();
  const cache = createSessionCache({ storage, fingerprint: () => new Promise((resolve) => { release = resolve; }), readToken: () => token });
  cache.save(state(), token);
  await Promise.resolve();
  token = "";
  const cleared = cache.clear("a");
  // The old fingerprint operation is already in progress; the clear uses a
  // fresh fingerprint. Resolve both without ever exposing the cached data.
  release("digest-a");
  await new Promise((resolve) => setImmediate(resolve));
  release("digest-a");
  await cleared;
  assert.equal(await storage.read(), undefined);
});
test("storage failure degrades to normal online operation", async () => {
  const broken = { read: async () => { throw new Error("blocked"); }, write: async () => { throw new Error("quota"); }, clear: async () => { throw new Error("blocked"); } };
  const cache = createSessionCache({ storage: broken, fingerprint: async () => "digest", readToken: () => "a" });
  assert.equal(await cache.restore("a"), null);
  cache.save(state(), "a");
  await cache.flush();
  await cache.clear("a");
});
test("token digest differs by token and does not store the original value", async () => {
  const a = await fingerprintToken("token-a");
  const b = await fingerprintToken("token-b");
  assert.equal(a.length, 64);
  assert.notEqual(a, b);
  assert.equal(a.includes("token-a"), false);
});
