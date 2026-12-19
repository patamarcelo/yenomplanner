import { createWriteFence, httpWriteFence } from "./requestFence.js";

const DATA_READ = /^(accounts|transactions|bills|categories|invoices)\/fetchAll$/;
const DATA_ACTION = /^(bootstrap|accounts|transactions|bills|categories|invoices)\//;
const SESSION_ACTION = /^auth\/(login|signup|me)$/;
const ALL_DATASETS = ["accounts", "transactions", "bills", "categories", "invoices"];

// Central guard for Redux async operations. It also prevents old requests
// from repopulating private state after logout or switching users.
export function createRequestGuard({ onSessionEnd, onSessionStart, retry, getToken, setToken, httpFence = httpWriteFence }) {
  let requests = new Map();
  let writes = createWriteFence();
  let readSequence = 0;
  let applied = {};
  let retrySet = new Set();
  let retryTimer = null;

  return ({ getState, dispatch }) => (next) => (action) => {
    function resetRequests() {
      requests = new Map();
      writes = createWriteFence();
      applied = {};
      retrySet.clear();
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    function endSession(token) {
      resetRequests();
      onSessionEnd(token);
    }
    function schedule(prefix) {
      retrySet.add(prefix);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        retryTimer = null;
        const state = getState();
        if (!state.user.token || !state.user.user || state.user.token !== getToken()) {
          retrySet.clear();
          return;
        }
        if (writes.snapshot().writing || httpFence.snapshot().writing ||
            Array.from(requests.values()).some((request) => request.read)) {
          schedule(prefix);
          return;
        }
        const pending = [...retrySet];
        retrySet.clear();
        // A bootstrap includes all primary datasets. The dedicated invoice GET
        // remains necessary when the complete invoice list was requested.
        if (pending.includes("bootstrap/load")) {
          if (pending.includes("invoices/fetchAll") && !state.bootstrap.invoicesComplete) {
            void dispatch(retry("invoices/fetchAll"));
          }
          void dispatch(retry("bootstrap/load"));
        } else {
          for (const name of pending) void dispatch(retry(name));
        }
      }, 300);
    }

    if (action.type === "auth/logout" || action.type === "app/reset" || action.type === "auth/invalidated") {
      const token = getState().user.token;
      endSession(token);
      if (getToken() === token) setToken("");
      return next(action);
    }
    const match = /^(.*)\/(pending|fulfilled|rejected)$/.exec(action.type);
    if (!match || !action.meta?.requestId) return next(action);
    const [, prefix, phase] = match;
    const auth = SESSION_ACTION.test(prefix);
    if (!DATA_ACTION.test(prefix) && !auth) return next(action);

    const id = action.meta.requestId;
    if (phase === "pending") {
      const read = prefix === "bootstrap/load" || DATA_READ.test(prefix);
      const write = !auth && !read && prefix !== "invoices/previewClose";
      const datasets = prefix === "bootstrap/load" ? ALL_DATASETS : [prefix.split("/")[0]];
      requests.set(id, {
        prefix, token: getState().user.token, read, write, datasets,
        seq: ++readSequence, fence: writes.snapshot(), httpFence: httpFence.snapshot(),
      });
      if (write) writes.start(id);
      return next(action);
    }

    const request = requests.get(id);
    if (!request) return action;
    requests.delete(id);
    if (request.write) writes.finish(id);
    const currentToken = getState().user.token;
    if (request.token !== currentToken || currentToken !== getToken()) return action;

    if (auth) {
      if ((prefix === "auth/login" || prefix === "auth/signup") && phase === "fulfilled" && action.payload?.token) {
        endSession(currentToken);
        setToken(action.payload.token);
        onSessionStart(action.payload.token);
        return next(action);
      }
      if (prefix === "auth/me" && phase === "rejected" && action.payload?.expired) {
        endSession(currentToken);
        setToken("");
        return next({ type: "auth/invalidated" });
      }
      // Defensive guard in case the server associates the stored credential
      // with a different user than the cache snapshot.
      if (prefix === "auth/me" && phase === "fulfilled" &&
          getState().user.user?.id != null &&
          String(getState().user.user.id) !== String(action.payload?.id)) {
        endSession(currentToken);
        onSessionStart(currentToken);
        next({ type: "cache/identityChanged" });
      }
      return next(action);
    }

    if (request.read && phase === "fulfilled") {
      const stale = writes.isStale(request.fence) || httpFence.isStale(request.httpFence) ||
        request.datasets.some((name) => (applied[name] || 0) > request.seq);
      if (stale) {
        // Never pass an outdated snapshot to any entity reducer.
        const bucket = prefix.split("/")[0];
        if (![...requests.values()].some((other) => other.prefix === prefix)) {
          next({ type: "cache/readDiscarded", payload: bucket });
        }
        schedule(prefix);
        return action;
      }
      for (const name of request.datasets) applied[name] = request.seq;
    }

    const result = next(action);
    // Refresh derived balances/invoices after confirmed CRUD, including batches.
    if (request.write && phase === "fulfilled") schedule("bootstrap/load");
    return result;
  };
}
