import test from "node:test";
import assert from "node:assert/strict";
import { createRequestGuard } from "../src/store/requestGuard.js";
import { createWriteFence } from "../src/store/requestFence.js";

function setup() {
  let token = "a";
  const state = { user: { token: "a", user: { id: 1 } }, bootstrap: { invoicesComplete: false } };
  const accepted = [], retried = [], cleared = [];
  const httpFence = createWriteFence();
  const dispatch = createRequestGuard({
    getToken: () => token, setToken: (value) => { token = value; }, httpFence,
    onSessionEnd: (value) => cleared.push(value), onSessionStart: () => {},
    retry: (prefix) => ({ type: "retry", prefix }),
  })({ getState: () => state, dispatch: (action) => { retried.push(action.prefix); } })((action) => {
    accepted.push(action);
    if (action.type === "auth/logout" || action.type === "auth/invalidated") state.user = { token: "", user: null };
    if (action.type === "auth/login/fulfilled") state.user = { token: action.payload.token, user: action.payload.user };
    return action;
  });
  const send = (prefix, phase, id, payload) => dispatch({ type: `${prefix}/${phase}`, meta: { requestId: id }, payload });
  return { dispatch, send, state, accepted, retried, cleared, httpFence, getToken: () => token };
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("a late bootstrap cannot overwrite a successful transaction; it is refreshed afterward", async () => {
  const x = setup();
  x.send("bootstrap/load", "pending", "read");
  x.send("transactions/create", "pending", "write");
  x.send("transactions/create", "fulfilled", "write", { id: 9 });
  x.send("bootstrap/load", "fulfilled", "read", { transactions: [] });
  assert.ok(x.accepted.some((a) => a.type === "transactions/create/fulfilled"));
  assert.ok(!x.accepted.some((a) => a.type === "bootstrap/load/fulfilled"));
  assert.ok(x.accepted.some((a) => a.type === "cache/readDiscarded"));
  await wait(350);
  assert.deepEqual(x.retried, ["bootstrap/load"]);
});
test("a direct finance HTTP mutation also invalidates a concurrent snapshot", async () => {
  const x = setup();
  x.send("bootstrap/load", "pending", "read");
  x.httpFence.start("direct-post");
  x.httpFence.finish("direct-post");
  x.send("bootstrap/load", "fulfilled", "read", {});
  assert.ok(!x.accepted.some((a) => a.type === "bootstrap/load/fulfilled"));
  await wait(350);
  assert.deepEqual(x.retried, ["bootstrap/load"]);
});
test("late results from a previous session are ignored after logout and login", () => {
  const x = setup();
  x.send("bootstrap/load", "pending", "old-read");
  x.send("transactions/create", "pending", "old-write");
  x.dispatch({ type: "auth/logout" });
  x.send("auth/login", "pending", "new-login");
  x.send("auth/login", "fulfilled", "new-login", { token: "b", user: { id: 2 } });
  x.send("bootstrap/load", "fulfilled", "old-read", {});
  x.send("transactions/create", "fulfilled", "old-write", { id: 123 });
  assert.equal(x.getToken(), "b");
  assert.ok(!x.accepted.some((a) => a.type === "bootstrap/load/fulfilled" || a.type === "transactions/create/fulfilled"));
  assert.equal(x.cleared[0], "a");
});
test("transient me failure keeps session; confirmed expiry clears it", () => {
  const x = setup();
  x.send("auth/me", "pending", "me1");
  x.send("auth/me", "rejected", "me1", { expired: false });
  assert.equal(x.getToken(), "a");
  assert.equal(x.state.user.user.id, 1);
  x.send("auth/me", "pending", "me2");
  x.send("auth/me", "rejected", "me2", { expired: true });
  assert.equal(x.getToken(), "");
  assert.equal(x.state.user.user, null);
  assert.ok(x.accepted.some((a) => a.type === "auth/invalidated"));
});
