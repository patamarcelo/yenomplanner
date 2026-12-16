// A closed month has its actual number of calendar days; an open month
// ends today. Future months do not have an observed series.
export function monthlySeriesLastDay(ym, today = new Date()) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym || "")) return 0;
  const current = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0");
  if (ym > current) return 0;
  if (ym === current) return today.getDate();
  const [year, month] = ym.split("-").map(Number);
  return new Date(year, month, 0).getDate();
}

export function monthlySeriesValue(days, day, lastDay, field = "cumulative") {
  if (!Number.isInteger(day) || day < 1 || day > lastDay) return null;
  const value = days?.[day - 1]?.[field];
  return value == null || !Number.isFinite(Number(value)) ? null : Number(Number(value).toFixed(2));
}
