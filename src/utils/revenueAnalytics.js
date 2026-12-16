import { buildCategoryLookup } from "./categoryLookup.js";

// Transactions are the only source of revenue. Keep calculations in integer cents.
const normalize = value => String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
const fold = value => normalize(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const transferKeys = new Set(["transferencia", "transferencias", "transfer", "cc_payment"]);
const statusMap = { pago: "paid", previsto: "planned", confirmado: "confirmed", atraso: "overdue" };
export const revenueStatusLabels = { paid: "Recebido", planned: "Previsto", confirmed: "Confirmado", invoiced: "Faturado", overdue: "Vencido", pending: "Pendente" };

export function localISO(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}
const iso = date => date.toISOString().slice(0, 10);
const utcDate = value => new Date(value + "T00:00:00Z");
const shiftDays = (value, days) => { const d = utcDate(value); d.setUTCDate(d.getUTCDate() + days); return iso(d); };
const monthStart = (value, offset = 0) => { const d = utcDate(value.slice(0, 7) + "-01"); d.setUTCMonth(d.getUTCMonth() + offset); return iso(d); };
const monthEnd = value => shiftDays(monthStart(value, 1), -1);
const dayCount = (start, end) => Math.round((utcDate(end) - utcDate(start)) / 86400000) + 1;
export function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "") && Number.isFinite(+utcDate(value)) && iso(utcDate(value)) === value;
}
export function revenuePeriod(preset, today = localISO()) {
  if (preset === "previous") { const start = monthStart(today, -1); return { start, end: monthEnd(start) }; }
  if (preset === "year") return { start: today.slice(0, 4) + "-01-01", end: today.slice(0, 4) + "-12-31" };
  const months = { month: 1, "3m": 3, "6m": 6, "12m": 12 }[preset] || 1;
  return { start: monthStart(today, 1 - months), end: monthEnd(today) };
}
export function previousRevenuePeriod(range, preset) {
  const { start, end } = range;
  if (!validDate(start) || !validDate(end) || start > end) return null;
  if (preset !== "custom") {
    const months = { month: 1, previous: 1, "3m": 3, "6m": 6, "12m": 12, year: 12 }[preset] || 1;
    return { start: monthStart(start, -months), end: shiftDays(start, -1) };
  }
  return { start: shiftDays(start, -dayCount(start, end)), end: shiftDays(start, -1) };
}

export function normalizeRevenues(transactions = [], categories = [], accounts = [], today = localISO()) {
  const categoryLookup = buildCategoryLookup(categories);
  const accountLookup = new Map(accounts.map(account => [String(account.id), account]));
  const seen = new Set();
  const rows = [];
  for (const tx of transactions) {
    if (normalize(tx?.direction) !== "income") continue;
    const categoryId = String(tx.category_id ?? tx.categoryId ?? "outros");
    const category = categoryLookup.get(categoryId);
    if (normalize(tx.kind) === "transfer" || [categoryId, category?.slug, category?.name].some(v => transferKeys.has(fold(v)))) continue;
    const date = String(tx.charge_date ?? tx.chargeDate ?? "").slice(0, 10);
    const cents = Math.abs(Number(tx.amount_cents ?? Math.round(Number(tx.amount) * 100)));
    if (!validDate(date) || !Number.isSafeInteger(cents) || cents <= 0) continue;
    const id = String(tx.id ?? tx.client_id ?? tx.clientId ?? "");
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    const originalStatus = statusMap[normalize(tx.status)] || normalize(tx.status);
    const status = originalStatus === "paid" ? "paid" : originalStatus === "overdue" || date < today ? "overdue" :
      ["planned", "confirmed", "invoiced"].includes(originalStatus) ? originalStatus : "pending";
    const payer = String(tx.merchant ?? "").trim().replace(/\s+/g, " ") || "Sem pagador";
    const accountId = String(tx.account_id ?? tx.accountId ?? "");
    rows.push({
      id, date, cents, payer, payerKey: normalize(payer), status, originalStatus,
      categoryKey: String(category?.slug || category?.id || categoryId),
      category: category?.name || categoryId,
      accountKey: accountId, account: accountLookup.get(accountId)?.name || (accountId ? "Conta não identificada" : "Sem conta"),
      currency: String(tx.currency || "BRL").toUpperCase(),
      description: tx.description || "", kind: tx.kind || "one_off",
      source: String(tx.client_id ?? tx.clientId ?? "").startsWith("nfse-receivable-") ? "NFS-e" : "Lançamento",
    });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}
export function filterRevenues(rows, range, filters = {}) {
  if (!range || !validDate(range.start) || !validDate(range.end) || range.start > range.end) return [];
  return rows.filter(row =>
    row.date >= range.start && row.date <= range.end &&
    (!filters.currency || row.currency === filters.currency) &&
    (!filters.payers?.length || filters.payers.includes(row.payerKey)) &&
    (!filters.categories?.length || filters.categories.includes(row.categoryKey)) &&
    (!filters.accounts?.length || filters.accounts.includes(row.accountKey)) &&
    (!filters.status || filters.status === "all" || (filters.status === "open" ? row.status !== "paid" && row.status !== "overdue" : row.status === filters.status))
  );
}
export function summarizeRevenues(rows) {
  const summary = { received: 0, pending: 0, overdue: 0, expected: 0, receivedCount: 0, pendingCount: 0, overdueCount: 0, count: rows.length };
  for (const row of rows) {
    summary.expected += row.cents;
    if (row.status === "paid") { summary.received += row.cents; summary.receivedCount++; }
    else if (row.status === "overdue") { summary.overdue += row.cents; summary.overdueCount++; }
    else { summary.pending += row.cents; summary.pendingCount++; }
  }
  return summary;
}
export function groupRevenues(rows, dimension = "payer") {
  const keyField = { payer: "payerKey", category: "categoryKey", account: "accountKey" }[dimension] || "payerKey";
  const labelField = { payer: "payer", category: "category", account: "account" }[dimension] || "payer";
  const groups = new Map();
  for (const row of rows) {
    const key = row[keyField];
    if (!groups.has(key)) groups.set(key, { key, label: row[labelField], rows: [] });
    groups.get(key).rows.push(row);
  }
  return [...groups.values()].map(({ key, label, rows: list }) => ({ key, label, ...summarizeRevenues(list) }))
    .sort((a, b) => b.received - a.received || b.expected - a.expected || a.label.localeCompare(b.label, "pt-BR"));
}
export function revenueSeries(rows, range) {
  if (!range || !validDate(range.start) || !validDate(range.end) || range.start > range.end) return [];
  const daily = dayCount(range.start, range.end) <= 31;
  const buckets = new Map();
  const keyFor = date => daily ? date : date.slice(0, 7);
  let cursor = daily ? range.start : monthStart(range.start);
  while (cursor <= range.end) {
    const key = keyFor(cursor);
    const [year, month, day] = cursor.split("-");
    buckets.set(key, { key, label: daily ? day + "/" + month : month + "/" + year.slice(2), received: 0, pending: 0, overdue: 0 });
    cursor = daily ? shiftDays(cursor, 1) : monthStart(cursor, 1);
  }
  for (const row of rows) {
    const bucket = buckets.get(keyFor(row.date));
    if (bucket) bucket[row.status === "paid" ? "received" : row.status === "overdue" ? "overdue" : "pending"] += row.cents;
  }
  return [...buckets.values()];
}
