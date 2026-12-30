import type { Ranking, Score } from "./ranking";
export const filters = {
  flood: "Флуд",
  repeat: "Повтор сообщений",
  links: "Ссылки",
  invites: "Приглашения Discord",
  mentions: "Массовые упоминания",
  caps: "Заглавные буквы",
  emoji: "Эмодзи",
  zalgo: "Zalgo",
  stickers: "Спам стикерами",
  files: "Спам вложениями",
  phishing: "Подозрительные домены",
  trap: "Канал-ловушка",
  words: "Запрещённая фраза",
};
export const limits: Partial<Record<Filter, number>> = {
  flood: 6,
  repeat: 3,
  mentions: 5,
  caps: 80,
  emoji: 10,
  zalgo: 4,
  stickers: 4,
  files: 5,
};
export const responses = {
  log: "Только журнал",
  delete: "Удалить",
  warn: "Удалить и предупредить",
  timeout: "Удалить и выдать мут",
  kick: "Удалить и исключить",
  ban: "Удалить и забанить",
};
export type FilterConfig = {
  limit?: number;
  minimum?: number;
  seconds?: number;
  minutes?: number;
  response?: keyof typeof responses;
  users?: string[];
  roles?: string[];
  channels?: string[];
  allow?: string[];
  deny?: string[];
  denyOnly?: boolean;
  channel?: string;
};
export type Filter = keyof typeof filters;
export type Rules = {
  enabled: boolean;
  checks: Filter[];
  options?: Partial<Record<Filter, FilterConfig>>;
  users?: string[];
  words: string;
  channels: string[];
  roles: string[];
  response: "log" | "delete" | "warn" | "timeout";
};
export const defaults: Rules = {
  enabled: false,
  checks: ["flood", "repeat"],
  words: "",
  channels: [],
  roles: [],
  response: "log",
};
export type Choice = { id: string; name: string };
export type Community = {
  channel: string;
  welcome: string;
  farewell: string;
  initial: string;
  restore: boolean;
  restoreNick: boolean;
  roles: string[];
  mode: "buttons" | "menu" | "reactions";
  panel?: string;
};
export const emptyCommunity: Community = {
  channel: "",
  welcome: "",
  farewell: "",
  initial: "",
  restore: false,
  restoreNick: false,
  roles: [],
  mode: "buttons",
};
export const symbols = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣"];
export const renderText = (
  text: string,
  user: string,
  server: string,
  count: number,
) =>
  text.replace(/\{(user|server|count)\}/g, (key) =>
    key === "{user}" ? user : key === "{server}" ? server : String(count),
  );
export type Modules = {
  peopleEnabled?: boolean;
  stats?: import("./stats").StatsConfig;
  journal?: import("./journal").JournalConfig;
  moderation?: import("./moderation").Options;
  ranking: Ranking;
  rules: Rules;
  community: Community;
};
export type ModuleStatus = {
  ranking: Ranking;
  leaders: Score[];
  voiceLeaders?: { id: string; name: string; ms: number }[];
  leaderAvatar?: string;
  hasPhoto: boolean;
  voiceChannels: Choice[];
  community: Community;
  membersAllowed?: boolean;
  contentAllowed?: boolean;
  membersReady: boolean;
  roleHint?: string;
  assignable: Choice[];
  rules: Rules;
  contentReady: boolean;
  channels: Choice[];
  roles: Choice[];
};

export function intentStatus(active: boolean, allowed?: boolean) {
  if (active) return "Используется";
  if (allowed === undefined) return "Нет данных от Discord";
  return allowed ? "Включено в Discord" : "Выключено в Discord";
}
