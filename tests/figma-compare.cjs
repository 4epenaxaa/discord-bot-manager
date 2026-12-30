// Compare observed text rectangles against the DBM Sync export. Never infer visual parity from a title.
const fs = require("node:fs");
const [reference, samples, output] = process.argv.slice(2);
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const { frames, rev } = read(reference),
  actual = read(samples);
const ids = new Set(frames.map((f) => f.id));
if (ids.size !== 479 || frames.length !== 479 || rev !== "350a747f72311c98")
  throw Error("Проверьте соответствие карты и ревизии Figma");
const byIndex = {};
function group(first, section, labels) {
  labels.split("|").forEach((tab, i) => {
    if (tab !== "-") byIndex[first + i] = [section, tab];
  });
}
group(0, "Обзор", "");
group(
  1,
  "Участники",
  "Приветствия|Прощания|Роли|Временные|Панели|Проверка|Заявки на вход|Баннеры|Слои баннера|Возврат|Приглашения|История",
);
group(
  13,
  "Модерация",
  "Основные|Наказания|Этапы наказаний|Фильтры|Антирейд|Исключения|Участники|Журнал|Права",
);
group(22, "Команды", "Каталог|Настройки|Доступ|Лимиты|Группы|Журнал");
group(
  28,
  "Рейтинг",
  "Начисление XP|Множители|Награды|Карточка|Лидеры|Голос|Опыт",
);
group(423, "Музыка", "Плеер|Очередь|Плейлисты|Вечерний эфир|История|Настройки");
group(
  429,
  "Редактор",
  "Сообщение|Предпросмотр|Карточка Embed 1|Изображения|Кнопки и меню|Редактор JSON|Библиотека|Опубликовано",
);
group(
  437,
  "Статистика",
  "Обзор|Все показатели|Активность по часам|Лидеры|Участники|Участники · карточка|Каналы|Каналы · карточка|Настройки|Автоматические отчёты",
);
group(
  447,
  "Аудит",
  "Обзор|Все события|Фильтры событий|Результаты поиска|Изменение сообщения № 10|Настройки|Хранение на устройстве|Каналы доставки|Оповещения безопасности|Исключения",
);
group(457, "Диагностика", "Система|Discord|Этот ПК|Личный VPS|Голос|Отчёт");
for (const [i, s] of [
  [463, "Приложение"],
  [464, "Внешний вид"],
  [466, "Мои проекты"],
  [475, "Личный VPS"],
])
  group(i, s, s);
