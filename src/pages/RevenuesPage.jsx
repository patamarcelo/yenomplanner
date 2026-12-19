import React, { useMemo, useState } from "react";
import { Alert, Autocomplete, Box, Button, Chip, CircularProgress, LinearProgress, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TextField, Typography, useTheme } from "@mui/material";
import FileDownloadRoundedIcon from "@mui/icons-material/FileDownloadRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import TrendingUpRoundedIcon from "@mui/icons-material/TrendingUpRounded";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDispatch, useSelector } from "react-redux";
import { selectTransactionsApi, selectTransactionsStatus } from "../store/transactionsSlice";
import { selectCategories } from "../store/categoriesSlice";
import { selectHideValues } from "../store/uiSlice";
import { bootstrapThunk } from "../store/bootstrapThunk";
import { filterRevenues, groupRevenues, localISO, normalizeRevenues, previousRevenuePeriod, revenuePeriod, revenueSeries, revenueStatusLabels, summarizeRevenues, validDate } from "../utils/revenueAnalytics.js";

const presets = [["month", "Mês atual"], ["previous", "Mês anterior"], ["3m", "Últimos 3 meses"], ["6m", "Últimos 6 meses"], ["12m", "Últimos 12 meses"], ["year", "Ano atual"], ["custom", "Personalizado"]];
const statuses = [["all", "Todos os status"], ["paid", "Recebidos"], ["open", "A receber (não vencidos)"], ["planned", "Previstos"], ["confirmed", "Confirmados"], ["invoiced", "Faturados"], ["overdue", "Vencidos"]];
const dimensions = { payer: "Pagador", category: "Categoria", account: "Conta" };
const dimensionFilters = { payer: "payers", category: "categories", account: "accounts" };
const emptyFilters = { payers: [], categories: [], accounts: [], status: "all" };
const EMPTY = [];
const formatDate = value => validDate(value) ? value.split("-").reverse().join("/") : "—";
const formatPercent = value => Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + "%";
const sectionSx = { p: { xs: 1.5, sm: 2.5 }, borderRadius: "12px", minWidth: 0, boxShadow: "none" };
const tableHeadSx = { "& .MuiTableCell-head": { fontWeight: 750, color: "text.secondary", whiteSpace: "nowrap" } };
const statusColor = { paid: "success", overdue: "error", confirmed: "info", planned: "default", invoiced: "info", pending: "default" };

function currencyText(cents, currency) {
  try {
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(cents / 100);
  } catch {
    return (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + currency;
  }
}

function FilterMulti({ label, options, value, onChange }) {
  const lookup = useMemo(() => new Map(options.map(item => [item.key, item.label])), [options]);
  return <Autocomplete
    multiple size="small" disableCloseOnSelect limitTags={1}
    options={options.map(item => item.key)}
    value={value}
    onChange={(_, next) => onChange(next)}
    getOptionLabel={key => lookup.get(key) || String(key || "Sem conta")}
    isOptionEqualToValue={(a, b) => a === b}
    noOptionsText="Nenhuma opção"
    renderInput={params => <TextField {...params} label={label} />}
    sx={{ minWidth: 0 }}
  />;
}

function Metric({ label, value, detail, color = "text.primary" }) {
  return <Paper variant="outlined" sx={{ ...sectionSx, p: { xs: 1.5, md: 2 }, minWidth: 0 }}>
    <Typography variant="body2" color="text.secondary" fontWeight={650}>{label}</Typography>
    <Typography sx={{ mt: .65, fontWeight: 850, fontSize: { xs: "1.15rem", md: "1.5rem" }, color, overflowWrap: "anywhere", fontVariantNumeric: "tabular-nums", letterSpacing: "-.025em" }}>{value}</Typography>
    <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: .6 }}>{detail}</Typography>
  </Paper>;
}

