export const events = {
  join: "Вступление",
  return: "Возвращение",
  bot: "Вход бота",
  leave: "Выход",
  kick: "Исключение",
  ban: "Блокировка",
};
export type Notice = {
  event: keyof typeof events;
  channel: string;
  text: string;
  template: string;
  banner: string;
  delay: number;
  remove: number;
  random: boolean;
  exclude: string[];
};
export type Layer = {
  kind: "text" | "avatar" | "image";
  value: string;
  x: number;
  y: number;
  size: number;
  color: string;
  font: string;
  opacity: number;
  round: boolean;
  shadow: boolean;
  stroke: number;
};
export type Design = {
  name: string;
  width: number;
  height: number;
  from: string;
  to: string;
  shade: number;
  background: string;
  layers: Layer[];
};
export const conditions = {
  join: "При вступлении",
  days: "Дней на сервере",
  age: "Возраст аккаунта, дней",
  level: "Уровень",
  messages: "Сообщения",
  voice: "Минут в голосовых каналах",
  boost: "Буст",
  role: "Есть роль",
  invite: "Код приглашения",
  verified: "Верификация",
  invites: "Активных приглашённых",
};
export type Condition = { kind: keyof typeof conditions; value: string };
export type Auto = {
  id: string;
  role: string;
  remove: boolean;
  reverse: boolean;
  delay: number;
  any: boolean;
  exclude: string[];
  when: Condition[];
};
export type Panel = {
  id: string;
  channel: string;
  message: string;
  title: string;
  template: string;
  category: string;
  mode: "buttons" | "menu" | "reaction";
  items: {
    role: string;
    label: string;
    emoji: string;
    description: string;
    color: number;
    limit: number;
  }[];
  required: string;
  level: number;
  min: number;
  max: number;
};
export type Verify = {
  mode: "off" | "button" | "reaction" | "captcha" | "manual";
  channel: string;
  message: string;
  text: string;
  pending: string;
  roles: string[];
  age: number;
  attempts: number;
  kick: number;
};
export type Settings = {
  notices: Notice[];
  designs: Design[];
  rules: Auto[];
  panels: Panel[];
  verify: Verify;
  restore: { roles: boolean; nick: boolean; days: number; exclude: string[] };
  track: boolean;
  age: number;
};
export const initial = (): Settings => ({
  notices: [],
  designs: [],
  rules: [],
  panels: [],
  verify: {
    mode: "off",
    channel: "",
    message: "",
    text: "Примите правила сервера",
    pending: "",
    roles: [],
    age: 0,
    attempts: 5,
    kick: 0,
  },
  restore: { roles: false, nick: false, days: 30, exclude: [] },
  track: false,
  age: 7,
});
export type Referral = {
  user: string;
  by: string;
  code: string;
  uses: number;
  active: boolean;
  counted: boolean;
};
export type Lease = { user: string; role: string; notify: boolean };
export type Pending = {
  user: string;
  tries: number;
  joined: number;
  requested: boolean;
};
export type Memory = { roles: string[]; nick: string; left: number };
export type Page = {
  config: Settings;
  templates: { id: string; name: string }[];
  leases: (Lease & { due: number })[];
  pending: Pending[];
  refs: Referral[];
  history: { at: number; user: string; detail: string }[];
  preview?: string;
  result?: string;
};
export type Task =
  | { op: "list" | "apply" | "verifyPanel" }
  | { op: "save"; config: Settings }
  | { op: "preview"; design: Design; user: string }
  | { op: "panel"; id: string }
  | { op: "approve" | "reset"; user: string }
  | {
      op: "temp" | "remove" | "extend";
      user: string;
      role: string;
      minutes: number;
      notify: boolean;
    };
