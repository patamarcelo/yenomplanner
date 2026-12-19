import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import { signup, login, fetchMe, requestPasswordReset } from "../api/authApi";

import { getAuthToken } from "./sessionToken";

function extractUserFromPayload(data) {
  if (!data) return null;

  if (data.user) return data.user;

  const hasFlatUserFields =
    data.id ||
    data.email ||
    data.first_name ||
    data.last_name ||
    data.fone ||
    data.signup_source;

  if (hasFlatUserFields) {
    return {
      id: data.id ?? null,
      email: data.email ?? "",
      first_name: data.first_name ?? "",
      last_name: data.last_name ?? "",
      fone: data.fone ?? "",
      signup_source: data.signup_source ?? "",
    };
  }

  return null;
}

export const signupThunk = createAsyncThunk("auth/signup", async (payload) => {
  return signup(payload);
});

export const loginThunk = createAsyncThunk("auth/login", async (payload) => {
  return login(payload);
});

export const meThunk = createAsyncThunk(
  "auth/me",
  async (_, { getState, rejectWithValue }) => {
    const state = getState();
    const token = state?.user?.token;

    if (!token) return rejectWithValue({ expired: true, message: "Sessão expirada" });

    try {
      const data = await fetchMe();
      return data;
    } catch (err) {
      const status = err?.response?.status;
      return rejectWithValue({
        expired: status === 401 || status === 403,
        message: status === 401 || status === 403
          ? "Sessão expirada"
          : "Não foi possível validar a sessão. Verifique a conexão.",
      });
    }
  },
  { condition: (_, { getState }) => getState().user.meStatus !== "loading" }
);

export const requestPasswordResetThunk = createAsyncThunk(
  "auth/requestPasswordReset",
  async ({ email }, { rejectWithValue }) => {
    const e = String(email || "").trim().toLowerCase();
    if (!e || !e.includes("@")) return rejectWithValue("Informe um e-mail válido.");

    try {
      const data = await requestPasswordReset({ email: e });
      return data;
    } catch (err) {
      return rejectWithValue("Não foi possível enviar o link. Tente novamente.");
    }
  }
);

const initialState = () => ({
  user: null,
  token: getAuthToken(),
  meStatus: "idle",
  status: "idle",
  error: "",

  resetStatus: "idle",
  resetError: "",
});

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    logout(state) {
      state.user = null;
      state.token = "";
      state.status = "idle";
      state.error = "";

      state.resetStatus = "idle";
      state.resetError = "";

      state.meStatus = "idle";
    },

    clearAuthError(state) {
      state.error = "";
    },

    clearResetState(state) {
      state.resetStatus = "idle";
      state.resetError = "";
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(signupThunk.pending, (s) => {
        s.status = "loading";
        s.error = "";
      })
      .addCase(signupThunk.fulfilled, (s, a) => {
        s.status = "succeeded";
        s.user = extractUserFromPayload(a.payload);
        s.token = a.payload?.token || s.token;
        s.error = "";
      })
      .addCase(signupThunk.rejected, (s) => {
        s.status = "idle";
        s.error = "Não foi possível criar a conta.";
      })

      .addCase(loginThunk.pending, (s) => {
        s.status = "loading";
        s.error = "";
      })
      .addCase(loginThunk.fulfilled, (s, a) => {
        s.status = "succeeded";
        s.token = a.payload?.token || "";
        s.user = extractUserFromPayload(a.payload);
        s.error = "";
      })
      .addCase(loginThunk.rejected, (s) => {
        s.status = "idle";
        s.error = "Não foi possível entrar.";
      })

      .addCase("cache/hydrated", (s, a) => {
        s.user = a.payload.user;
        s.meStatus = "idle"; // the snapshot does not validate the session
      })
      .addCase(meThunk.pending, (s) => {
        s.meStatus = "loading";
        s.error = "";
      })
      .addCase(meThunk.fulfilled, (s, a) => {
        s.user = a.payload;
        s.meStatus = "succeeded";
        s.error = "";
      })
      .addCase(meThunk.rejected, (s, a) => {
        s.meStatus = "failed";
        s.error = a.payload?.message || "Não foi possível validar a sessão.";
      })

      .addCase(requestPasswordResetThunk.pending, (s) => {
        s.resetStatus = "loading";
        s.resetError = "";
      })
      .addCase(requestPasswordResetThunk.fulfilled, (s) => {
        s.resetStatus = "succeeded";
        s.resetError = "";
      })
      .addCase(requestPasswordResetThunk.rejected, (s, a) => {
        s.resetStatus = "idle";
        s.resetError = a.payload || "Não foi possível enviar o link.";
      });
  },
});

export const { logout, clearAuthError, clearResetState } = authSlice.actions;
export default authSlice.reducer;

export const selectAuthUser = (s) => s.user.user;
export const selectAuthToken = (s) => s.user.token;
export const selectAuthStatus = (s) => s.user.status;
export const selectAuthError = (s) => s.user.error;

export const selectResetStatus = (s) => s.user.resetStatus;
export const selectResetError = (s) => s.user.resetError;

export const selectIsAuthed = (s) => !!s.user.token;