import { createAsyncThunk } from "@reduxjs/toolkit";
import { fetchBootstrap } from "../api/bootstrapApi";
import { listInvoices } from "../api/invoicesApi";
import { mapAccountFromApi } from "../api/accountsApi";
import { mapBillFromApi } from "../api/billsApi";
import { mapCategoryFromApi } from "../api/categoriesApi";

export const bootstrapThunk = createAsyncThunk(
  "bootstrap/load",
  async (_, { getState, rejectWithValue }) => {
    try {
      // /bootstrap only contains the 24 newest invoices. Preserve the complete
      // invoice history once the dedicated invoice screen has requested it.
      const invoicesComplete = getState().bootstrap.invoicesComplete;
      const [data, fullInvoices] = await Promise.all([
        fetchBootstrap(),
        invoicesComplete ? listInvoices() : Promise.resolve(null),
      ]);
      for (const name of ["accounts", "transactions", "bills", "categories", "invoices"]) {
        if (!Array.isArray(data?.[name])) throw new Error("Resposta incompleta do bootstrap");
      }
      return {
        accounts: data.accounts.map(mapAccountFromApi),
        transactions: data.transactions,
        bills: data.bills.map(mapBillFromApi),
        categories: data.categories.map(mapCategoryFromApi),
        invoices: fullInvoices ?? data.invoices,
        invoicesComplete,
        loadedAt: Date.now(),
      };
    } catch (error) {
      return rejectWithValue(
        error?.response?.data?.detail || error?.response?.data?.message ||
        error?.message || "Erro ao carregar bootstrap"
      );
    }
  },
  {
    condition: (_, { getState }) => {
      const state = getState();
      return Boolean(state.user?.token && state.user?.user && state.bootstrap.status !== "loading");
    },
  }
);
