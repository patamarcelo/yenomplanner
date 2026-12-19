import axios from "axios";
import { getAuthToken } from "../store/sessionToken";
import { httpWriteFence } from "../store/requestFence";

const isDev = import.meta.env.DEV;

const http = axios.create({
  baseURL: isDev
    ? "http://localhost:8080"
    : import.meta.env.VITE_API_BASE_URL,
  timeout: 20000,
});

let invalidateSession = () => {};
let readSessionToken = getAuthToken;
export function setUnauthorizedHandler(handler) {
  invalidateSession = handler;
}
export function setSessionTokenProvider(provider) {
  readSessionToken = provider;
}

http.interceptors.request.use((config) => {
  const token = readSessionToken();
  if (token !== getAuthToken()) throw new axios.CanceledError("Sessão alterada");
  if (token) config.headers.Authorization = `Token ${token}`;
  if (token && /(^|\/)yenomplanner\//.test(config.url || "") &&
      /^(post|patch|put|delete)$/i.test(config.method || "")) {
    config.yenomWriteId = Symbol();
    httpWriteFence.start(config.yenomWriteId);
  }
  return config;
}, (error) => { throw error; }, { synchronous: true });

function endWrite(config) {
  if (config?.yenomWriteId) httpWriteFence.finish(config.yenomWriteId);
}

http.interceptors.response.use(
  (response) => {
    endWrite(response.config);
    return response;
  },
  (error) => {
    const config = error?.config;
    endWrite(config);
    const token = getAuthToken();
    // A late 401 from a previous user must not sign out the current user.
    if (error?.response?.status === 401 && token &&
        config?.headers?.Authorization === `Token ${token}` &&
        !/usuario\/auth\/login\//.test(config.url || "")) {
      invalidateSession(token);
    }
    return Promise.reject(error);
  }
);

export default http;
