import test from "node:test";
import assert from "node:assert/strict";
import { normalizeRevenues, filterRevenues, summarizeRevenues, groupRevenues, revenuePeriod, previousRevenuePeriod, revenueSeries } from "../src/utils/revenueAnalytics.js";

const categories = [{ id: 7, slug: "transferencia", name: "Transferência" }, { id: 8, slug: "servicos", name: "Serviços" }];
const tx = (id, extra = {}) => ({ id, direction: "income", merchant: "Cliente A", charge_date: "2026-12-10", amount_cents: 12345, status: "paid", currency: "BRL", category_id: 8, ...extra });
const range = { start: "2026-12-01", end: "2026-12-31" };
const today = "2026-12-16";

test("only income transactions, exclude transfers by numeric ID and slug, deduplicate, keep manual and fiscal", () => {
  const rows = normalizeRevenues([tx("a"), tx("a"), tx("b", { client_id: "nfse-receivable-1" }), tx("c", { direction: "expense" }), tx("d", { category_id: 7 }), tx("e", { category_id: "transferencia" }), tx("f", { category_id: "cc_payment" }), tx("g", { kind: "transfer" })], categories, [], today);
  assert.equal(rows.length, 2);
  assert.equal(summarizeRevenues(rows).received, 24690);
  assert.deepEqual(rows.map(r => r.source), ["Lançamento", "NFS-e"]);
});
test("separate settled, future pending and overdue; never count confirmed as received", () => {
  const rows = normalizeRevenues([tx("a"), tx("b", { status: "confirmed", charge_date: "2026-12-20" }), tx("c", { status: "planned" }), tx("d", { status: "overdue", charge_date: "2026-12-22" })], categories, [], today);
  assert.deepEqual(summarizeRevenues(rows), { received: 12345, pending: 12345, overdue: 24690, expected: 49380, receivedCount: 1, pendingCount: 1, overdueCount: 2, count: 4 });
  assert.equal(filterRevenues(rows, range, { status: "paid" }).length, 1);
  assert.equal(filterRevenues(rows, range, { status: "open" }).length, 1);
});
test("filter dates, payer, account, category and currency; group names by whitespace and case", () => {
  const rows = normalizeRevenues([tx("a", { merchant: " Cliente  A ", account_id: "1" }), tx("b", { merchant: "CLIENTE A", account_id: "1", category_id: "servicos" }), tx("c", { currency: "USD" }), tx("d", { charge_date: "2026-11-30" })], categories, [], today);
  const result = filterRevenues(rows, range, { currency: "BRL", payers: ["cliente a"], accounts: ["1"], categories: ["servicos"] });
  assert.equal(result.length, 2);
  assert.equal(groupRevenues(result)[0].received, 24690);
  assert.equal(groupRevenues(result).length, 1);
  assert.equal(filterRevenues(rows, { start: range.end, end: range.start }).length, 0);
});
test("calendar comparison, leap year, zero-filled daily and monthly series", () => {
  assert.deepEqual(revenuePeriod("previous", "2024-03-16"), { start: "2024-02-01", end: "2024-02-29" });
  assert.deepEqual(previousRevenuePeriod(range, "month"), { start: "2026-11-01", end: "2026-11-30" });
  assert.deepEqual(previousRevenuePeriod({ start: "2026-12-10", end: "2026-12-12" }, "custom"), { start: "2026-12-07", end: "2026-12-09" });
  const rows = normalizeRevenues([tx("a")], categories, [], today);
  assert.equal(revenueSeries(rows, range).length, 31);
  assert.equal(revenueSeries(rows, range)[9].received, 12345);
  assert.equal(revenueSeries(rows, { start: "2026-11-01", end: "2026-12-31" }).length, 2);
});
