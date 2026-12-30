import { DateTime } from "luxon";
import type { Layout } from "./layout";
export const periods = {
  once: 0,
  hour: 3600000,
  day: 86400000,
  week: 604800000,
};
export type Draft = {
  channel: string;
  content: string;
  due: number;
  period: keyof typeof periods;
  zone: string;
  layout?: Layout;
  files?: Uint8Array[];
};
export type Publication = Draft & {
  id: string;
  state: "waiting" | "sending" | "sent" | "review" | "blocked";
  attempts?: number;
};
export type PlanAction =
  | { action: "add" | "test"; draft: Draft }
  | { action: "remove" | "retry"; id: string };
export function parseDate(value: string, zone: string) {
  const d = DateTime.fromISO(value, { zone });
  if (!d.isValid || d.toFormat("yyyy-MM-dd'T'HH:mm") !== value)
    throw Error("Такого местного времени нет. Выберите другую дату или час.");
  return d.toMillis();
}
export function nextDue(
  due: number,
  period: Draft["period"],
  now: number,
  zone = "UTC",
) {
  if (period === "once") return null;
  if (period === "hour")
    return (
      due +
      (Math.floor(Math.max(0, now - due) / periods.hour) + 1) * periods.hour
    );
  const start = DateTime.fromMillis(due, { zone }),
    end = DateTime.fromMillis(now, { zone });
  const days = period === "week" ? 7 : 1;
  let n = Math.max(1, Math.floor(end.diff(start, "days").days / days));
  let next = start.plus({ days: n * days });
  if (next.toMillis() <= now) next = start.plus({ days: ++n * days });
  return next.toMillis();
}
