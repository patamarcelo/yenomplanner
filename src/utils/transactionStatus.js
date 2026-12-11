// Status rules shared by installment creation and invoice reconciliation.
export function getInstallmentStatus(baseStatus, index) {
  if (index === 0 || baseStatus === "planned") return baseStatus;
  return "confirmed";
}

export function isConfirmedWithoutInvoice(tx, status) {
  return status === "confirmed" && !(tx?.invoice || tx?.invoiceId || tx?.invoice_id);
}
