export type Item = { id: string; label: string };
export const category = (id: string) =>
  ({
    role: "Роли",
    invites: "Приглашения",
    mod: "Модерация",
    userinfo: "Модерация",
    stats: "Статистика",
    music: "Музыка",
    ping: "Общие",
  })[id.split(" ")[0]] ?? "Рейтинг";
export const lists = {
  groups: "Разрешённые группы",
  denyGroups: "Запрещённые группы",
  freeUsers: "Без лимитов · пользователи",
  freeRoles: "Без лимитов · роли",
  channels: "Каналы и категории · разрешить",
  blocked: "Каналы и категории · запретить",
  voices: "Голосовые каналы · разрешить",
  noVoice: "Голосовые каналы · запретить",
  users: "Разрешённые пользователи",
  denyUsers: "Запрещённые пользователи",
  roles: "Разрешённые роли",
  denyRoles: "Запрещённые роли",
  permissions: "Обязательные права Discord",
};
export const numbers = {
  userDelay: "Задержка участника, сек.",
  channelDelay: "Задержка канала, сек.",
  serverDelay: "Задержка сервера, сек.",
  burst: "Вызовов на участника за минуту",
  daily: "Вызовов на участника за 24 часа",
  level: "Минимальный уровень",
  age: "Возраст аккаунта в днях",
  joined: "Дней на сервере",
};
export const rights = [
  "ManageGuild",
  "ManageMessages",
  "ManageChannels",
  "ManageRoles",
  "ModerateMembers",
  "KickMembers",
  "BanMembers",
  "Administrator",
  "SendMessages",
  "ViewChannel",
  "AttachFiles",
  "Connect",
  "Speak",
  "EmbedLinks",
  "ReadMessageHistory",
];
export type Rule = Partial<
  Record<keyof typeof lists, string[]> &
    Record<keyof typeof numbers, number> & {
      publicReply: boolean;
      enabled: boolean;
      confirm: boolean;
      same: boolean;
    }
>;
export type Config = {
  groups?: { name: string; roles: string[]; users: string[] }[];
  rules: Record<string, Rule>;
};
export type Report = {
  rows: {
    cmd: string;
    user: string;
    channel: string;
    at: number;
    result: string;
    reason: string;
    ms: number;
  }[];
  totals: { result: string; n: number }[];
  days: { day: string; n: number }[];
  top: { name: string; n: number }[][];
};
export type AccessTask =
  | { op: "report"; days: number }
  | { op: "probe"; config: Config; id: string; user: string; channel: string }
  | { op: "list" }
  | { op: "save"; config: Config };
export type AccessPage = {
  report?: Report;
  probe?: {
    user: string;
    channel: string;
    snapshot: string;
    id: string;
    checks: { name: string; ok: boolean }[];
  };
  directory: Item[];
  items: Item[];
  config: Config;
};
export const defaults = (): Config => ({ rules: {} });
export function effective(c: Config, id: string): Rule {
  return Object.assign(
    {},
    ...["*", "@" + category(id), id].map((k) =>
      Object.fromEntries(
        Object.entries(c.rules[k] ?? {}).filter(([, v]) => v !== undefined),
      ),
    ),
  );
}
export function validate(c: Config, items: Item[]) {
  const keys = new Set([
    // Older configurations can still restrict player buttons.
    ...[
      "file",
      "playlist",
      "restore",
      "previous",
      "loop",
      "pause",
      "resume",
      "skip",
      "shuffle",
      "repeat",
      "stop",
      "volume",
      "seek",
      "search",
      "edit",
    ].map((a) => "music " + a),
    "*",
    ...items.flatMap((i) => [i.id, "@" + category(i.id)]),
  ]);
  if (!c || !c.rules || Array.isArray(c.rules) || typeof c.rules !== "object")
    throw Error("Некорректная конфигурация");
  if (
    Object.keys(c).some((k) => k !== "groups" && k !== "rules") ||
    JSON.stringify(c).length > 1000000
  )
    throw Error("Проверьте поля и размер конфигурации");
  const names = new Set<string>();
  if (
    c.groups !== undefined &&
    (!Array.isArray(c.groups) || c.groups.length > 100)
  )
    throw Error("Проверьте группы");
  for (const group of c.groups ?? []) {
    if (
      typeof group?.name !== "string" ||
      !/^[-а-яёa-z0-9_]{1,32}$/iu.test(group.name) ||
      names.has(group.name) ||
      ![group.roles, group.users].every(
        (a) =>
          Array.isArray(a) &&
          a.length <= 200 &&
          a.every((x) => typeof x === "string" && /^\d{16,22}$/.test(x)),
      )
    )
      throw Error(
        "Группам нужны уникальные имена без пробелов и доступные роли и участники",
      );
    names.add(group.name);
  }
  for (const [id, r] of Object.entries(c.rules)) {
    if (
      !keys.has(id) ||
      !r ||
      typeof r !== "object" ||
      Array.isArray(r) ||
      (r.enabled !== undefined && typeof r.enabled !== "boolean")
    )
      throw Error("Проверьте правило " + id);
    for (const [key, v] of Object.entries(r)) {
      if (
        v === undefined ||
        key === "enabled" ||
        ((key === "confirm" || key === "publicReply" || key === "same") &&
          typeof v === "boolean")
      )
        continue;
      if (
        Object.hasOwn(numbers, key) &&
        Number.isSafeInteger(v) &&
        Number(v) >= 0 &&
        Number(v) <= 1000000
      )
        continue;
      if (
        Object.hasOwn(lists, key) &&
        Array.isArray(v) &&
        v.length <= 200 &&
        v.every(
          (x) =>
            typeof x === "string" &&
            (key.toLowerCase().includes("group")
              ? names.has(x)
              : key === "permissions"
                ? rights.includes(x)
                : /^\d{16,22}$/.test(x)),
        )
      )
        continue;
      throw Error("Неверное значение · " + id + " · " + key);
    }
    for (const [allow, deny] of [
      [r.groups, r.denyGroups],
      [r.channels, r.blocked],
      [r.voices, r.noVoice],
      [r.users, r.denyUsers],
      [r.roles, r.denyRoles],
    ])
      if (allow?.some((x) => deny?.includes(x)))
        throw Error("Противоречащие списки · " + id);
  }
  for (const item of items) {
    const x = effective(c, item.id);
    for (const [a, b] of [
      [x.roles, x.denyRoles],
      [x.users, x.denyUsers],
      [x.groups, x.denyGroups],
      [x.channels, x.blocked],
      [x.voices, x.noVoice],
    ])
      if (a?.some((id) => b?.includes(id)))
        throw Error("Конфликт унаследованных правил · /" + item.id);
  }
  return c;
}

// Stored rules and usage history keep their original group keys.
export function commandLabel(id: string) {
  return "/" + id.replace(/^mod |^music (?=play$|queue$)/, "");
}
