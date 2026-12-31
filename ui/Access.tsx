import { commandLabel } from "../shared/access";
import { inform } from "./ask";
import { useView, views } from "./next/views";
import { SlidersHorizontal } from "lucide-react";
import { Back } from "./next/Section";
import { jump } from "./navigation";
import { Detail, Subpage } from "./next/Detail";
import { JumpList } from "./next/Section";
import { TabRequest } from "./navigation";
import { SectionPanel } from "./SectionPanel";
import { ToggleRight, Eye } from "lucide-react";
import { tabs, useModuleTab } from "./navigation";
import { Picker, Single, Entity, type Kind } from "./Picker";
import { ask } from "./ask";
import { lists, numbers, rights } from "../shared/access";
import React, { useState } from "react";
import type { Status } from "../shared/bot";
import {
  category,
  effective,
  defaults,
  validate,
  type Rule,
  type AccessPage,
  type AccessTask,
  type Config,
} from "../shared/access";
import "./access.css";
const kinds: Record<keyof typeof lists, Kind> = {
  groups: "Группы",
  denyGroups: "Группы",
  roles: "Роли",
  denyRoles: "Роли",
  freeRoles: "Роли",
  users: "Участники",
  denyUsers: "Участники",
  freeUsers: "Участники",
  channels: "Каналы",
  blocked: "Каналы",
  voices: "Голосовые",
  noVoice: "Голосовые",
  permissions: "Права",
};
const permissionLabels: Record<(typeof rights)[number], string> = {
  ManageGuild: "Управлять сервером",
  ManageMessages: "Управлять сообщениями",
  ManageChannels: "Управлять каналами",
  ManageRoles: "Управлять ролями",
  ModerateMembers: "Модерировать участников",
  KickMembers: "Исключать участников",
  BanMembers: "Блокировать участников",
  Administrator: "Администратор",
  SendMessages: "Отправлять сообщения",
  ViewChannel: "Просматривать каналы",
  AttachFiles: "Прикреплять файлы",
  Connect: "Подключаться",
  Speak: "Говорить",
  EmbedLinks: "Встраивать ссылки",
  ReadMessageHistory: "Читать историю сообщений",
};
const permissions = rights.map((id) => ({ id, name: permissionLabels[id] }));
export function Access({
  request,
}: {
  request: (t: AccessTask) => Promise<Status>;
}) {
  const [tab, go] = useModuleTab("access");
  const routeRequest = React.useContext(TabRequest);
  const [catalog, browse] = useState(true);
  useView("access", catalog ? "Список команд" : views.access[tab]);
  React.useEffect(() => {
    if (routeRequest.startsWith("access/")) browse(false);
  }, [routeRequest]);
  function configure(i: number) {
    browse(false);
    go(i);
  }
  function chooseCommand(key: string) {
    pick(key);
    configure(0);
  }

  const [user, person] = useState(""),
    [channel, place] = useState("");
  const [json, raw] = useState(""),
    [rev, bump] = useState(0),
    [source, copy] = useState("");
  function replace(next: Config) {
    set(next);
    bump((x) => x + 1);
    tell("Изменения вступят в силу после сохранения");
  }
  async function bulk(enabled: boolean) {
    if (
      !visible.length ||
      !(await ask(
        "Изменить доступность команд в списке (" + visible.length + ")?",
      ))
    )
      return;
    const rules = { ...c.rules };
    for (const x of visible) rules[x.id] = { ...rules[x.id], enabled };
    replace({ ...c, rules });
  }
  const [days, period] = useState(7);
  const labels: Record<string, string> = {
    ok: "Выполнено",
    denied: "Отказ",
    error: "Ошибка",
    running: "В работе",
    confirm: "Подтверждение",
  };
  const [page, show] = useState<AccessPage>(),
    [c, set] = useState(defaults),
    [id, pick] = useState("*"),
    [q, search] = useState(""),
    [filter, mode] = useState(""),
    [busy, lock] = useState(false),
    [note, tell] = useState("");
  async function run(t: AccessTask) {
    lock(true);
    tell("");
    try {
      const p = (await request(t)).access;
      if (!p) throw Error("Нет данных");
      show(p);
      if (t.op === "save" || t.op === "list") {
        set(p.config);
        bump((n) => n + 1);
      }
      if (t.op === "save") tell("Сохранено");
    } catch (e) {
      tell((e as Error).message);
    } finally {
      lock(false);
    }
  }
  const items = page?.items ?? [],
    cats = Array.from(new Set(items.map((x) => category(x.id)))),
    r = c.rules[id] ?? {};
  function change(v: Rule) {
    set({ ...c, rules: { ...c.rules, [id]: { ...r, ...v } } });
    tell("Есть несохранённые изменения");
  }
  const visible = items.filter(
    (x) =>
      (commandLabel(x.id) + " " + x.label + " " + category(x.id))
        .toLowerCase()
        .includes(q.toLowerCase()) &&
      (!filter ||
        (effective(c, x.id).enabled !== false ? "on" : "off") === filter),
  );
  React.useEffect(() => {
    void run({ op: "list" });
  }, []);
  const renderList = (k: keyof typeof lists) => (
    <Picker
      key={k}
      kind={kinds[k]}
      label={lists[k]}
      options={
        k === "permissions"
          ? permissions
          : kinds[k] === "Группы"
            ? [...new Set(c.groups?.map((x) => x.name).filter(Boolean))].map(
                (name) => ({ id: name, name }),
              )
            : undefined
      }
      values={r[k] ?? []}
      inherited={r[k] === undefined}
      inherit={() => change({ [k]: undefined })}
      change={(items) => change({ [k]: items })}
    />
  );
  return (
    <>
      <section className="inlineEditor access16 commandEditor">
        {page && (
          <main>
            <nav className="modtabs">
              <button aria-pressed={catalog} onClick={() => browse(true)}>
                Каталог
              </button>
              {tabs.access.map((name, i) => (
                <button
                  key={i}
                  aria-pressed={!catalog && tab === i}
                  onClick={() => configure(i)}
                >
                  {i === 0 ? "Настройки" : name}
                </button>
              ))}
            </nav>
            <section hidden={!catalog}>
              <Detail>
                <summary>Каталог команд</summary>
                <p>Прокрутите список и выберите команду</p>
                <input
                  aria-label="Найти в каталоге"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
                <select value={filter} onChange={(e) => mode(e.target.value)}>
                  <option value="">Все команды</option>
                  <option value="on">Включены</option>
                  <option value="off">Выключены</option>
                </select>
                {visible.map((x) => (
                  <button
                    type="button"
                    key={x.id}
                    onClick={(e) => {
                      e.currentTarget.closest("dialog")?.close();
                      chooseCommand(x.id);
                    }}
                  >
                    {commandLabel(x.id)}
                  </button>
                ))}
              </Detail>
              <div className="catalogTools24">
                <input
                  aria-label="Поиск команды"
                  placeholder="Поиск команды"
                  value={q}
                  onChange={(e) => search(e.target.value)}
                />
                <select value={filter} onChange={(e) => mode(e.target.value)}>
                  <option value="">Все команды</option>
                  <option value="on">Включены</option>
                  <option value="off">Выключены</option>
                </select>
              </div>
              {cats.map((cat) => {
                const commands = visible.filter((x) => category(x.id) === cat);
                if (!commands.length) return null;
                const actions = (
                  <>
                    <button
                      aria-pressed={id === "@" + cat}
                      onClick={() => chooseCommand("@" + cat)}
                    >
                      Настроить всю категорию
                    </button>
                    {commands.map((x) => (
                      <button
                        key={x.id}
                        aria-pressed={id === x.id}
                        onClick={() => chooseCommand(x.id)}
                      >
                        {effective(c, x.id).enabled === false ? "○" : "●"}{" "}
                        {commandLabel(x.id)}
                      </button>
                    ))}
                  </>
                );
                return (
                  <Detail key={cat} caption={cat + " · " + commands.length}>
                    <summary>
                      <SlidersHorizontal size={17} />
                      {cat}
                      <span className="rowValue24">{commands.length}</span>
                    </summary>
                    <div
                      className="category24"
                      onClick={(e) => {
                        if ((e.target as Element).closest("button"))
                          e.currentTarget.closest("dialog")?.close();
                      }}
                    >
                      {actions}
                    </div>
                  </Detail>
                );
              })}
              {!visible.length && (
                <p role="status">
                  Команды не найдены. Измените запрос или фильтр.
                </p>
              )}
              <Detail>
                <summary>Выбрано фильтром · {visible.length}</summary>
                <button onClick={() => bulk(true)}>Включить список</button>
                <button onClick={() => bulk(false)}>Отключить список</button>
              </Detail>
              <button
                aria-pressed={id === "*"}
                onClick={() => chooseCommand("*")}
              >
                Все команды · {items.length}
              </button>
            </section>
            <JumpList
              links={[
                ["Каталог команд", () => browse(true)],
                ["Общие настройки", () => chooseCommand("*")],
                ["Настроить доступ", () => configure(1)],
                ["Ограничения", () => configure(2)],
              ]}
              title="Наследование"
              tip="Настройки отдельной команды имеют приоритет над настройками категории и общими правилами."
            />
            <section
              hidden={catalog}
              key={id + rev}
              className="commandPage modulePage"
            >
              <h2>
                {id === "*"
                  ? "Общие настройки"
                  : id.startsWith("@")
                    ? id.slice(1)
                    : commandLabel(id)}
              </h2>
              <p>{items.find((x) => x.id === id)?.label}</p>

              <div hidden={tab !== 0}>
                <div className="taskColumns">
                  <SectionPanel title="Выполнение" icon={ToggleRight}>
                    <label>
                      Доступность
                      <select
                        aria-label="Доступность"
                        value={String(r.enabled ?? "")}
                        onChange={(e) =>
                          change({
                            enabled:
                              e.target.value === ""
                                ? undefined
                                : e.target.value === "true",
                          })
                        }
                      >
                        <option value="">Наследовать</option>
                        <option value="true">Включить</option>
                        <option value="false">Отключить</option>
                      </select>
                    </label>
                    <label>
                      Подтверждать модерацию и изменение рейтинга
                      <select
                        value={String(r.confirm ?? "")}
                        onChange={(e) =>
                          change({
                            confirm:
                              e.target.value === ""
                                ? undefined
                                : e.target.value === "true",
                          })
                        }
                      >
                        <option value="">Наследовать</option>
                        <option value="true">Требовать</option>
                        <option value="false">Не требовать</option>
                      </select>
                    </label>
                  </SectionPanel>
                  <Subpage title="Выполнение и ответы">
                    <SectionPanel title="Канал и ответы" icon={Eye}>
                      <label>
                        Общий голосовой канал с ботом
                        <select
                          value={String(r.same ?? "")}
                          onChange={(e) =>
                            change({
                              same:
                                e.target.value === ""
                                  ? undefined
                                  : e.target.value === "true",
                            })
                          }
                        >
                          <option value="">Наследовать</option>
                          <option value="true">Требовать</option>
                          <option value="false">Не требовать</option>
                        </select>
                      </label>
                      <label>
                        Кто видит отказы и ответы
                        <select
                          value={String(r.publicReply ?? "")}
                          onChange={(e) =>
                            change({
                              publicReply:
                                e.target.value === ""
                                  ? undefined
                                  : e.target.value === "true",
                            })
                          }
                        >
                          <option value="">Наследовать</option>
                          <option value="true">Публичный</option>
                          <option value="false">Только автору</option>
                        </select>
                      </label>
                    </SectionPanel>
                  </Subpage>
                </div>
                <p>
                  Видимость ответов применяется к /ping, /rank, /top, /stats
                  server и /stats top. Оформление отказов задаётся в
                  конструкторе сообщений. Личные данные и служебные ошибки видны
                  только автору.
                </p>
                {items.some((x) => x.id === id) && (
                  <Detail>
                    <summary>Проверка доступа</summary>
                    <p>
                      Проверка учитывает несохранённые настройки. Цель действия,
                      аргументы и настройки Integrations в Discord проверяются
                      отдельно.
                    </p>
                    <Single
                      kind="Участники"
                      label="Участник"
                      value={user}
                      change={person}
                    />
                    <Single
                      kind="Каналы"
                      label="Канал или ветка"
                      value={channel}
                      change={place}
                    />
                    <button
                      disabled={busy}
                      onClick={() =>
                        run({ op: "probe", id, user, channel, config: c })
                      }
                    >
                      Проверить доступ
                    </button>
                    {page.probe?.id === id &&
                      page.probe.user === user &&
                      page.probe.channel === channel &&
                      page.probe.snapshot === JSON.stringify(c) && (
                        <div>
                          {page.probe.checks.map((x, i) => (
                            <p key={i}>
                              {x.ok ? "✅" : "❌"} {x.name}
                            </p>
                          ))}
                          <strong>
                            {page.probe.checks.every((x) => x.ok)
                              ? "Проверки пройдены"
                              : "Есть ограничения"}
                          </strong>
                        </div>
                      )}
                  </Detail>
                )}
                {items.some((x) => x.id === id) && (
                  <Detail>
                    <summary>Действующие правила</summary>
                    {Object.entries(effective(c, id)).map(([k, v]) => (
                      <p key={k}>
                        {
                          {
                            ...lists,
                            ...numbers,
                            same: "Общий голосовой канал",
                            enabled: "Включена",
                            confirm: "Подтверждение",
                            publicReply: "Публичный ответ",
                          }[k as keyof Rule]
                        }{" "}
                        ·{" "}
                        {Array.isArray(v)
                          ? v.length
                            ? v.map((value, i) => (
                                <React.Fragment key={value}>
                                  {i ? ", " : ""}
                                  {k === "permissions" ? (
                                    permissionLabels[value]
                                  ) : kinds[k as keyof typeof lists] ===
                                    "Группы" ? (
                                    value
                                  ) : (
                                    <Entity id={value} />
                                  )}
                                </React.Fragment>
                              ))
                            : "Без ограничений"
                          : typeof v === "boolean"
                            ? v
                              ? "Да"
                              : "Нет"
                            : v}
                      </p>
                    ))}
                    {Object.keys(effective(c, id)).length === 0 && (
                      <p>Стандартные настройки модуля</p>
                    )}
                  </Detail>
                )}
                <Detail>
                  <summary>Быстрые настройки</summary>
                  <select value={source} onChange={(e) => copy(e.target.value)}>
                    <option value="">Копировать из команды</option>
                    {items.map((x) => (
                      <option key={x.id} value={x.id}>
                        {commandLabel(x.id)}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={!source}
                    onClick={() =>
                      replace({
                        ...c,
                        rules: { ...c.rules, [id]: effective(c, source) },
                      })
                    }
                  >
                    Скопировать права
                  </button>
                  <button
                    onClick={() => change({ userDelay: 5, burst: 6, age: 7 })}
                  >
                    Защита от спама
                  </button>
                  <button
                    onClick={() =>
                      change({ permissions: ["ManageGuild"], confirm: true })
                    }
                  >
                    Администраторы
                  </button>
                  <button
                    onClick={() =>
                      change({
                        permissions: ["ModerateMembers"],
                        confirm: true,
                      })
                    }
                  >
                    Модераторы
                  </button>
                  <button
                    onClick={() =>
                      replace({ ...c, rules: { ...c.rules, [id]: {} } })
                    }
                  >
                    Сбросить правило
                  </button>
                  <button
                    onClick={async () =>
                      (await ask("Сбросить все правила и группы?")) &&
                      replace(defaults())
                    }
                  >
                    Сбросить всё
                  </button>
                </Detail>
                <Detail>
                  <summary>Перенос правил</summary>
                  <p>
                    Скопируйте JSON для переноса или вставьте конфигурацию.
                    Перед сохранением проверьте выбранные роли и каналы.
                  </p>
                  <button onClick={() => raw(JSON.stringify(c, null, 2))}>
                    Экспортировать
                  </button>
                  <textarea
                    value={json}
                    rows={10}
                    onChange={(e) => raw(e.target.value)}
                  />
                  <button
                    onClick={async () => {
                      try {
                        const next = validate(JSON.parse(json), items);
                        if (
                          await ask("Заменить текущие настройки в редакторе?")
                        )
                          replace(next);
                      } catch (e) {
                        tell((e as Error).message);
                      }
                    }}
                  >
                    Импортировать
                  </button>
                </Detail>
              </div>
              <div hidden={tab !== 1}>
                <p>
                  Выберите, кому и где доступна команда. Запрет имеет приоритет.
                  «Наследовать» возвращает настройки категории или сервера.
                </p>
                <div className="fields25">
                  {" "}
                  {(Object.keys(lists) as (keyof typeof lists)[])
                    .filter(
                      (k) =>
                        !["permissions", "freeUsers", "freeRoles"].includes(k),
                    )
                    .map(renderList)}
                  <Detail>
                    <summary>Права Discord</summary>
                    {renderList("permissions")}
                  </Detail>
                  <Detail>
                    <summary>Исключения из лимитов</summary>
                    {renderList("freeUsers")}
                    {renderList("freeRoles")}
                  </Detail>
                </div>
              </div>
              <div hidden={tab !== 2}>
                <p>
                  Пустые поля наследуют настройки. Чтобы отменить лимит, укажите
                  0. Отклонённые вызовы не расходуют лимит.
                </p>
                <div className="fields25">
                  {" "}
                  {(Object.keys(numbers) as (keyof typeof numbers)[])
                    .filter((k) => !["age", "joined", "level"].includes(k))
                    .map((k) => (
                      <label key={k}>
                        {numbers[k]}
                        <input
                          type="number"
                          min={0}
                          value={r[k] ?? ""}
                          onChange={(e) =>
                            change({
                              [k]:
                                e.target.value === ""
                                  ? undefined
                                  : Number(e.target.value),
                            })
                          }
                        />
                      </label>
                    ))}
                  <Detail>
                    <summary>Требования к участнику</summary>
                    <p>Оставьте поле пустым, чтобы снять требование.</p>
                    {(Object.keys(numbers) as (keyof typeof numbers)[])
                      .filter((k) => ["age", "joined", "level"].includes(k))
                      .map((k) => (
                        <label key={k}>
                          {numbers[k]}
                          <input
                            type="number"
                            min={0}
                            value={r[k] ?? ""}
                            onChange={(e) =>
                              change({
                                [k]:
                                  e.target.value === ""
                                    ? undefined
                                    : Number(e.target.value),
                              })
                            }
                          />
                        </label>
                      ))}
                  </Detail>
                </div>
              </div>
              <div hidden={tab !== 3}>
                {" "}
                <p>
                  Общие правила → категория → команда. Любое совпадение
                  разрешает доступ, запрет имеет приоритет. Название группы
                  укажите в ограничениях.
                </p>
                {(c.groups ?? []).map((a, i) => (
                  <Detail key={i} caption="Группа доступа">
                    <summary>{a.name || "Новая группа"}</summary>
                    <fieldset key={i}>
                      <label>
                        Имя группы без пробелов
                        <input
                          value={a.name}
                          onChange={(e) =>
                            set({
                              ...c,
                              groups: c.groups?.map((b, j) =>
                                j === i ? { ...b, name: e.target.value } : b,
                              ),
                            })
                          }
                        />
                      </label>
                      {(["roles", "users"] as const).map((k) => (
                        <Picker
                          key={k}
                          kind={k === "roles" ? "Роли" : "Участники"}
                          label={k === "roles" ? "Роли" : "Участники"}
                          values={a[k]}
                          change={(ids) =>
                            set({
                              ...c,
                              groups: c.groups?.map((b, j) =>
                                j === i ? { ...b, [k]: ids } : b,
                              ),
                            })
                          }
                        />
                      ))}
                      <button
                        onClick={() =>
                          set({
                            ...c,
                            groups: c.groups?.filter((_, j) => i !== j),
                          })
                        }
                      >
                        Удалить группу
                      </button>
                    </fieldset>
                  </Detail>
                ))}
                <button
                  onClick={() =>
                    set({
                      ...c,
                      groups: [
                        ...(c.groups ?? []),
                        { name: "", roles: [], users: [] },
                      ],
                    })
                  }
                >
                  Создать группу
                </button>
              </div>
              <div hidden={tab !== 4}>
                {" "}
                <select
                  value={days}
                  onChange={(e) => {
                    period(Number(e.target.value));
                    show({ ...page, report: undefined });
                  }}
                >
                  {[1, 7, 14, 30].map((n) => (
                    <option key={n} value={n}>
                      {n} сут.
                    </option>
                  ))}
                </select>
                <button
                  disabled={busy}
                  data-command-report
                  onClick={() => run({ op: "report", days })}
                >
                  Показать отчёт
                </button>
                {page.report && (
                  <div>
                    {page.report.totals.map((x) => (
                      <strong key={x.result}>
                        {labels[x.result]} · {x.n}　
                      </strong>
                    ))}
                    <Detail>
                      <summary>
                        {days === 7 ? "Вызовы за неделю" : "Вызовы за период"}
                      </summary>
                      <p>Вызовы по дням · UTC</p>
                      {page.report.days.map((x) => (
                        <div key={x.day}>
                          {x.day}{" "}
                          <meter
                            value={x.n}
                            max={Math.max(
                              1,
                              ...page.report!.days.map((y) => y.n),
                            )}
                          />{" "}
                          {x.n}
                        </div>
                      ))}
                      {page.report.top.map((a, i) => (
                        <p key={i}>
                          {i ? "Активные участники" : "Популярные команды"} ·{" "}
                          {a.map((x, j) => (
                            <React.Fragment key={x.name}>
                              {j ? ", " : ""}
                              {i ? (
                                <Entity id={x.name} />
                              ) : x.name.startsWith("mod ") ? (
                                commandLabel(x.name)
                              ) : (
                                x.name
                              )}{" "}
                              ({x.n})
                            </React.Fragment>
                          ))}
                        </p>
                      ))}
                    </Detail>
                    <h3>Последние 200 событий</h3>
                    {!page.report.rows.length && (
                      <button onClick={() => inform("noCalls")}>
                        Нет данных
                      </button>
                    )}
                    {page.report.rows.map((x, i) => (
                      <p key={i}>
                        {new Date(x.at).toLocaleString()} ·{" "}
                        <b>
                          {x.cmd.startsWith("mod ")
                            ? commandLabel(x.cmd)
                            : x.cmd}
                        </b>{" "}
                        · {labels[x.result]} · {x.ms} мс
                        <br />
                        Участник <Entity id={x.user} /> · канал{" "}
                        <Entity id={x.channel} />
                        <br />
                        {x.reason}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </main>
        )}
        <footer>
          <Back onClick={() => (catalog ? jump("") : browse(true))} />
          <output>{busy ? "Загрузка…" : note}</output>
          {!busy && !page && (
            <button onClick={() => run({ op: "list" })}>Повторить</button>
          )}
          <button
            data-save=""
            className="primary"
            disabled={busy || !page}
            onClick={() => run({ op: "save", config: c })}
          >
            Сохранить
          </button>
        </footer>
      </section>
    </>
  );
}
