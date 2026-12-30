import { createContext, useContext, useLayoutEffect } from "react";
export const CurrentView = createContext<{
  route: string;
  set: (label: string) => void;
} | null>(null);
export function useView(section: string, title: string) {
  const view = useContext(CurrentView);
  const active = view?.route === section,
    set = view?.set;
  useLayoutEffect(() => {
    if (active && set) {
      set(title);
      return () => set("");
    }
  }, [active, set, title]);
}
export const views = {
  people: [
    "Приветствие",
    "Прощание",
    "Редактор баннера",
    "Правила авторолей",
    "Временные роли",
    "Панель ролей",
    "Проверка новичков",
    "При повторном входе",
    "Приглашения",
    "История участников",
  ],
  ranking: [
    "Начисление опыта",
    "Множители опыта",
    "Роли за уровни",
    "Карточка /rank",
    "Лидеры по опыту",
    "Время в голосовых каналах",
    "Установить опыт",
  ],
  moderation: [
    "Защита чата",
    "Наказания",
    "Автомодерация",
    "Антирейд",
    "Общие исключения",
    "Действия с участником",
    "Журнал модерации",
    "Права модераторов",
  ],
  statistics: ["Обзор", "Участники", "Каналы", "Лидеры", "Сбор активности"],
  music: ["Плеер", "Плейлисты", "История", "Настройки"],
  access: [
    "Настройки команды",
    "Правила доступа",
    "Лимиты вызовов",
    "Группы доступа",
    "Журнал команд",
  ],
  health: [
    "Состояние системы",
    "Discord и права",
    "Проверки на ПК",
    "Личный VPS",
    "Голосовой канал",
    "Отчёт",
  ],
  studio: ["Сообщение", "Шаблоны и черновики", "Опубликованные"],
};
