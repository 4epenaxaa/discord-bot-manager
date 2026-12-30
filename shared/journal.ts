export const categories = {
  commands: "Команды",
  messages: "Сообщения",
  members: "Участники",
  voice: "Голосовые каналы",
  moderation: "Модерация",
  roles: "Роли и права",
  channels: "Каналы",
  server: "Сервер",
  security: "Безопасность",
};
export type Category = keyof typeof categories;
export const groups = Object.keys(categories) as Category[];
export const periods = [7, 14, 30, 90, 180, 365, 0];
export const risks = {
  channels: "Удаление каналов",
  roles: "Удаление ролей",
  bans: "Массовые баны",
  kicks: "Массовые исключения",
  admin: "Выдача прав администратора",
  bot: "Добавление бота",
  webhook: "Создание вебхука",
  permissions: "Изменения разрешений",
};
export type Risk = keyof typeof risks;
export type Threshold = { count: number; seconds: number; channel: string };
export type JournalConfig = {
  enabled: boolean;
  text: boolean;
  files: boolean;
  days: number;
  perGroup: Partial<Record<Category, number>>;
  maxMB: number;
  routes: Partial<Record<Category, string>>;
  excludeUsers: string[];
  excludeRoles: string[];
  excludeChannels: string[];
  alarms: Partial<Record<Risk, Threshold>>;
};
export const initialJournal: JournalConfig = {
  enabled: false,
  text: false,
  files: false,
  days: 30,
  perGroup: {},
  maxMB: 128,
  routes: {},
  excludeUsers: [],
  excludeRoles: [],
  excludeChannels: [],
  alarms: {},
};
export type Entry = {
  category: Category;
  kind: string;
  event: string;
  created: number;
  actor?: string;
  target?: string;
  authorName?: string;
  channel?: string;
  role?: string;
  detail?: string;
  before?: string;
  after?: string;
  risks?: Risk[];
  roles?: string[];
  participant?: string;
  origin?: string;
  parent?: string;
};
export type Row = Entry & {
  seq: number;
  file?: string;
  size: number;
  delivery: number;
};
export type Filter = {
  category?: Category;
  user?: string;
  actor?: string;
  channel?: string;
  role?: string;
  kind?: string;
  text?: string;
  from?: number;
  to?: number;
  before?: number;
};
export type RecentEvent = Pick<
  Row,
  "category" | "kind" | "seq" | "created" | "authorName"
>;
export type Page = {
  rows: Row[];
  counts: Partial<Record<Category, number>>;
  bytes: number;
  database: number;
  pending: number;
  failed: number;
  more: boolean;
};
export type JournalTask =
  | { op: "recent" }
  | { op: "list"; filter: Filter }
  | { op: "save"; config: JournalConfig }
  | { op: "clear"; category?: Category }
  | { op: "export"; filter: Filter; format: "json" | "csv" }
  | { op: "restore"; seq: number; filter: Filter }
  | { op: "file"; seq: number };
export function validateJournal(c: JournalConfig) {
  const id = (s: string) => typeof s === "string" && /^\d{1,22}$/.test(s);
  const range = (v: number, max: number) =>
    Number.isInteger(v) && v >= 1 && v <= max;
  if (
    ![c.enabled, c.text, c.files].every((x) => typeof x === "boolean") ||
    !periods.includes(c.days) ||
    !range(c.maxMB, 4096) ||
    ![c.excludeUsers, c.excludeRoles, c.excludeChannels].every(
      (x) => Array.isArray(x) && x.length <= 500 && x.every(id),
    ) ||
    Object.entries(c.routes).some(
      ([k, v]) => !Object.hasOwn(categories, k) || (v !== "" && !id(v)),
    ) ||
    Object.entries(c.perGroup).some(
      ([k, d]) => !Object.hasOwn(categories, k) || !periods.includes(d),
    ) ||
    Object.entries(c.alarms).some(
      ([k, v]) =>
        !Object.hasOwn(risks, k) ||
        !range(v.count, 1000) ||
        !range(v.seconds, 3600) ||
        (v.channel !== "" && !id(v.channel)),
    )
  )
    throw Error("Проверьте сроки, каналы, участников и пороги аудита.");
}
export function destinations(c: JournalConfig) {
  return [
    ...new Set(
      [
        ...Object.values(c.routes),
        ...Object.values(c.alarms).map((x) => x.channel),
      ].filter(Boolean),
    ),
  ];
}
