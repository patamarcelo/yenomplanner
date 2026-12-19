// src/pages/Transactions.jsx
import React, { useMemo } from "react";
import { useSelector, useDispatch } from "react-redux";
import { Stack, Typography } from "@mui/material";

import TransactionsGrid from "../components/TransactionsGrid";
import { setMonth } from "../store/financeSlice";
import {
  selectTransactionsUi,
  selectTransactionsStatus,
  selectTransactionsError,
} from "../store/transactionsSlice";

export default function Transactions() {
  const dispatch = useDispatch();

  const rows = useSelector(selectTransactionsUi);
  const status = useSelector(selectTransactionsStatus);
  const error = useSelector(selectTransactionsError);

  const month = useSelector((s) => s.finance?.month || "");

  const loaded = useSelector((s) => s.bootstrap.loaded.transactions);

  const all = useMemo(() => {
    const list = Array.isArray(rows) ? rows : [];
    // ISO yyyy-mm-dd compara bem como string
    return list
      .slice()
      .sort((a, b) =>
        String(b?.chargeDate || "").localeCompare(String(a?.chargeDate || ""))
      );
  }, [rows]);

  return (
    <Stack
      spacing={1.6}
      sx={{
        width: "100%",     // ✅ garante ocupar toda a largura disponível
        flex: 1,           // ✅ ajuda quando a página está em layout flex
        minWidth: 0,       // ✅ evita overflow estranho em grids/tabelas
        minHeight: 0,      // ✅ permite o DataGrid “crescer” verticalmente se o pai permitir
      }}
    >
      {error ? (
        <Typography variant="body2" sx={{ color: "error.main" }}>
          {String(error)}
        </Typography>
      ) : null}

      <TransactionsGrid
        rows={all}
        month={month}
        status={loaded && status === "loading" ? "succeeded" : status}
        onMonthFilterChange={(v) => {
          // grid emite "ALL" quando seleciona todos
          dispatch(setMonth(v === "ALL" ? "" : v));
        }}
      />
    </Stack>
  );
}
