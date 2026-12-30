import type { Policy, Meta } from "../shared/backup";
export function next(p: Policy, now = Date.now()) {
  if (!p.interval) return 0;
  if (p.interval % 1440) return now + p.interval * 60000;
  const d = new Date(now);
  d.setHours(0, p.minutes, 0, 0);
  if (+d <= now) d.setDate(d.getDate() + p.interval / 1440);
  return +d;
}
export function expired(items: Meta[], p: Policy, now = Date.now()) {
  let bytes = 0;
  return items
    .filter((m) => m.kind === "auto" && !m.pin)
    .sort((a, b) => b.at - a.at)
    .filter((m, i) => {
      bytes += m.size;
      return (
        i > 0 &&
        (i >= p.keep ||
          now - m.at > p.days * 86400000 ||
          bytes > p.mb * 1048576)
      );
    });
}
export function configure(p: Policy, input: Policy) {
  for (const [k, min, max] of [
    ["minutes", 0, 1439],
    ["keep", 1, 10000],
    ["days", 1, 36500],
    ["mb", 1, 10000000],
    ["interval", 0, 525600],
  ] as const) {
    const n = input[k];
    if (!Number.isInteger(n) || n < min || n > max)
      throw Error(
        "Проверьте значения расписания. Минимальный лимит хранения — 1.",
      );
  }
  const out = {
    ...p,
    minutes: input.minutes,
    interval: input.interval,
    start: !!input.start,
    exit: !!input.exit,
    keep: input.keep,
    days: input.days,
    mb: input.mb,
  };
  out.next = next(out);
  return out;
}