group(
  469,
  "Резервные копии",
  "Копии|Создание копии|Автокопирование|Восстановление|Перенос на другой ПК|Архивы на VPS",
);
group(467, "Настройки бота", "Профиль бота|Серверы Discord");
group(465, "Внешний вид", "Фон, масштаб и плотность");
group(
  476,
  "Личный VPS",
  "Дополнительные настройки|Управление службой|Доступ к VPS",
);
function area(i) {
  if (i === 78) return "Участники";
  if (i === 77) return "Модерация";
  if (i === 81) return "Команды";
  if (i === 323) return "Мои проекты";
  if (i === 79 || i === 80) return "Участники";
  if (i === 51 || i === 52) return "Участники";
  if (i === 62 || i === 82) return "Команды";
  if (i === 83) return "Участники";
  if (i === 84) return "Модерация";
  return [
    [50, "Участники"],
    [62, "Модерация"],
    [71, "Команды"],
    [77, "Рейтинг"],
    [84, ""],
    [107, "Музыка"],
    [160, "Редактор"],
    [204, "Статистика"],
    [287, "Аудит"],
    [322, "Диагностика"],
    [330, "Приложение"],
    [340, "Внешний вид"],
    [343, "Мои проекты"],
    [360, "Настройки бота"],
    [394, "Резервные копии"],
    [415, "Личный VPS"],
    [422, "Команды"],
  ].find(([n]) => i <= n)?.[1];
}
const norm = (v) => v.replace(/\s+/gu, " ").trim().toLowerCase();
const heading = (v) => norm(v).replace(/ ·(?: \d+)?$/u, "");
// A string in a section's source is evidence for copy review only.
// It cannot prove the control is visible or belongs to the correct dialog.
const ts = require("typescript");
const components = {
  Участники: "People BannerEditor Community next/NoticeText",
  Модерация: "Moderation Rules",
  Команды: "Access",
  Рейтинг: "Ranking",
  Музыка: "Player MusicPanel",
  Редактор: "Studio StudioButtons StudioFormat StudioImages",
  Статистика: "Statistics",
  Аудит: "Journal",
  Диагностика: "Diagnostics",
  Приложение: "Settings main",
  "Внешний вид": "Appearance ThemeTools main",
  "Мои проекты": "main Setup",
  "Настройки бота": "BotPanel ProfileEditor Setup",
  "Резервные копии": "Backups",
  "Личный VPS": "VpsPanel RemotePanel",
  Обзор: "next/Home Overview",
};
const sources = new Map();
function literals(file) {
  if (sources.has(file)) return sources.get(file);
  const result = new Map(),
    ast = ts.createSourceFile(
      file,
      fs.readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
  function walk(node) {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) {
      const label = norm(node.text);
      if (/[а-яё]/i.test(label) && !result.has(label))
        result.set(
          label,
          file +
            ":" +
            (ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1),
        );
    }
    ts.forEachChild(node, walk);
  }
  walk(ast);
  sources.set(file, result);
  return result;
}
function compareCopy(section, text) {
  const files = [
    ...(components[section] || "")
      .split(" ")
      .filter(Boolean)
      .map((n) => "ui/" + n + ".tsx"),
    "ui/Picker.tsx",
    "ui/next/Detail.tsx",
    "ui/ask.ts",
  ];
  const found = [],
    absent = [];
  for (const label of new Set(
    text.map((t) => t[6]).filter((t) => /[а-яё]/i.test(t)),
  )) {
    const location = files
      .map((f) => literals(f).get(norm(label)))
      .find(Boolean);
    if (location) found.push(label + " (" + location + ")");
    else absent.push(label);
  }
  return [found.join(" • "), absent.join(" • ")];
}
const usedSamples = new Set();
const rows = frames.map((f, i) => {
  const text = f.items.filter((t) => t[0] === "text" && t[6].trim());
  const hits = f.items.filter((t) => t[0] === "hit");
  const broken = hits.filter(
    (t) =>
      t[7] &&
      !["CLOSE", "BACK"].includes(t[7]) &&
      t[8] !== "CHANGE_TO" &&
      !ids.has(t[7]),
  );
  const [section, tab] = byIndex[i] || [area(i)];
  const title = heading(i === 415 ? "Откатить версию службы?" : text[0][6]);
  const match = actual.find(
    (x) =>
      !usedSamples.has(x) &&
      x.section === section &&
      (f.screen
        ? !x.dialog && tab === x.tab
        : x.dialog &&
          (i !== 274 || x.tab === "Все события") &&
          (i !== 280 || x.tab !== "Все события") &&
          heading(x.items[0]?.[0] || "") === title &&
          (!f.key.startsWith("audit-clear") ||
            x.items.some(
              (t) => norm(t[0]) === norm(text[2][6].split("·")[0]),
            ))),
  );
  const missing = [],
    shifted = [];
  if (match) {
    usedSamples.add(match);
    const used = new Set();
    for (const [, id, x, y, w, h, t] of text) {
      const candidates = match.items
        .filter((item) => !used.has(item) && norm(item[0]) === norm(t))
        .map((item) => ({
          item,
          dx: item[1] - match.box[0] - x,
          dy: item[2] - match.box[1] - y,
        }));
      const best = candidates.sort(
        (a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy),
      )[0];
      if (!best) {
        missing.push(t);
        continue;
      }
      used.add(best.item);
      if (Math.max(Math.abs(best.dx), Math.abs(best.dy)) > 8)
        shifted.push(t + " (" + best.dx + ", " + best.dy + ")");
    }
  }
  return [
    f.id,
    f.name,
    f.screen ? "Экран" : "Диалог",
    f.box.slice(2).join("×"),
    match ? match.box.slice(2).join("×") : "",
    match ? match.section + " / " + match.tab : "",
    match
      ? match.tab === "Компонент подтверждения"
        ? "Изолированная проверка компонента"
        : "Сопоставление текста и геометрии"
      : "Не воспроизведено",
    text.length,
    match ? text.length - missing.length : "",
    shifted.join(" • "),
    missing.join(" • "),
    hits.length,
    broken.length,
    [...text, ...hits]
      .filter(
        ([, , x, y, w, h]) =>
          x < 0 || y < 0 || x + w > f.box[2] + 1 || y + h > f.box[3] + 1,
      )
      .map((t) => t[6])
      .join(" • "),
    hits.map((t) => t[6]).join(" • "),
    match ? "" : text.map((t) => t[6]).join(" • "),
    ...compareCopy(section, text),
  ];
});
const csv = (lines) =>
  lines
    .map((r) =>
      r
        .map(
          (v) =>
            '"' + String(v).replace(/\s+/g, " ").replaceAll('"', '""') + '"',
        )
        .join(";"),
    )
    .join("\r\n");
fs.writeFileSync(
  output,
  "\uFEFF" +
    csv([
      [
        "ID Figma",
        "Состояние",
        "Тип",
        "Размер Figma",
        "Размер приложения",
        "Контекст",
        "Проверка",
        "Тексты Figma",
        "Совпало по тексту",
        "Сдвиг свыше 8 px (ΔX, ΔY)",
        "Без точной пары в DOM, включая примеры данных",
        "Связи макета",
        "Цели вне экспорта",
        "За границами кадра Figma",
        "Области переходов Figma",
        "Тексты невоспроизведённого макета",
        "Статическая сверка подписей · точная строка в исходниках",
        "Нет точной строки в исходниках · включая динамические значения",
      ],
      ...rows,
    ]),
);
for (const t of ["Экран", "Диалог"]) {
  const r = rows.filter((v) => v[2] === t);
  console.log(
    t,
    r.length,
    "сопоставлено",
    r.filter((v) => v[4]).length,
    "размер",
    r.filter((v) => v[3] === v[4]).length,
  );
}
console.log(
  "Цели вне экспорта",
  rows.reduce((v, r) => v + r[12], 0),
);

const invalid = rows.filter((row) => row[3] !== row[4] || row[12] !== 0);
console.log(
  "Состояния со сдвигами текста более 8 px",
  rows.filter((row) => row[9]).length,
);
if (invalid.length) {
  console.error(
    "Не найдено состояние, неверный размер или разорвана связь",
    invalid.map((row) => row[1]),
  );
  process.exitCode = 1;
}
