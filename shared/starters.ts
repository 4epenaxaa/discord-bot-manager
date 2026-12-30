import { blank, card, button, type Letter, type Target } from "./studio";
export const starters: [string, Target, string, string][] = [
  [
    "Правила",
    "post",
    "📜 Правила · {server}",
    "1. Уважайте собеседников.\n2. Не публикуйте спам.\n3. Обращайтесь к модераторам за помощью.",
  ],
  [
    "Приветствие",
    "welcome",
    "Добро пожаловать, {nickname}!",
    "Вы на сервере **{server}**. Теперь нас {members}.",
  ],
  [
    "Прощание",
    "farewell",
    "До встречи, {nickname}",
    "На сервере осталось {members} участников.",
  ],
  [
    "Объявление",
    "post",
    "📢 Новости сервера",
    "Добавьте текст объявления здесь.",
  ],
  ["Игровые роли", "post", "🎮 Выбор игр", "Выберите роли в меню ниже."],
  ["Наказание", "moderation", "{action} · {server}", "{content}"],
  [
    "Уровень",
    "level",
    "🏆 Новый уровень!",
    "{user}, вы достигли уровня **{level}**. У вас {xp} XP.",
  ],
  ["Статистика", "stats", "Итоги · {server}", "{content}"],
  ["YouTube", "youtube", "Новое видео", "{content}"],
  ["Telegram", "telegram", "Новая публикация", "{content}"],
];
export function starter(i: number): Letter {
  const [, , title, description] = starters[i];
  return {
    ...blank(),
    cards: [
      {
        ...card(),
        title,
        description,
        timestamp: "now",
        thumbnail: [1, 6].includes(i) ? "{avatar}" : "",
        url: i >= 8 ? "{url}" : "",
        image: i >= 8 ? "{image}" : "",
      },
    ],
    controls:
      i === 4 ? [{ ...button(), kind: "menu", label: "Выберите игры" }] : [],
  };
}
export function roleIds(d: Letter) {
  return [
    ...new Set(
      d.controls
        .flatMap((b) => [
          b.gate,
          ...b.roles,
          ...(["give", "take", "toggle"].includes(b.kind) ? [b.value] : []),
        ])
        .filter(Boolean),
    ),
  ];
}
export function swapRole(d: Letter, from: string, to: string): Letter {
  const sub = (id: string) => (id === from ? to : id);
  return {
    ...d,
    controls: d.controls.map((b) => ({
      ...b,
      gate: sub(b.gate),
      roles: b.roles.map(sub),
      value: ["give", "take", "toggle"].includes(b.kind)
        ? sub(b.value)
        : b.value,
    })),
  };
}
