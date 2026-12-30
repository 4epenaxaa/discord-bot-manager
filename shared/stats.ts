export const metrics = {
  messages: "Сообщения",
  voice: "Время в голосе",
  sessions: "Голосовые сессии",
  xp: "Заработано XP",
  active: "Активные",
  days: "Активных дней",
  joins: "Вступили",
  leaves: "Вышли",
  growth: "Прирост",
  punishments: "Наказания",
  peak: "Пик в голосе",
  authors: "Авторов",
  average: "Средняя сессия",
};
export type Metric = keyof typeof metrics;
export const leaders: Metric[] = [
  "messages",
  "voice",
  "xp",
  "days",
  "sessions",
];
export type Frequency = "daily" | "weekly" | "monthly";
export const frequencies = {
  daily: "Ежедневно",
  weekly: "По понедельникам",
  monthly: "1-го числа",
};
export type StatsConfig = {
  enabled: boolean;
  zone: number;
  solo: boolean;
  afk: boolean;
  users: string[];
  roles: string[];
  channels: string[];
  reports: Frequency[];
  channel: string;
  time: string;
  fields: Metric[];
  top: boolean;
};
export const initialStats: StatsConfig = {
  enabled: false,
  zone: 0,
  solo: false,
  afk: false,
  users: [],
  roles: [],
  channels: [],
  reports: [],
  channel: "",
  time: "09:00",
  fields: ["messages", "active", "voice", "joins", "leaves", "growth"],
  top: true,
};
export const hour = 3600000,
  day = 24 * hour;
export function localDay(time: number, zone: number) {
  return Math.floor((time + zone * hour) / day);
}
export function iso(d: number) {
  return new Date(d * day).toISOString().slice(0, 10);
}
export type Period = { days: number } | { from: string; to: string };
export function range(p: Period, zone: number, now = Date.now()) {
  const today = localDay(now, zone);
  const start =
    "days" in p
      ? p.days === 0
        ? 0
        : today + 1 - p.days
      : Date.parse(p.from + "T00:00:00Z") / day;
  const end = "days" in p ? today : Date.parse(p.to + "T00:00:00Z") / day;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > today ||
    end < start ||
    ("days" in p && ![0, 1, 7, 30, 90, 365].includes(p.days))
  )
    throw Error("Проверьте даты периода.");
  return { start, end };
}
export function validateStats(c: StatsConfig) {
  if (
    !Number.isInteger(c.zone) ||
    c.zone < -12 ||
    c.zone > 14 ||
    ![c.enabled, c.solo, c.afk, c.top].every((v) => typeof v === "boolean") ||
    ![c.users, c.channels, c.roles].every(
      (a) =>
        Array.isArray(a) &&
        a.length <= 500 &&
        a.every((id) => /^\d{1,20}$/.test(id)),
    ) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(c.time) ||
    !Array.isArray(c.fields) ||
    new Set(c.fields).size !== c.fields.length ||
    !c.fields.every((x) => Object.hasOwn(metrics, x)) ||
    !Array.isArray(c.reports) ||
    !c.reports.every((x) => Object.hasOwn(frequencies, x)) ||
    (c.reports.length && (!/^\d{1,20}$/.test(c.channel) || !c.fields.length))
  )
    throw Error("Проверьте исключения, время, канал и показатели отчёта.");
}
export function included(
  c: StatsConfig,
  user: string,
  channel = "",
  roles: string[] = [],
  parent?: string | null,
) {
  return (
    c.enabled &&
    !c.users.includes(user) &&
    !c.channels.includes(channel) &&
    (!parent || !c.channels.includes(parent)) &&
    !roles.some((r) => c.roles.includes(r))
  );
}

export type Totals = Record<Metric, number>;
export type StatRow = Totals & {
  id: string;
  name: string;
  last: number;
  joined?: number | null;
  avatar?: string;
  level?: number;
};
export type StatsQuery = { period: Period; user?: string; channel?: string };
export type StatsTask = StatsQuery &
  (
    | { op: "read" }
    | { op: "save"; config: StatsConfig }
    | { op: "reset"; confirm: string }
    | { op: "export"; format: "json" | "csv" }
  );
export type Dashboard = {
  start: number;
  end: number;
  zone: number;
  members: number;
  current: Totals;
  previous?: Totals;
  people: StatRow[];
  channels: StatRow[];
  series: { label: string; values: Totals }[];
  heat: number[];
};
export function display(k: Metric, v: number) {
  if (k !== "voice" && k !== "average") return v.toLocaleString("ru");
  const min = Math.floor(v / 60000);
  return min
    ? Math.floor(min / 60) + " ч " + (min % 60) + " мин"
    : Math.floor(v / 1000) + " с";
}
export function sorted(rows: StatRow[], metric: Metric) {
  return rows
    .filter((r) => r[metric] > 0)
    .sort(
      (a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name, "ru"),
    );
}
