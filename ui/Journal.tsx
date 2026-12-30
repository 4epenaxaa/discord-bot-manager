import { inform } from "./ask";
import { confirmAction } from "./ask";
import { useView } from "./next/views";
import { PageSelection, Detail, ValueRow } from "./next/Detail";
import { JumpList } from "./next/Section";
import { SetupHint } from "./SectionPanel";
import { Single, Picker, Entity, EventDescription } from "./Picker";
import { ask } from "./ask";
import React, { useState } from "react";
import {
  risks,
  type Risk,
  type Threshold,
  periods,
  categories,
  groups,
  initialJournal,
  validateJournal,
  destinations,
  type JournalConfig,
  type Filter,
  type Page,
  type JournalTask,
  type Category,
} from "../shared/journal";
import type { Status } from "../shared/bot";
import { Choices } from "./Rules";

const sections = [
  "Хранение на устройстве",
  "Каналы доставки",
  "Оповещения безопасности",
  "Исключения",
] as const;
type Section = (typeof sections)[number];
type Guild = Status["guilds"][number];
const size = (n: number) =>
  (n / 1048576).toLocaleString("ru", { maximumFractionDigits: 2 }) + " МиБ";
const date = (v: string, end = false) =>
  v ? new Date(v + (end ? "T23:59:59.999" : "T00:00:00")).getTime() : undefined;
