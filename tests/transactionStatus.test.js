import assert from "node:assert/strict";
import { test } from "node:test";
import { getInstallmentStatus, isConfirmedWithoutInvoice } from "../src/utils/transactionStatus.js";

const statuses = (status) => Array.from({ length: 6 }, (_, index) => getInstallmentStatus(status, index));

test("confirmed purchases keep all installments confirmed", () => {
  assert.deepEqual(statuses("confirmed"), Array(6).fill("confirmed"));
});

test("paid and overdue purchases preserve the first status and confirm future installments", () => {
  for (const status of ["paid", "overdue"]) {
    assert.deepEqual(statuses(status), [status, ...Array(5).fill("confirmed")]);
  }
});

test("explicitly planned purchases remain planned", () => {
  assert.deepEqual(statuses("planned"), Array(6).fill("planned"));
});

test("only confirmed transactions without an invoice are eligible for reconciliation", () => {
  assert.equal(isConfirmedWithoutInvoice({}, "confirmed"), true);
  for (const status of ["planned", "paid", "invoiced", "overdue", ""]) {
    assert.equal(isConfirmedWithoutInvoice({}, status), false);
  }
  for (const field of ["invoice", "invoiceId", "invoice_id"]) {
    assert.equal(isConfirmedWithoutInvoice({ [field]: "existing-invoice" }, "confirmed"), false);
    assert.equal(isConfirmedWithoutInvoice({ [field]: null }, "confirmed"), true);
  }
});
