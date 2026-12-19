import React from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { CssBaseline } from "@mui/material";
import { AppThemeProvider } from "./theme/index.jsx";
import { router } from "./app/router";
import "./styles/globals.css";
import { Provider } from "react-redux";
import { store, initializeSessionCache } from "./store/store.js";

import GlobalErrorBoundary from "./components/GlobalErrorBoundary.jsx";
import {
  registerGlobalChunkHandlers,
  resetReloadFlagSoon,
} from "./utils/chunkErrorHandler";

registerGlobalChunkHandlers();
resetReloadFlagSoon();

async function startApp() {
  await initializeSessionCache();
  ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <GlobalErrorBoundary>
        <AppThemeProvider>
          <CssBaseline />
          <Provider store={store}>
            <RouterProvider router={router} />
          </Provider>
        </AppThemeProvider>
      </GlobalErrorBoundary>
    </React.StrictMode>
  );
}

void startApp();
