import { createSlice } from "@reduxjs/toolkit";
import { bootstrapThunk } from "./bootstrapThunk";
import { DATASETS } from "./storage";

const emptyLoaded = () => Object.fromEntries(Object.keys(DATASETS).map((name) => [name, false]));
const initialState = {
  status: "idle",
  error: null,
  lastLoadedAt: null,
  lastAttemptAt: null,
  loaded: emptyLoaded(),
  fresh: emptyLoaded(),
  invoicesComplete: false,
};

const bootstrapSlice = createSlice({
  name: "bootstrap",
  initialState,
  reducers: {
    resetBootstrapState: () => initialState,
  },
  extraReducers: (builder) => {
    builder
      .addCase("cache/hydrated", (state, { payload }) => {
        state.status = "succeeded";
        state.lastLoadedAt = payload.lastLoadedAt;
        state.invoicesComplete = payload.invoicesComplete;
        for (const name of Object.keys(DATASETS)) state.loaded[name] = true;
      })
      .addCase("cache/readDiscarded", (state, { payload }) => {
        if (payload === "bootstrap") {
          state.status = state.lastLoadedAt ? "succeeded" : "idle";
          state.lastAttemptAt = null;
        }
      })
      .addCase(bootstrapThunk.pending, (state) => {
        state.status = "loading";
        state.lastAttemptAt = Date.now();
        state.error = null;
      })
      .addCase(bootstrapThunk.fulfilled, (state, { payload }) => {
        state.status = "succeeded";
        state.error = null;
        state.lastLoadedAt = payload.loadedAt;
        state.invoicesComplete = payload.invoicesComplete;
        for (const name of Object.keys(DATASETS)) {
          state.loaded[name] = true;
          state.fresh[name] = true;
        }
      })
      .addCase(bootstrapThunk.rejected, (state, action) => {
        state.status = "failed";
        state.error = action.payload || action.error?.message || "Erro no bootstrap";
      })
      .addMatcher(
        (action) => /^(accounts|transactions|bills|categories|invoices)\/fetchAll\/fulfilled$/.test(action.type),
        (state, action) => {
          const name = action.type.split("/")[0];
          state.loaded[name] = true;
          state.fresh[name] = true;
          if (name === "invoices") state.invoicesComplete = true;
        }
      );
  },
});

export const { resetBootstrapState } = bootstrapSlice.actions;
export const selectBootstrapStatus = (state) => state.bootstrap?.status || "idle";
export const selectBootstrapError = (state) => state.bootstrap?.error || null;
export const selectBootstrapLastLoadedAt = (state) => state.bootstrap?.lastLoadedAt || null;
export const selectBootstrapReady = (state) => Boolean(state.bootstrap?.lastLoadedAt);
export default bootstrapSlice.reducer;
