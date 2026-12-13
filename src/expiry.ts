export function expiry(period: string, now = Date.now()) {
  if (period === "forever") return null;
  if (period === "month") {
    const d = new Date(now),
      day = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth() + 2, 0);
    d.setUTCDate(Math.min(day, d.getUTCDate()));
    return d.getTime();
  }
  if (!["1", "24", "168"].includes(period)) throw Error("Invalid duration");
  return now + Number(period) * 3600000;
}
