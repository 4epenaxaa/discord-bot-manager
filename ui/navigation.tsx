import { useView, views } from "./next/views";
import { createPortal } from "react-dom";
import React, { createContext, useContext, useState, useEffect } from "react";
import {
  ShieldCheck,
  Trophy,
  Music,
  ScrollText,
  ChartColumn,
  UsersRound,
  Paintbrush,
  Terminal,
  Settings,
  Server,
  Activity,
  LayoutGrid,
  Palette,
  HardDrive,
  Settings2,
  Folders,
} from "lucide-react";
export const aliases: Record<string, string> = {
  "moderation/2": "спам флуд ссылки фильтры",
  "moderation/5": "бан мут тайм-аут кик предупреждение",
  "ranking/0": "опыт голос сообщения",
  "ranking/2": "роли уровни",
  "people/0": "вступление добро пожаловать",
  "people/6": "проверка капча",
  "statistics/4": "отчёты сбор",
  "music/3": "dj звук сеть",
  settings: "токен добавить сервер",
  vps: "ssh хостинг",
  studio: "embed шаблоны",
  journal12: "журнал события",
  app2: "тема цвет фон",
  app3: "перенос восстановление",
};
export const pages = [
  ["Обзор", LayoutGrid],
  ["Мои проекты", Folders],
  ["Внешний вид", Palette],
  ["Резервные копии", HardDrive],
  ["Приложение", Settings2],
] as const;
export const shortcuts = [
  [
    "people",
    "Участники",
    UsersRound,
    "Приветствия, роли и проверка новых участников",
  ],
  [
    "moderation",
    "Модерация",
    ShieldCheck,
    "Правила чата и действия модераторов",
  ],
  ["access", "Команды", Terminal, "Доступ к командам, лимиты и группы"],
  ["ranking", "Рейтинг", Trophy, "Уровни, награды и опыт за активность"],
  ["music", "Музыка", Music, "Плеер и очередь голосового канала"],
  ["studio", "Редактор", Paintbrush, "Создание и отправка сообщений"],
  ["statistics", "Статистика", ChartColumn, "Активность участников и отчёты"],
  ["journal12", "Аудит", ScrollText, "История событий и изменений на сервере"],
] as const;
export const tools = [
  [
    "settings",
    "Настройки бота",
    Settings,
    "Подключение и приглашение на сервер",
  ],
  ["vps", "Личный VPS", Server, "Установка и управление службой"],
  ["health", "Диагностика", Activity, "Проверка соединения и прав"],
] as const;
export const destinations = [...shortcuts, ...tools];
export const tabs = {
  access: ["Основные", "Доступ", "Лимиты", "Группы", "Журнал"],
  people: [
    "Приветствия",
    "Прощания",
    "Баннеры",
    "Автороли",
    "Временные роли",
    "Панели ролей",
    "Верификация",
    "Восстановление",
    "Приглашения",
    "История",
  ],
  moderation: [
    "Основные",
    "Наказания",
    "Автомодерация",
    "Антирейд",
    "Исключения",
    "Участники",
    "История",
    "Права",
  ],
  ranking: [
    "Начисление XP",
    "Множители",
    "Награды",
    "Карточка",
    "Лидеры и опыт",
  ],
  music: ["Плеер", "Плейлисты", "История", "Настройки"],
  statistics: ["Обзор", "Участники", "Каналы", "Лидеры", "Настройки"],
};
export type TabKey = keyof typeof tabs;
export const ratingTabs = [
  ...tabs.ranking.slice(0, 4),
  "Лидеры",
  "Голос",
  "Опыт",
];

export const HeadingSlot = createContext<HTMLElement | null>(null);
export function HeadingControl({
  section,
  children,
}: {
  section: string;
  children: React.ReactNode;
}) {
  const slot = useContext(HeadingSlot),
    route = useContext(TabRequest).split("/")[0];
  return slot && section === route ? (
    createPortal(children, slot)
  ) : (
    <>{children}</>
  );
}
export const TabRequest = createContext("");
export function useModuleTab(
  key: TabKey,
  subpage?: string,
  parentTab?: number,
) {
  const request = useContext(TabRequest);
  const [tab, set] = useState(0);
  useEffect(() => {
    const [section, index] = request.split("/");
    if (
      section === key &&
      index !== undefined &&
      (key === "ranking" ? ratingTabs : tabs[key])[Number(index)]
    )
      set(Number(index));
  }, [request, key]);
  useView(
    key === "access" ? "" : key,
    (parentTab === undefined || parentTab === tab ? subpage : undefined) ||
      views[key][tab],
  );
  return [tab, set] as const;
}
export function jump(target: string) {
  window.dispatchEvent(new CustomEvent("workspace-route", { detail: target }));
}
