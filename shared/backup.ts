export const categories = {
  profiles: "Профили и настройки серверов",
  appearance: "Оформление приложения",
  moderation: "Модерация и наказания",
  audit: "Аудит и вложения",
  levels: "Уровни и опыт",
  activity: "Статистика и голосовое время",
  music: "Проигрыватель",
  lists: "Плейлисты",
  plays: "История музыки",
  studio: "Шаблоны и изображения",
  members: "Участники, роли и приглашения",
  commands: "Команды и права",
  feeds: "Архив фоновых задач",
};
export type Group = keyof typeof categories;
export const groups = Object.keys(categories) as Group[];
export type Kind = "manual" | "auto" | "safety" | "upgrade" | "import";
export const kinds: Record<Kind, string> = {
  manual: "Ручная",
  auto: "Автоматическая",
  safety: "Перед восстановлением",
  upgrade: "Перед обновлением",
  import: "Импорт",
};
export const version = "1.0.0";
export type Meta = {
  id: string;
  title: string;
  description: string;
  pin: boolean;
  at: number;
  size: number;
  kind: Kind;
  encrypted: boolean;
  profiles: string[];
  checked?: number;
  error?: string;
  file: string;
};
export type Policy = {
  folders: string[];
  start: boolean;
  exit: boolean;
  interval: number;
  minutes: number;
  keep: number;
  days: number;
  mb: number;
  last: number;
  next: number;
  status: string;
  mirror?: number;
  mirrorTarget?: string;
};
export type Mode = "replace" | "new" | "merge";
export type Options = {
  groups: Group[];
  project: number;
  mode: Mode;
  conflict: "keep" | "take" | "skip";
  name: string;
};
export type Summary = {
  version: string;
  at: number;
  groups: Group[];
  projects: { id: number; name: string }[];
  counts: Record<string, number>;
  add: number;
  replace: number;
  skip: number;
  remove: number;
  tokens: boolean;
  ticket: string;
};
export type RemoteOp =
  | "list"
  | "create"
  | "download"
  | "upload"
  | "restore"
  | "enable"
  | "disable"
  | "preview";
export type RemoteInfo = {
  files: { id: string; size: number; at: number }[];
  free: number;
  auto: boolean;
  message?: string;
  preview?: Summary;
};
export type Request =
  | { op: "list" | "addFolder" | "import" | "logs" | "checkDb" | "latest" }
  | {
      op: "create";
      project: number;
      groups: Group[];
      password: string;
      tokens: boolean;
      title: string;
    }
  | { op: "policy"; policy: Policy }
  | { op: "removeFolder"; index: number }
  | { op: "verify"; id: string; password: string }
  | { op: "edit"; id: string; title: string; description: string; pin: boolean }
  | { op: "open" | "delete" | "duplicate" | "export"; id: string }
  | {
      op: "preview" | "restore";
      id: string;
      password: string;
      options: Options;
      ticket?: string;
    }
  | {
      op: "remote";
      action: RemoteOp;
      project: number;
      id: string;
      login?: import("./vps").Login;
      password: string;
      ticket?: string;
    };
export type BackupPage = {
  items: Meta[];
  policy: Policy;
  home: string;
  size: number;
  message?: string;
  preview?: Summary;
  remote?: RemoteInfo;
  emergency?: boolean;
};
export type BackupAPI = (task: Request) => Promise<BackupPage>;
export function selection(value: Group[]) {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.some((x) => !Object.hasOwn(categories, x))
  )
    throw Error("Выберите категории данных.");
  return [...new Set(value)];
}
