import type { Draft } from "./publications";
export const targets = {
  post: "Сообщение",
  denyDisabled: "Команда отключена",
  denyRole: "Нет доступа",
  denyChannel: "Неподходящий канал",
  denyLevel: "Уровень или стаж",
  denyLimit: "Лимит команды",
  denyBot: "Не хватает прав бота",
  denyError: "Ошибка команды",
  welcome: "Приветствие",
  farewell: "Прощание",
  level: "Новый уровень",
  moderation: "Наказание",
  auto: "Автомодерация",
  audit: "Аудит",
  stats: "Статистика",
  youtube: "YouTube",
  telegram: "Telegram",
  publication: "Публикации",
  roles: "Панель ролей",
};
export type Target = keyof typeof targets;
export type Field = { name: string; value: string; inline: boolean };
export type Card = {
  title: string;
  url: string;
  description: string;
  color: string;
  author: string;
  authorUrl: string;
  icon: string;
  thumbnail: string;
  image: string;
  fields: Field[];
  footer: string;
  footerIcon: string;
  timestamp: string;
};
export const card = (): Card => ({
  title: "",
  url: "",
  description: "",
  color: "#9785ff",
  author: "",
  authorUrl: "",
  icon: "",
  thumbnail: "",
  image: "",
  fields: [],
  footer: "",
  footerIcon: "",
  timestamp: "",
});
export const actions = {
  link: "Ссылка",
  give: "Выдать роль",
  take: "Снять роль",
  toggle: "Переключить роль",
  private: "Личный ответ",
  info: "Информация",
  menu: "Выбор ролей",
};
export type Control = {
  kind: keyof typeof actions;
  label: string;
  emoji: string;
  style: number;
  value: string;
  gate: string;
  roles: string[];
  min: number;
  max: number;
};
export const button = (): Control => ({
  kind: "link",
  label: "Подробнее",
  emoji: "",
  style: 1,
  value: "",
  gate: "",
  roles: [],
  min: 1,
  max: 1,
});
export type Letter = {
  content: string;
  cards: Card[];
  controls: Control[];
  attachments: string[];
};
export const blank = (): Letter => ({
  content: "",
  cards: [],
  controls: [],
  attachments: [],
});
export type Kind =
  | "draft"
  | "template"
  | "sent"
  | "asset"
  | "binding"
  | "scheduled";
export type Entry = {
  kind: Kind;
  id: string;
  name: string;
  folder: string;
  favorite: boolean;
  channel: string;
  updated: number;
};
export type StudioPage = { entries: Entry[]; emojis: string[]; doc?: Letter };
export type StudioTask =
  | { op: "list" }
  | { op: "load" | "remove" | "favorite" | "jump"; kind: Kind; id: string }
  | {
      op:
        | "draft"
        | "template"
        | "asset"
        | "bind"
        | "send"
        | "test"
        | "edit"
        | "schedule"
        | "export";
      doc: Letter;
      channel: string;
      name: string;
      folder: string;
      id?: string;
      target: Target;
      member?: string;
      plan?: Pick<Draft, "due" | "period" | "zone">;
    };
export function checkShape(d: Letter) {
  const str = (s: unknown) => typeof s === "string";
  const strings = (list: string[]) => Array.isArray(list) && list.every(str);
  if (
    !d ||
    !str(d.content) ||
    !Array.isArray(d.cards) ||
    d.cards.length > 10 ||
    !Array.isArray(d.controls) ||
    d.controls.length > 25 ||
    !strings(d.attachments) ||
    d.attachments.length > 10 ||
    JSON.stringify(d).length > 12000000
  )
    throw Error(
      "Проверьте структуру сообщения, количество карточек и размер файлов.",
    );
  for (const c of d.cards) {
    if (
      !c ||
      !Object.keys(card()).every(
        (k) => k === "fields" || str(c[k as keyof Card]),
      ) ||
      !Array.isArray(c.fields) ||
      c.fields.length > 25 ||
      !c.fields.every(
        (f) =>
          f && str(f.name) && str(f.value) && typeof f.inline === "boolean",
      )
    )
      throw Error("Проверьте поля Embed.");
  }
  for (const b of d.controls)
    if (
      !b ||
      !Object.hasOwn(actions, b.kind) ||
      !strings([b.value, b.label, b.emoji, b.gate, b.kind]) ||
      !strings(b.roles) ||
      ![b.min, b.max, b.style].every(Number.isInteger)
    )
      throw Error("Проверьте структуру кнопок.");
  return d;
}