export default function RevenuesPage() {
  const theme = useTheme();
  const dispatch = useDispatch();
  const transactions = useSelector(selectTransactionsApi);
  const categories = useSelector(selectCategories);
  const accounts = useSelector(state => state.accounts?.accounts || EMPTY);
  const txStatus = useSelector(selectTransactionsStatus);
  const bootstrapStatus = useSelector(state => state.bootstrap?.status || "idle");
  const transactionsLoaded = useSelector(state => state.bootstrap.loaded.transactions);
  const bootstrapError = useSelector(state => state.bootstrap?.error);
  const hideValues = useSelector(selectHideValues);
  const today = localISO();
  const [preset, setPreset] = useState("month");
  const [custom, setCustom] = useState(() => revenuePeriod("month"));
  const [filters, setFilters] = useState(emptyFilters);
  const [currency, setCurrency] = useState("BRL");
  const [dimension, setDimension] = useState("payer");
  const [page, setPage] = useState(0);
  const [perPage, setPerPage] = useState(15);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  const range = useMemo(() => preset === "custom" ? custom : revenuePeriod(preset, today), [preset, custom, today]);
  const rangeValid = validDate(range.start) && validDate(range.end) && range.start <= range.end;
  const rows = useMemo(() => normalizeRevenues(transactions, categories, accounts, today), [transactions, categories, accounts, today]);
  const currencies = useMemo(() => [...new Set(["BRL", ...rows.map(row => row.currency)])].sort(), [rows]);
  const options = useMemo(() => ({
    payers: groupRevenues(rows, "payer").sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
    categories: groupRevenues(rows, "category").sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
    accounts: groupRevenues(rows, "account").sort((a, b) => a.label.localeCompare(b.label, "pt-BR")),
  }), [rows]);
  const activeFilters = useMemo(() => ({ ...filters, currency }), [filters, currency]);
  const filtered = useMemo(() => filterRevenues(rows, range, activeFilters), [rows, range, activeFilters]);
  const summary = useMemo(() => summarizeRevenues(filtered), [filtered]);
  const previousRange = useMemo(() => previousRevenuePeriod(range, preset), [range, preset]);
  const previous = useMemo(() => summarizeRevenues(filterRevenues(rows, previousRange, activeFilters)), [rows, previousRange, activeFilters]);
  const change = previous.received > 0 ? (summary.received - previous.received) / previous.received * 100 : null;
  const ranking = useMemo(() => groupRevenues(filtered, dimension), [filtered, dimension]);
  const series = useMemo(() => revenueSeries(filtered, range), [filtered, range]);
  const pageIndex = Math.min(page, Math.max(0, Math.ceil(filtered.length / perPage) - 1));
  const visibleRows = filtered.slice(pageIndex * perPage, (pageIndex + 1) * perPage);
  const loading = bootstrapStatus === "loading" || txStatus === "loading";
  const initialLoading = !transactionsLoaded && (loading || (txStatus === "idle" && bootstrapStatus === "idle"));
  const unavailable = !transactionsLoaded && (bootstrapStatus === "failed" || txStatus === "failed");
  const money = cents => hideValues ? "••••" : currencyText(cents, currency);
  const percent = value => hideValues ? "••••" : formatPercent(value);

  function updateFilter(key, value) {
    setFilters(old => ({ ...old, [key]: value }));
    setPage(0);
  }
  function changePreset(value) {
    if (value === "custom") setCustom(range);
    setPreset(value);
    setPage(0);
  }
  function changeDate(key, value) {
    setCustom({ ...range, [key]: value });
    setPreset("custom");
    setPage(0);
  }
  function clearFilters() {
    setFilters(emptyFilters);
    setCurrency("BRL");
    setPreset("month");
    setPage(0);
  }
  function selectGroup(key) {
    const field = dimensionFilters[dimension];
    updateFilter(field, filters[field].length === 1 && filters[field][0] === key ? [] : [key]);
  }
  async function exportExcel() {
    setExporting(true);
    setExportError("");
    try {
      const XLSX = await import("xlsx");
      const book = XLSX.utils.book_new();
      const summaryRows = [
        ["Período inicial", range.start], ["Período final", range.end], ["Moeda", currency],
        ["Recebido", summary.received / 100], ["A receber (não vencido)", summary.pending / 100],
        ["Vencido", summary.overdue / 100], ["Total esperado", summary.expected / 100],
        ["Quantidade", summary.count], ["Referência", "Data de cobrança dos lançamentos"],
      ];
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(summaryRows), "Resumo");
      XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(ranking.map(item => ({
        [dimensions[dimension]]: item.label, Recebido: item.received / 100, "A receber": item.pending / 100,
        Vencido: item.overdue / 100, Total: item.expected / 100, "Participação (%)": summary.received ? item.received / summary.received * 100 : 0,
      }))), "Consolidado");
      XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(filtered.map(row => ({
        Data: row.date, Pagador: row.payer, Descrição: row.description, Categoria: row.category, Conta: row.account,
        Status: revenueStatusLabels[row.status] || row.status, Origem: row.source, Valor: row.cents / 100, Moeda: row.currency,
      }))), "Lançamentos");
      XLSX.writeFile(book, "receitas-" + range.start + "-" + range.end + ".xlsx");
    } catch {
      setExportError("Não foi possível exportar o arquivo. Tente novamente.");
    } finally {
      setExporting(false);
    }
  }

  return <Stack spacing={2} sx={{ width: "100%", minWidth: 0, maxWidth: 1440, mx: "auto", py: { xs: 1, md: 2 } }}>
    <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} gap={1.5}>
      <Box>
        <Stack direction="row" spacing={1} alignItems="center">
          <TrendingUpRoundedIcon color="success" />
          <Typography variant="h5" fontWeight={850}>Receitas</Typography>
        </Stack>
        <Typography color="text.secondary" variant="body2">Acompanhe suas entradas, recebimentos e fontes de receita.</Typography>
      </Box>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Button size="small" variant="outlined" startIcon={loading ? <CircularProgress size={15} /> : <RefreshRoundedIcon />} disabled={loading} onClick={() => dispatch(bootstrapThunk())}>Atualizar</Button>
        <Button size="small" variant="outlined" startIcon={<FileDownloadRoundedIcon />} disabled={!filtered.length || exporting || hideValues || !transactionsLoaded} onClick={exportExcel}>{exporting ? "Exportando..." : "Excel"}</Button>
      </Stack>
    </Stack>
    {exportError && <Alert severity="error">{exportError}</Alert>}
    {bootstrapStatus === "failed" && <Alert severity="warning" action={<Button color="inherit" size="small" onClick={() => dispatch(bootstrapThunk())}>Tentar novamente</Button>}>Não foi possível atualizar os dados. {transactionsLoaded ? "Exibindo os últimos dados carregados." : String(bootstrapError || "Verifique a conexão.")}</Alert>}
    <Paper variant="outlined" sx={sectionSx}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.5 }}>
        <Typography fontWeight={750}>Filtros</Typography>
        <Button size="small" onClick={clearFilters}>Limpar filtros</Button>
      </Stack>
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: { xs: "minmax(0,1fr)", sm: "repeat(2,minmax(0,1fr))", lg: "repeat(4,minmax(0,1fr))" } }}>
        <TextField select size="small" label="Período" value={preset} onChange={e => changePreset(e.target.value)}>{presets.map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}</TextField>
        <TextField size="small" type="date" label="Data inicial" value={range.start} onChange={e => changeDate("start", e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField size="small" type="date" label="Data final" value={range.end} onChange={e => changeDate("end", e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField select size="small" label="Status" value={filters.status} onChange={e => updateFilter("status", e.target.value)}>{statuses.map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}</TextField>
        <FilterMulti label="Pagador" options={options.payers} value={filters.payers} onChange={value => updateFilter("payers", value)} />
        <FilterMulti label="Categoria" options={options.categories} value={filters.categories} onChange={value => updateFilter("categories", value)} />
        <FilterMulti label="Conta" options={options.accounts} value={filters.accounts} onChange={value => updateFilter("accounts", value)} />
        <TextField select size="small" label="Moeda" value={currency} onChange={e => { setCurrency(e.target.value); setPage(0); }}>{currencies.map(item => <MenuItem key={item} value={item}>{item}</MenuItem>)}</TextField>
      </Box>
      {!rangeValid && <Alert severity="warning" sx={{ mt: 1.5 }}>Informe um intervalo de datas válido.</Alert>}
      <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1.5 }}>Referência: data de cobrança. Somente lançamentos de entrada; transferências internas não compõem a receita.</Typography>
    </Paper>
    {loading && <LinearProgress />}
    {initialLoading ? <Box sx={{ py: 6, textAlign: "center" }}><CircularProgress /><Typography color="text.secondary" sx={{ mt: 1 }}>Carregando receitas...</Typography></Box> : unavailable ? <Alert severity="error" action={<Button color="inherit" onClick={() => dispatch(bootstrapThunk())}>Atualizar</Button>}>Não foi possível carregar os lançamentos.</Alert> : rangeValid && <>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "repeat(2,minmax(0,1fr))", md: "repeat(4,minmax(0,1fr))" }, gap: { xs: 1, md: 1.5 } }}>
        <Metric label="Total recebido" value={money(summary.received)} color="success.main" detail={summary.receivedCount + " recebimento(s) · " + (change == null ? "Sem base anterior" : (change >= 0 ? "+" : "") + percent(change) + " vs. período anterior")} />
        <Metric label="A receber" value={money(summary.pending)} color="info.main" detail={summary.pendingCount + " lançamento(s) não vencido(s)"} />
        <Metric label="Receitas vencidas" value={money(summary.overdue)} color="error.main" detail={summary.overdueCount + " lançamento(s) em atraso"} />
        <Metric label="Total esperado" value={money(summary.expected)} detail={(summary.expected ? percent(summary.received / summary.expected * 100) : percent(0)) + " recebido no período"} />
      </Box>
      <Paper variant="outlined" sx={sectionSx}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ mb: 2 }}>
          <Box><Typography variant="subtitle1" fontWeight={800}>Evolução das receitas</Typography><Typography variant="caption" color="text.secondary">{formatDate(range.start)} a {formatDate(range.end)}</Typography></Box>
          <Typography variant="caption" color="text.secondary">{series.length <= 31 && series[0]?.key.length === 10 ? "Diário" : "Mensal"}</Typography>
        </Stack>
        {hideValues ? <Typography color="text.secondary" sx={{ textAlign: "center", py: 5 }}>Valores ocultos</Typography> : !filtered.length ? <Typography color="text.secondary" sx={{ textAlign: "center", py: 5 }}>Nenhuma entrada no período selecionado.</Typography> : <Box sx={{ height: { xs: 245, md: 310 }, minWidth: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={theme.palette.divider} vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: theme.palette.text.secondary, fontSize: 11 }} minTickGap={15} tickLine={false} />
              <YAxis tick={{ fill: theme.palette.text.secondary, fontSize: 11 }} tickFormatter={value => new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(value / 100)} width={48} tickLine={false} />
              <Tooltip formatter={(value, name) => [money(value), name]} contentStyle={{ backgroundColor: theme.palette.background.paper, border: "1px solid " + theme.palette.divider, borderRadius: 8, color: theme.palette.text.primary }} labelStyle={{ color: theme.palette.text.primary }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="received" name="Recebido" stackId="revenue" fill={theme.palette.success.main} maxBarSize={42} isAnimationActive={false} />
              <Bar dataKey="pending" name="A receber" stackId="revenue" fill={theme.palette.info.main} maxBarSize={42} isAnimationActive={false} />
              <Bar dataKey="overdue" name="Vencido" stackId="revenue" fill={theme.palette.error.main} maxBarSize={42} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </Box>}
      </Paper>
      <Paper variant="outlined" sx={sectionSx}>
        <Stack direction={{ xs: "column", sm: "row" }} alignItems={{ sm: "center" }} justifyContent="space-between" gap={1.5} sx={{ mb: 1.5 }}>
          <Box><Typography variant="subtitle1" fontWeight={800}>Receitas por {dimensions[dimension].toLocaleLowerCase("pt-BR")}</Typography><Typography variant="caption" color="text.secondary">Selecione uma linha para filtrar a análise.</Typography></Box>
          <TextField select size="small" label="Agrupar por" value={dimension} onChange={e => setDimension(e.target.value)} sx={{ minWidth: 150 }}>{Object.entries(dimensions).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}</TextField>
        </Stack>
        <TableContainer>
          <Table size="small" sx={{ ...tableHeadSx, minWidth: 620 }}>
            <TableHead><TableRow><TableCell>{dimensions[dimension]}</TableCell><TableCell align="right">Recebido</TableCell><TableCell align="right">A receber</TableCell><TableCell align="right">Vencido</TableCell><TableCell align="right">Participação</TableCell></TableRow></TableHead>
            <TableBody>
              {!ranking.length && <TableRow><TableCell colSpan={5} align="center">Nenhuma receita para os filtros selecionados.</TableCell></TableRow>}
              {ranking.map(item => {
                const share = summary.received ? item.received / summary.received * 100 : 0;
                return <TableRow key={item.key} hover selected={filters[dimensionFilters[dimension]].includes(item.key)}>
                  <TableCell sx={{ minWidth: 150 }}><Button size="small" color="inherit" onClick={() => selectGroup(item.key)} sx={{ textAlign: "left", justifyContent: "flex-start", fontWeight: 700, px: 0 }}>{item.label}</Button><Typography variant="caption" display="block" color="text.secondary">{item.count} lançamento(s)</Typography></TableCell>
                  <TableCell align="right" sx={{ color: "success.main", whiteSpace: "nowrap", fontWeight: 700 }}>{money(item.received)}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>{money(item.pending)}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: "nowrap", color: item.overdue ? "error.main" : "text.secondary" }}>{money(item.overdue)}</TableCell>
                  <TableCell align="right" sx={{ minWidth: 100 }}><Typography variant="body2">{percent(share)}</Typography>{!hideValues && <LinearProgress variant="determinate" value={share} color="success" sx={{ height: 4, mt: .5, borderRadius: "2px" }} />}</TableCell>
                </TableRow>;
              })}
              {!!ranking.length && <TableRow sx={{ "& td": { fontWeight: 800, borderTop: "1px solid", borderColor: "divider" } }}><TableCell>Total</TableCell><TableCell align="right">{money(summary.received)}</TableCell><TableCell align="right">{money(summary.pending)}</TableCell><TableCell align="right">{money(summary.overdue)}</TableCell><TableCell align="right">{percent(summary.received ? 100 : 0)}</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>
      <Paper variant="outlined" sx={sectionSx}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{ mb: 1.5 }}><Typography variant="subtitle1" fontWeight={800}>Histórico de entradas</Typography><Typography variant="caption" color="text.secondary">{filtered.length} lançamento(s)</Typography></Stack>
        {!filtered.length ? <Typography color="text.secondary" sx={{ textAlign: "center", py: 3 }}>Nenhum lançamento encontrado.</Typography> : <>
          <Box sx={{ display: { xs: "block", md: "none" } }}>
            {visibleRows.map((row, index) => <Box key={row.id || index} sx={{ py: 1.4, borderBottom: "1px solid", borderColor: "divider" }}>
              <Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1}>
                <Box sx={{ minWidth: 0 }}><Typography fontWeight={750} sx={{ overflowWrap: "anywhere" }}>{row.payer}</Typography><Typography variant="body2" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>{row.description || "—"}</Typography></Box>
                <Typography fontWeight={800} color={row.status === "paid" ? "success.main" : "text.primary"} sx={{ whiteSpace: "nowrap" }}>{money(row.cents)}</Typography>
              </Stack>
              <Stack direction="row" gap={.75} alignItems="center" flexWrap="wrap" sx={{ mt: .6 }}>
                <Typography variant="caption" color="text.secondary">{formatDate(row.date)} · {row.account} · {row.category}</Typography>
                <Chip size="small" variant="outlined" color={statusColor[row.status] || "default"} label={revenueStatusLabels[row.status] || row.status} />
              </Stack>
            </Box>)}
          </Box>
          <TableContainer sx={{ display: { xs: "none", md: "block" } }}>
            <Table size="small" sx={{ ...tableHeadSx, minWidth: 790 }}>
              <TableHead><TableRow><TableCell>Data</TableCell><TableCell>Pagador / descrição</TableCell><TableCell>Categoria</TableCell><TableCell>Conta</TableCell><TableCell>Status</TableCell><TableCell>Origem</TableCell><TableCell align="right">Valor</TableCell></TableRow></TableHead>
              <TableBody>{visibleRows.map((row, index) => <TableRow key={row.id || index} hover>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{formatDate(row.date)}</TableCell>
                <TableCell><Typography variant="body2" fontWeight={700}>{row.payer}</Typography><Typography variant="caption" color="text.secondary" sx={{ overflowWrap: "anywhere" }}>{row.description || "—"}</Typography></TableCell>
                <TableCell>{row.category}</TableCell><TableCell>{row.account}</TableCell>
                <TableCell><Chip size="small" variant="outlined" color={statusColor[row.status] || "default"} label={revenueStatusLabels[row.status] || row.status} /></TableCell>
                <TableCell>{row.source}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: "nowrap", fontWeight: 750, color: row.status === "paid" ? "success.main" : "text.primary" }}>{money(row.cents)}</TableCell>
              </TableRow>)}</TableBody>
            </Table>
          </TableContainer>
          <TablePagination component="div" count={filtered.length} page={pageIndex} rowsPerPage={perPage} rowsPerPageOptions={[15, 30, 50]} onPageChange={(_, next) => setPage(next)} onRowsPerPageChange={e => { setPerPage(Number(e.target.value)); setPage(0); }} labelRowsPerPage="Por página" labelDisplayedRows={({ from, to, count }) => from + "–" + to + " de " + count} sx={{ "& .MuiTablePagination-toolbar": { flexWrap: "wrap", justifyContent: "flex-end", px: 0, gap: .5 }, "& .MuiTablePagination-spacer": { display: { xs: "none", sm: "block" } }, "& .MuiTablePagination-selectLabel, & .MuiTablePagination-displayedRows": { fontSize: 12, my: 0 } }} />
        </>}
      </Paper>
    </>}
  </Stack>;
}