export function Journal({
  guild: g,
  request,
}: {
  guild: Guild;
  request: (task: JournalTask) => Promise<Status>;
}) {
  const [tab, select] = useState<Category | "overview" | "all" | "settings">(
    "overview",
  );
  const [section, showSection] = useState<Section>();
  const [eventPage, showEvent] = useState("");
  const [results, setResults] = useState(false);
  const [filterOpen, openFilters] = useState(false);
  useView(
    "journal12",
    eventPage
      ? "Изменение сообщения"
      : filterOpen
        ? "Фильтры событий"
        : results
          ? "Результаты поиска"
          : (section ??
            (tab === "overview"
              ? "Обзор"
              : tab === "settings"
                ? "Настройки"
                : tab === "all"
                  ? "Все события"
                  : categories[tab])),
  );
  const [page, setPage] = useState<Page>(),
    [busy, lock] = useState(false),
    [message, notify] = useState("");
  const [draft, setDraft] = useState<JournalConfig>(),
    [filter, setFilter] = useState<Filter>({}),
    [stack, setStack] = useState<number[]>([]);
  const [start, setStart] = useState(""),
    [end, setEnd] = useState("");
  const config = draft ?? g.journal ?? initialJournal;
  function change(fields: Partial<JournalConfig>) {
    setDraft({ ...config, ...fields });
    notify("");
  }
  async function run(task: JournalTask) {
    if (busy) return;
    lock(true);
    notify("");
    try {
      const response = await request(task);
      if (response.page) setPage(response.page);
      if (response.result) notify(response.result);
      if (task.op === "save") {
        setDraft(undefined);
        void inform("auditSaved");
      }
      if (task.op === "restore" && response.result === "Текст восстановлен.")
        void inform("restored");
      if (task.op === "file" && response.result === "Файл сохранён")
        void inform("downloaded");
      return true;
    } catch (e) {
      if (task.op === "restore") void inform("noRestore");
      if (task.op === "list") void inform("journalError");
      notify(e instanceof Error ? e.message : "Ошибка аудита");
      return false;
    } finally {
      lock(false);
    }
  }
  const category =
    tab === "overview" || tab === "settings" || tab === "all" ? undefined : tab;
  function search(
    next: Filter = filter,
    cursors: number[] = [],
    group: Category | undefined = category,
  ) {
    if (start && end && start > end) {
      void inform("dates");
      notify("Проверьте диапазон дат.");
      return;
    }
    openFilters(false);
    setResults(Boolean(start || end || Object.values(next).some(Boolean)));
    setStack(cursors);
    void run({
      op: "list",
      filter: {
        ...next,
        from: date(start),
        to: date(end, true),
        category: group,
        before: cursors.at(-1),
      },
    });
  }
  function navigate(t: typeof tab, next?: Section) {
    openFilters(false);
    showEvent("");
    setResults(false);
    showSection(next);
    select(t);
    setStack([]);
    setPage(undefined);
    setFilter({});
    setStart("");
    setEnd("");
    notify("");
    void run({
      op: "list",
      filter: {
        category: groups.includes(t as Category) ? (t as Category) : undefined,
      },
    });
  }
  const counts = page?.counts ?? {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  function route(
    value: string,
    set: (v: string) => void,
    empty = "Только локально",
  ) {
    return (
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">{empty}</option>
        {value && !g.modules.channels.some((c) => c.id === value) && (
          <option value={value}>Недоступный канал</option>
        )}
        {g.modules.channels.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    );
  }
  React.useEffect(() => {
    void search();
  }, []);
  return (
    <section className="mod mod11 journal12 modulePage chapter">
      <nav className="modtabs">
        {(["overview", "all", "settings"] as const).map((t) => (
          <button
            type="button"
            disabled={busy}
            key={t}
            aria-pressed={tab === t || (t === "all" && !!category)}
            onClick={() => navigate(t)}
          >
            {t === "overview"
              ? "Обзор"
              : t === "all"
                ? "Все события"
                : t === "settings"
                  ? "Настройки"
                  : categories[t]}
          </button>
        ))}
      </nav>
      <JumpList
        links={
          tab === "settings"
            ? sections.map((label): [string, () => void] => [
                label,
                () => showSection(label),
              ])
            : [
                ["Все события", () => navigate("all")],
                ["Безопасность", () => navigate("security")],
                ["Модерация", () => navigate("moderation")],
                ["Настроить хранение", () => navigate("settings", sections[0])],
              ]
        }
        title="Хранение"
        tip="Выберите категории и срок хранения событий в настройках аудита."
      />
      <div className="chapterBody">
        <h2 className="chapterTitle">
          {section ??
            (tab === "overview"
              ? "Журнал сервера"
              : tab === "all"
                ? "Все события"
                : tab === "settings"
                  ? "Настройки"
                  : categories[tab])}
        </h2>
        {g.journal?.enabled &&
          (g.journal.text || g.journal.files) &&
          !g.modules.contentReady && (
            <p role="alert">
              <button onClick={() => inform("contentOff")}>
                Текст сообщений недоступен
              </button>{" "}
              Бот не получает содержимое сообщений. В Discord Developer Portal
              откройте Bot, включите Message Content Intent, сохраните изменения
              и перезапустите бота.
            </p>
          )}
        {!g.journal?.enabled && tab !== "settings" && (
          <SetupHint disabled={busy} open={() => navigate("settings")}>
            Аудит выключен. Новые события пока не записываются.
            <button onClick={() => inform("auditOff")}>Подробнее</button>
          </SetupHint>
        )}
        {tab === "overview" && (
          <>
            <h3>
              {total} событий · {size(page?.bytes ?? 0)}
            </h3>
            <div className="auditCategories">
              {groups.map((k) => (
                <Detail
                  className="categoryActions24"
                  key={k}
                  caption={categories[k]}
                  primaryAction={
                    <button
                      className="primary"
                      type="button"
                      disabled={busy}
                      onClick={() => navigate(k)}
                    >
                      <span className="buttonLabel24">Все события</span>
                    </button>
                  }
                >
                  <summary>
                    <span>{categories[k]}</span>
                    <strong>{(counts[k] ?? 0).toLocaleString("ru")}</strong>
                    <i aria-hidden="true">
                      <b
                        style={{
                          width:
                            (100 * (counts[k] ?? 0)) / Math.max(1, total) + "%",
                        }}
                      />
                    </i>
                  </summary>
                  <p>{counts[k] ?? 0} событий · Последние записи</p>
                  {page?.rows
                    .filter((row) => row.category === k)
                    .slice(0, 1)
                    .map((row) => (
                      <p key={row.seq}>
                        {row.kind} ·{" "}
                        {row.authorName ||
                          new Date(row.created).toLocaleString("ru")}
                      </p>
                    ))}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      navigate(k);
                      openFilters(true);
                    }}
                  >
                    Фильтры
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => navigate("settings", sections[1])}
                  >
                    Хранение и доставка
                  </button>
                  <Detail
                    className="clearCategory24"
                    caption="Очистить категорию?"
                    primaryAction={
                      <button
                        type="button"
                        className="primary"
                        disabled={busy || !counts[k]}
                        onClick={async (e) => {
                          const dialog = e.currentTarget.closest("dialog");
                          if (await run({ op: "clear", category: k })) {
                            dialog?.close();
                            dialog?.parentElement?.closest("dialog")?.close();
                            search();
                          }
                        }}
                      >
                        <span className="buttonLabel24">Удалить</span>
                      </button>
                    }
                  >
                    <summary>Очистить категорию</summary>
                    <p>
                      {categories[k]} · {counts[k] ?? 0} событий
                    </p>
                    <p>Удалятся все записи категории и вложения.</p>
                    <p>Фильтры не ограничивают удаление.</p>
                    <p>История наказаний останется.</p>
                  </Detail>
                </Detail>
              ))}
            </div>
            <Detail>
              <summary>Состояние доставки</summary>
              <p>
                База приложения · {size(page?.database ?? 0)}. В очереди ·{" "}
                {page?.pending ?? 0}. Ошибки доставки · {page?.failed ?? 0}.
              </p>
            </Detail>
            <Detail>
              <summary>Обновление аудита</summary>
              <p>Будут запрошены последние события сервера.</p>
              <button disabled={busy} onClick={() => search()}>
                Обновить
              </button>
            </Detail>
          </>
        )}
        {tab === "settings" && (
          <>
            {!section ? (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={config.enabled}
                    onChange={(e) => change({ enabled: e.target.checked })}
                  />
                  Включить аудит сервера
                </label>
                <Detail>
                  <summary>Доступы Discord</summary>
                  <p>
                    Для административных событий боту нужно право просмотра
                    журнала Discord. Для входов и профилей включите Server
                    Members Intent, для текста и вложений — Message Content
                    Intent. После изменения доступа перезапустите бота.
                  </p>
                </Detail>
                {!g.canAudit && <p>Нет права просмотра журнала Discord.</p>}
                {!g.modules.membersReady && (
                  <p>Нет доступа к событиям участников.</p>
                )}
                {!g.modules.contentReady && (config.text || config.files) && (
                  <p>Нет доступа к содержимому сообщений.</p>
                )}

                {sections.map((label, index) => (
                  <button
                    type="button"
                    className="settingRow drill"
                    data-inspect={label}
                    key={label}
                    onClick={() => showSection(label)}
                  >
                    {label}
                    <span>
                      {
                        [
                          config.days ? config.days + " дней" : "Бессрочно",
                          Object.values(config.routes).filter(Boolean).length +
                            " каналов",
                          Object.keys(config.alarms).length + " включено",
                          config.excludeChannels.length +
                            config.excludeRoles.length +
                            (config.excludeUsers?.length ?? 0) +
                            " выбрано",
                        ][index]
                      }
                    </span>
                  </button>
                ))}
              </>
            ) : (
              <button
                className="back24"
                data-return
                onClick={() => showSection(undefined)}
              >
                ← Настройки
              </button>
            )}
            {section === sections[0] && (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={config.text}
                    onChange={(e) => change({ text: e.target.checked })}
                  />
                  Сохранять текст сообщений, включая правки и удаления
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={config.files}
                    onChange={(e) => change({ files: e.target.checked })}
                  />
                  Сохранять вложения до 8 МиБ каждое
                </label>
                <p>
                  Архив содержит личные данные. Текст может попасть в выбранный
                  канал логов. Уведомите участников. Отключение сбора не удаляет
                  накопленное.
                </p>
                <div className="modgrid">
                  <ValueRow
                    title="Общий срок хранения"
                    value={config.days ? config.days + " дн." : "Бессрочно"}
                  >
                    <label>
                      Общий срок
                      <select
                        value={config.days}
                        onChange={(e) =>
                          change({ days: Number(e.target.value) })
                        }
                      >
                        {periods.map((d) => (
                          <option key={d} value={d}>
                            {d ? d + " дн." : "Бессрочно"}
                          </option>
                        ))}
                      </select>
                    </label>
                  </ValueRow>
                  <ValueRow
                    title="Лимит хранения"
                    value={config.maxMB + " МиБ"}
                  >
                    <label>
                      Лимит аудита сервера, МиБ
                      <input
                        type="number"
                        min={1}
                        max={4096}
                        value={config.maxMB}
                        onChange={(e) =>
                          change({ maxMB: Number(e.target.value) })
                        }
                      />
                    </label>
                  </ValueRow>
                </div>
                <p>
                  <button
                    type="button"
                    onClick={() => showSection(sections[1])}
                  >
                    Сроки и доставка по категориям
                  </button>
                  <br />
                  При достижении лимита старые события удаляются первыми.
                  Освобождённые страницы SQLite повторно используются.
                </p>
              </>
            )}
            {section === sections[1] && (
              <>
                <p>
                  Выбирайте закрытые каналы с доступом только для модераторов.
                  События в каналах доставки исключаются из сбора.
                </p>
                {groups.map((k) => (
                  <ValueRow
                    key={k}
                    title={categories[k] + " · Настройки"}
                    value={
                      g.modules.channels.find((c) => c.id === config.routes[k])
                        ?.name ?? "Только локально"
                    }
                  >
                    <Detail>
                      <summary>Срок категории</summary>
                      <p>
                        Хранение событий категории ·{" "}
                        {config.perGroup[k] === undefined
                          ? "Общий срок"
                          : config.perGroup[k] === 0
                            ? "Бессрочно"
                            : config.perGroup[k] + " дн."}
                      </p>
                      <Detail>
                        <summary>Другие сроки</summary>
                        <label>
                          Срок хранения
                          <select
                            value={config.perGroup[k] ?? ""}
                            onChange={(e) => {
                              const perGroup = { ...config.perGroup };
                              if (e.target.value === "") delete perGroup[k];
                              else perGroup[k] = Number(e.target.value);
                              change({ perGroup });
                            }}
                          >
                            <option value="">Общий срок</option>
                            {periods.map((d) => (
                              <option key={d} value={d}>
                                {d ? d + " дн." : "Бессрочно"}
                              </option>
                            ))}
                          </select>
                        </label>
                      </Detail>
                    </Detail>
                    <Detail>
                      <summary>Канал доставки</summary>
                      <label>
                        Доставка
                        {route(config.routes[k] ?? "", (id) =>
                          change({ routes: { ...config.routes, [k]: id } }),
                        )}
                      </label>
                    </Detail>
                  </ValueRow>
                ))}
              </>
            )}
            {section === sections[2] && (
              <>
                <p>
                  Порог считается для каждого исполнителя отдельно. Действия с
                  неизвестным исполнителем образуют общую группу. Если канал не
                  выбран, используется канал категории «Безопасность».
                </p>
                {(Object.keys(risks) as Risk[]).map((k) => {
                  const limit = config.alarms[k];
                  function update(value?: Threshold) {
                    const alarms = { ...config.alarms };
                    if (value) alarms[k] = value;
                    else delete alarms[k];
                    change({ alarms });
                  }
                  return (
                    <ValueRow
                      key={k}
                      title={risks[k]}
                      value={
                        limit
                          ? limit.count + " за " + limit.seconds + " с"
                          : "Выключено"
                      }
                    >
                      <p className="alarmIntro24">
                        Порог для одного исполнителя.
                      </p>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={!!limit}
                          onChange={(e) =>
                            update(
                              e.target.checked
                                ? {
                                    count: ["admin", "bot", "webhook"].includes(
                                      k,
                                    )
                                      ? 1
                                      : 5,
                                    seconds: 10,
                                    channel: "",
                                  }
                                : undefined,
                            )
                          }
                        />
                        Включить оповещение
                      </label>
                      {limit && (
                        <div className="alarmFields">
                          <label>
                            Событий
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={limit.count}
                              onChange={(e) =>
                                update({
                                  ...limit,
                                  count: Number(e.target.value),
                                })
                              }
                            />
                          </label>
                          <label>
                            Интервал, секунд
                            <input
                              type="number"
                              min={1}
                              max={3600}
                              value={limit.seconds}
                              onChange={(e) =>
                                update({
                                  ...limit,
                                  seconds: Number(e.target.value),
                                })
                              }
                            />
                          </label>
                          <Detail>
                            <summary>Канал оповещений</summary>
                            <label>
                              Канал оповещений
                              {route(
                                limit.channel,
                                (id) => update({ ...limit, channel: id }),
                                "По категории",
                              )}
                            </label>
                          </Detail>
                        </div>
                      )}
                      <Detail>
                        <summary>Как считается порог</summary>
                        <p>
                          Для каждого исполнителя бот считает события отдельно.
                          Например, порог 3 за 60 секунд сработает после трёх
                          действий одного исполнителя в течение минуты.
                        </p>
                      </Detail>
                    </ValueRow>
                  );
                })}
              </>
            )}
            {section === sections[3] && (
              <>
                <ValueRow
                  title="Исключённые каналы"
                  value={String(config.excludeChannels?.length ?? 0)}
                >
                  <Choices
                    label="Каналы"
                    items={[...g.modules.channels, ...g.modules.voiceChannels]}
                    ids={config.excludeChannels}
                    change={(excludeChannels) => change({ excludeChannels })}
                  />
                </ValueRow>
                <ValueRow
                  title="Исключённые роли"
                  value={String(config.excludeRoles?.length ?? 0)}
                >
                  <Choices
                    label="Роли"
                    items={g.modules.roles}
                    ids={config.excludeRoles}
                    change={(excludeRoles) => change({ excludeRoles })}
                  />
                </ValueRow>
                <ValueRow
                  title="Исключённые участники"
                  value={String(config.excludeUsers?.length ?? 0)}
                >
                  <Picker
                    kind="Участники"
                    label="Исключённые участники"
                    values={config.excludeUsers ?? []}
                    change={(excludeUsers) => change({ excludeUsers })}
                  />
                </ValueRow>
              </>
            )}
            <div className={draft ? "actions saveDock" : "actions"}>
              <button
                data-save=""
                className="primary"
                disabled={busy || !draft}
                onClick={async () => {
                  try {
                    validateJournal(config);
                    const old = g.journal ?? initialJournal;
                    if (
                      (config.maxMB < old.maxMB ||
                        groups.some((k) => {
                          const n = config.perGroup[k] ?? config.days,
                            o = old.perGroup[k] ?? old.days;
                          return n && (!o || n < o);
                        })) &&
                      !(await confirmAction("shorten"))
                    )
                      return;
                    if (
                      config.enabled &&
                      (destinations(config).length ||
                        config.text ||
                        config.files) &&
                      !(await confirmAction("audit"))
                    )
                      return;
                    void run({ op: "save", config });
                  } catch (e) {
                    notify(String(e));
                  }
                }}
              >
                Сохранить аудит
              </button>
              <button
                disabled={busy || !draft}
                onClick={async () => {
                  if (await confirmAction("discardJournal"))
                    setDraft(undefined);
                }}
              >
                Отменить
              </button>
            </div>
          </>
        )}
        {tab !== "overview" && tab !== "settings" && (
          <>
            <button
              hidden={!!eventPage}
              data-inspect={filterOpen ? undefined : "Фильтры событий"}
              data-return={filterOpen ? true : undefined}
              onClick={() => openFilters(!filterOpen)}
            >
              {filterOpen ? "← К событиям" : "Фильтры событий"}
            </button>
            {filterOpen ? (
              <>
                <form
                  data-audit-search
                  onSubmit={(e) => {
                    e.preventDefault();
                    search();
                  }}
                >
                  <div className="modgrid">
                    {Object.entries({
                      text: "Поиск по тексту",
                      kind: "Тип события",
                    }).map(([k, l]) => (
                      <ValueRow
                        key={k}
                        title={l}
                        value={String(filter[k as keyof Filter] || "Любой")}
                      >
                        <label key={k}>
                          {l}
                          <input
                            type="search"
                            maxLength={200}
                            value={filter[k as keyof Filter] ?? ""}
                            onChange={(e) => {
                              setFilter({
                                ...filter,
                                [k]: e.target.value.trimStart(),
                              });
                              setStack([]);
                            }}
                          />
                        </label>
                      </ValueRow>
                    ))}
                    {(["user", "actor", "channel", "role"] as const).map(
                      (key, i) => (
                        <ValueRow
                          key={key}
                          title={
                            ["Участник", "Исполнитель", "Канал", "Роль"][i]
                          }
                          value={filter[key] ? "Выбрано" : "Все"}
                        >
                          <Single
                            key={key}
                            kind={
                              key === "channel"
                                ? "Каналы"
                                : key === "role"
                                  ? "Роли"
                                  : "Участники"
                            }
                            label={
                              ["Участник", "Исполнитель", "Канал", "Роль"][i]
                            }
                            value={filter[key] ?? ""}
                            change={(id) => {
                              setFilter({ ...filter, [key]: id });
                              setStack([]);
                            }}
                          />
                        </ValueRow>
                      ),
                    )}
                    <Detail>
                      <summary>Период поиска</summary>
                      <label>
                        С даты
                        <input
                          type="date"
                          value={start}
                          onChange={(e) => {
                            setStart(e.target.value);
                            setStack([]);
                          }}
                        />
                      </label>
                      <label>
                        По дату
                        <input
                          type="date"
                          value={end}
                          onChange={(e) => {
                            setEnd(e.target.value);
                            setStack([]);
                          }}
                        />
                      </label>
                    </Detail>{" "}
                  </div>
                  <div className="actions">
                    <button disabled={busy} className="primary" type="submit">
                      Найти
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => navigate(tab)}
                    >
                      Сбросить
                    </button>
                    {(["csv", "json"] as const).map((format) => (
                      <button
                        type="button"
                        disabled={busy}
                        key={format}
                        onClick={() =>
                          run({
                            op: "export",
                            filter: {
                              ...filter,
                              category,
                              from: date(start),
                              to: date(end, true),
                            },
                            format,
                          })
                        }
                      >
                        {format.toUpperCase()}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          category
                            ? await ask(
                                "Безвозвратно удалить " +
                                  (category
                                    ? "всю категорию «" +
                                      categories[category] +
                                      "»"
                                    : "весь аудит сервера") +
                                  " со всеми вложениями независимо от фильтров? История наказаний останется.",
                              )
                            : await confirmAction("eraseJournal")
                        ) {
                          setFilter({});
                          setStart("");
                          setEnd("");
                          setStack([]);
                          void run({ op: "clear", category });
                        }
                      }}
                    >
                      Очистить {category ? "категорию" : "весь аудит"}
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                {results && !eventPage && (
                  <div className="actions">
                    <h3>Результаты поиска</h3>
                    <button data-reset-search onClick={() => navigate(tab)}>
                      Сбросить
                    </button>
                  </div>
                )}
                <div hidden={!!eventPage} className="jrhead">
                  <span>Время</span>
                  <span>Событие</span>
                  <span>Исполнитель</span>
                  <span>Объект</span>
                </div>
                <PageSelection.Provider
                  value={{ name: eventPage, show: showEvent }}
                >
                  {page?.rows
                    .filter(
                      (x) =>
                        !eventPage ||
                        eventPage === "Изменение сообщения № " + x.seq,
                    )
                    .map((x) => (
                      <Detail
                        pageName={
                          x.kind === "Изменено сообщение"
                            ? "Изменение сообщения № " + x.seq
                            : undefined
                        }
                        caption={x.kind}
                        key={x.seq}
                        className="jrrow"
                      >
                        <summary>
                          <span>
                            {new Date(x.created).toLocaleString("ru")}
                          </span>
                          <b>{x.kind}</b>
                          <span>
                            {(x.actor === x.target && x.authorName) ||
                              (x.actor ? (
                                <Entity id={x.actor} />
                              ) : (
                                "Неизвестно"
                              ))}
                          </span>
                          <span>
                            {x.authorName ||
                              (x.target ? <Entity id={x.target} /> : "—")}
                          </span>
                        </summary>
                        <div className="previewMessage">
                          <strong>
                            {categories[x.category]} ·{" "}
                            {new Date(x.created).toLocaleString("ru")}
                          </strong>
                          {x.authorName && <p>Автор · {x.authorName}</p>}
                          {x.channel && (
                            <p>
                              Канал · <Entity id={x.channel} />
                            </p>
                          )}
                          {x.role && (
                            <p>
                              Роль · <Entity id={x.role} />
                            </p>
                          )}
                          {x.detail && (
                            <p>
                              <EventDescription text={x.detail} />
                            </p>
                          )}
                          {x.before && <p>До · {x.before}</p>}
                          {x.after && (
                            <p>
                              {x.before != null ? "После" : "Текст"} · {x.after}
                            </p>
                          )}
                          {x.event.startsWith("msg:") && !x.after && (
                            <>
                              <Detail>
                                <summary>Сообщение без текста</summary>
                                <p>
                                  Текст не получен или сообщение без текста.
                                </p>
                                <p>
                                  Проверьте Message Content Intent и доступ к
                                  истории сообщений.
                                </p>
                              </Detail>
                              {g.journal?.enabled && g.journal.text && (
                                <button
                                  disabled={busy || !g.modules.contentReady}
                                  onClick={() =>
                                    run({
                                      op: "restore",
                                      seq: x.seq,
                                      filter: {
                                        ...filter,
                                        from: date(start),
                                        to: date(end, true),
                                        category,
                                        before: stack.at(-1),
                                      },
                                    })
                                  }
                                >
                                  Восстановить текст из Discord
                                </button>
                              )}
                            </>
                          )}
                          {x.file && (
                            <Detail>
                              <summary>Вложение</summary>
                              <p>
                                Не открывайте файлы неизвестного происхождения.
                              </p>
                              <button
                                data-save=""
                                disabled={busy}
                                onClick={() => run({ op: "file", seq: x.seq })}
                              >
                                Сохранить .bin · {x.file} · {size(x.size)}
                              </button>
                            </Detail>
                          )}
                          {x.delivery !== 0 && (
                            <Detail>
                              <summary>
                                {x.delivery < 0
                                  ? "Не доставлено"
                                  : "Событие в очереди"}
                              </summary>
                              <p>{x.kind}</p>
                              <p>
                                {x.delivery < 0
                                  ? "Проверьте канал и права бота на отправку."
                                  : "Событие сохранено на устройстве и ожидает отправки."}
                              </p>
                            </Detail>
                          )}
                        </div>
                      </Detail>
                    ))}
                </PageSelection.Provider>
                {!busy && !page?.rows.length && (
                  <button onClick={() => inform("noEvents")}>
                    Событий не найдено
                  </button>
                )}
                <div hidden={!!eventPage} className="actions">
                  <button
                    disabled={busy || !stack.length}
                    onClick={() => search(filter, stack.slice(0, -1))}
                  >
                    Назад
                  </button>
                  {tab === "all" && stack.length > 0 ? (
                    <Detail>
                      <summary>
                        {"Все события · Страница " + (stack.length + 1)}
                      </summary>
                      {page?.rows.map((x) => (
                        <p key={x.seq}>
                          {new Date(x.created).toLocaleString("ru")} · {x.kind}
                        </p>
                      ))}
                    </Detail>
                  ) : (
                    <span>Страница {stack.length + 1}</span>
                  )}
                  <button
                    data-older-events
                    disabled={busy || !page?.more}
                    onClick={() =>
                      search(filter, [...stack, page!.rows.at(-1)!.seq])
                    }
                  >
                    Далее
                  </button>
                </div>
              </>
            )}
          </>
        )}
        <output>{busy ? "Загрузка…" : message}</output>
      </div>
    </section>
  );
}
