import { configureStore } from "@reduxjs/toolkit";
import { combineReducers } from "redux";

import financeReducer from "./financeSlice.js";
import accountsReducer, { fetchAccountsThunk, setAccountsFromBootstrap } from "./accountsSlice.js";
import uiReducer from "./uiSlice.js";
import authReducer from "./authSlice.js";
import transactionsReducer, { fetchAllTransactionsThunk, setTransactionsFromBootstrap } from "./transactionsSlice.js";
import billsReducer, { fetchBillsThunk, setBillsFromBootstrap } from "./billsSlice.js";
import categoriesReducer, { fetchCategoriesThunk, setCategoriesFromBootstrap } from "./categoriesSlice.js";
import invoiceReducer, { fetchInvoicesThunk, setInvoicesFromBootstrap } from "./invoicesSlice.js";
import bootstrapReducer from "./bootstrapSlice.js";
import { bootstrapThunk } from "./bootstrapThunk.js";
import { createSessionCache, DATASETS } from "./storage.js";
import { getAuthToken, setAuthToken, TOKEN_KEY } from "./sessionToken.js";
import { createRequestGuard } from "./requestGuard.js";
import { setUnauthorizedHandler, setSessionTokenProvider } from "../api/http.js";

const appReducer = combineReducers({
  finance: financeReducer,
  accounts: accountsReducer,
  ui: uiReducer,
  user: authReducer,
  transactions: transactionsReducer,
  bills: billsReducer,
  categories: categoriesReducer,
  invoices: invoiceReducer,
  bootstrap: bootstrapReducer,
});

const datasetActions = {
  accounts: setAccountsFromBootstrap,
  transactions: setTransactionsFromBootstrap,
  bills: setBillsFromBootstrap,
  categories: setCategoriesFromBootstrap,
  invoices: setInvoicesFromBootstrap,
};

function applyDatasets(state, data) {
  // All datasets are applied by one Redux dispatch: subscribers and the cache
  // never observe a partially applied bootstrap.
  for (const [name, creator] of Object.entries(datasetActions)) {
    state = appReducer(state, creator(data[name]));
  }
  return state;
}

function rootReducer(state, action) {
  if (["auth/logout", "auth/invalidated", "app/reset"].includes(action.type)) {
    const empty = appReducer(undefined, { type: "@@yenom/reset" });
    return { ...empty, user: { ...empty.user, token: "" } };
  }

  if (action.type === "cache/identityChanged" ||
      (["auth/login/fulfilled", "auth/signup/fulfilled"].includes(action.type) && action.payload?.token)) {
    state = appReducer(undefined, { type: "@@yenom/newSession" });
  }

  if (action.type === "cache/readDiscarded" && action.payload !== "bootstrap") {
    const name = action.payload;
    if (state?.[name]) {
      return {
        ...state,
        [name]: { ...state[name], status: state.bootstrap.loaded[name] ? "succeeded" : "idle", error: "" },
      };
    }
  }

  const reduced = appReducer(state, action);
  if (action.type === "bootstrap/load/fulfilled") return applyDatasets(reduced, action.payload);
  if (action.type === "cache/hydrated") return applyDatasets(reduced, action.payload.data);
  return reduced;
}

const cache = createSessionCache({ readToken: getAuthToken });
const retryActions = {
  "bootstrap/load": bootstrapThunk,
  "accounts/fetchAll": fetchAccountsThunk,
  "transactions/fetchAll": fetchAllTransactionsThunk,
  "bills/fetchAll": fetchBillsThunk,
  "categories/fetchAll": fetchCategoriesThunk,
  "invoices/fetchAll": fetchInvoicesThunk,
};

const guard = createRequestGuard({
  getToken: getAuthToken,
  setToken: setAuthToken,
  onSessionEnd: (token) => { void cache.clear(token); },
  onSessionStart: () => {},
  retry: (name) => retryActions[name](),
});

export const store = configureStore({
  reducer: rootReducer,
  middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(guard),
  devTools: import.meta.env.DEV,
});

setSessionTokenProvider(() => store.getState().user.token);
setUnauthorizedHandler((token) => {
  if (store.getState().user.token === token && getAuthToken() === token) {
    store.dispatch({ type: "auth/invalidated" });
  }
});

// Cache initialization happens before the first React render. Network
// validation/refresh is deliberately NOT part of this initialization.
export async function initializeSessionCache() {
  const token = getAuthToken();
  let timeout;
  const restoring = cache.restore(token);
  const snapshot = token ? await Promise.race([
    restoring,
    new Promise((resolve) => { timeout = setTimeout(() => resolve(null), 1500); }),
  ]) : null;
  clearTimeout(timeout);
  if (snapshot && token && getAuthToken() === token && store.getState().user.token === token) {
    store.dispatch({ type: "cache/hydrated", payload: snapshot });
  }

  let previous = store.getState();
  store.subscribe(() => {
    const state = store.getState();
    const changed = state.bootstrap.lastLoadedAt !== previous.bootstrap.lastLoadedAt ||
      state.bootstrap.invoicesComplete !== previous.bootstrap.invoicesComplete ||
      Object.entries(DATASETS).some(([name, field]) => state[name][field] !== previous[name][field]);
    previous = state;
    if (changed && state.user.token && state.bootstrap.lastLoadedAt) cache.save(state, state.user.token);
  });

  // A login/logout in another tab must immediately drop the old session’s
  // financial state; do not remove the new tab's credential.
  window.addEventListener("storage", (event) => {
    if (event.key !== TOKEN_KEY && event.key !== null) return;
    const oldToken = store.getState().user.token;
    if (oldToken !== getAuthToken()) {
      store.dispatch({ type: "auth/invalidated" });
      window.location.reload();
    }
  });
}

export default store;
