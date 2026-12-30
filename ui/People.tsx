import { inform } from "./ask";
import {
  Braces,
  SlidersHorizontal,
  Eye,
  ChevronRight,
  Hash,
  Image as ImageIcon,
  FileText,
} from "lucide-react";
import { views } from "./next/views";
import { Back } from "./next/Section";
import { jump } from "./navigation";
import { Detail, ValueRow } from "./next/Detail";
import { NoticeText } from "./next/NoticeText";
import { JumpList } from "./next/Section";
import { tabs as moduleTabs, useModuleTab } from "./navigation";
import { Single, Entity, EventDescription } from "./Picker";
import { ask } from "./ask";
import React, { useState } from "react";
import { BannerEditor } from "./BannerEditor";
import { Preview, type Server } from "./Studio";
import { example, expand, keys } from "../shared/studioText";
import { blank, type Letter } from "../shared/studio";
import {
  events,
  conditions,
  initial,
  type Settings,
  type Task,
  type Page,
  type Notice,
  type Panel,
  type Auto,
  type Verify,
  type Referral,
} from "../shared/people";
import type { Status } from "../shared/bot";
import type { Choice } from "../shared/modules";
import "./people.css";
const tabs = moduleTabs.people;
const shortTabs: Partial<Record<number, string>> = {
  4: "Временные",
  5: "Панели",
  6: "Проверка",
  7: "Возврат",
};
const entries = (o: Record<string, string>) =>
  Object.entries(o).map(([id, name]) => ({ id, name }));
function select(
  label: string,
  value: string,
  a: Choice[],
  set: (v: string) => void,
  empty = "Не выбрано",
) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        {empty && <option value="">{empty}</option>}
        {a.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
}
function text(label: string, value: string, set: (v: string) => void) {
  return (
    <label>
      {label}
      <input value={value} onChange={(e) => set(e.target.value)} />
    </label>
  );
}
function num(label: string, value: number, set: (v: number) => void) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={0}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
      />
    </label>
  );
}
function toggle(label: string, value: boolean, set: (b: boolean) => void) {
  return (
    <label className="check17">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
      {label}
    </label>
  );
}
function many(
  label: string,
  v: string[],
  a: Choice[],
  set: (v: string[]) => void,
) {
  return (
    <Detail>
      <summary>
        {label} · {v.length}
      </summary>
      {a.map((x) => (
        <div key={x.id}>
          {toggle(x.name, v.includes(x.id), (yes) =>
            set(yes ? [...v, x.id] : v.filter((id) => id !== x.id)),
          )}
        </div>
      ))}
    </Detail>
  );
}
function replace<T>(a: T[], i: number, p: Partial<T>) {
  return a.map((x, j) => (j === i ? { ...x, ...p } : x));
}
function omit<T>(a: T[], i: number) {
  return a.filter((_, j) => j !== i);
}
function Referrals({ a }: { a: Referral[] }) {
  const ids = [...new Set(a.filter((x) => x.counted).map((x) => x.by))],
    ranking = ids
      .map((id) => {
        const rows = a.filter((x) => x.counted && x.by === id);
        return {
          id,
          total: rows.length,
          n: rows.filter((x) => x.active).length,
        };
      })
      .sort((a, b) => b.n - a.n);
  return (
    <>
      <h3>Рейтинг приглашающих</h3>
      {ranking.map((x, j) => (
        <p key={x.id}>
          {j + 1}. <Entity id={x.id} /> · всего {x.total} · осталось {x.n} ·
          вышло {x.total - x.n}
        </p>
      ))}
      <h3>Первое вступление</h3>
      {a.map((x) => (
        <p key={x.user}>
          <Entity id={x.user} /> ← {x.by ? <Entity id={x.by} /> : "Неизвестно"}{" "}
          · {x.code} · {x.active ? "На сервере" : "Вышел"}{" "}
          {x.counted ? "" : "· без зачёта"}
        </p>
      ))}
    </>
  );
}
export function People({
  g,
  bot,
  request,
  load,
}: {
  g: Server;
  bot: Status["bot"];
  request: (t: Task) => Promise<Status>;
  load: (id: string) => Promise<Status>;
}) {
  const [requests, showRequests] = useState(false);
  const [tab, open] = useModuleTab(
      "people",
      requests ? "Заявки на вход" : undefined,
      6,
    ),
    [c, set] = useState(initial),
    [page, show] = useState<Page>(),
    [busy, lock] = useState(false),
    [note, tell] = useState(""),
    [user, person] = useState(""),
    [role, assign] = useState(""),
    [mins, time] = useState(60),
    [notify, dm] = useState(true),
    [historyUser, filterUser] = useState(""),
    [filter, search] = useState(""),
    [preview, draw] = useState<Letter>();
  const content = React.useRef<HTMLElement>(null);
  const rolePage = [3, 4, 5].includes(tab);
  const historyRows =
    page?.history.filter(
      (x) =>
        (!historyUser || historyUser === x.user) &&
        x.detail.toLowerCase().includes(filter.trim().toLowerCase()),
    ) ?? [];
  const dirty = !!page && c !== page.config,
    roles = g.modules.assignable,
    all = g.modules.roles,
    ch = g.modules.channels,
    v = c.verify,
    opt = c.restore;
  function patch(x: Partial<Settings>) {
    set({ ...c, ...x });
    tell("Есть несохранённые изменения");
  }
  function verify(x: Partial<Verify>) {
    patch({ verify: { ...v, ...x } });
  }
  async function run(t: Task) {
    if (busy) return;
    if (t.op !== "preview" && t.op !== "save" && t.op !== "list" && dirty) {
      tell("Сначала сохраните изменения");
      return;
    }
    if (
      t.op === "save" &&
      c.verify.mode !== "off" &&
      c.verify.kick > 0 &&
      !(await ask(
        "Исключать не прошедших проверку через " + c.verify.kick + " мин.?",
      ))
    )
      return;
    lock(true);
    tell("");
    try {
      const p = (await request(t)).people;
      if (!p) throw Error("Нет данных.");
      if (t.op === "preview") {
        show((prev) => prev && { ...prev, preview: p.preview });
        return;
      }
      if (t.op === "save") void inform("peopleSaved");
      show(p);
      set(p.config);
      tell(p.result ?? "");
    } catch (e) {
      if (/недостаточно прав|missing permissions/i.test(String(e)))
        void inform("peopleRights");
      tell((e as Error).message);
    } finally {
      lock(false);
    }
  }
  async function render(template: string, content: string) {
    try {
      const doc = template ? (await load(template)).studio?.doc : blank();
      if (!doc) throw Error("Шаблон не найден");
      draw(
        expand(template ? doc : { ...doc, content }, {
          ...example(g.name, g.members, ""),
          content,
        }),
      );
    } catch (e) {
      tell((e as Error).message);
    }
  }
  const btn = (label: string, t: Task) => (
    <button disabled={busy} onClick={() => run(t)}>
      {label}
    </button>
  );
  React.useEffect(() => {
    void run({ op: "list" });
  }, []);
  return (
    <>
      <section className="inlineEditor access16 people17">
        {page ? (
          <main>
            <section className="peopleIndex">
              {[0, 1, 3, 6, 2, 7, 8, 9].map((i) => (
                <button
                  key={i}
                  title={tabs[i]}
                  aria-label={tabs[i]}
                  aria-pressed={
                    tab === i || (i === 3 && (tab === 4 || tab === 5))
                  }
                  onClick={() => {
                    showRequests(false);
                    open(i);
                    draw(undefined);
                    document.querySelector(".workspace>main")?.scrollTo(0, 0);
                  }}
                >
                  {i === 3 ? "Роли" : (shortTabs[i] ?? tabs[i])}
                </button>
              ))}
            </section>
            <JumpList
              links={
                tab === 2
                  ? [
                      ["Слои баннера", "[data-layers]"],
                      ["Фоновое изображение", "#bannerBackground > button"],
                      ["Библиотека шаблонов", "#bannerLibrary > button"],
                      ["Предпросмотр", "[data-preview-banner]"],
                    ]
                      .filter(
                        ([, selector]) =>
                          c.designs.length ||
                          selector === "#bannerLibrary > button",
                      )
                      .map(([label, selector]) => [
                        label,
                        () => {
                          const target =
                            content.current?.querySelector<HTMLButtonElement>(
                              selector,
                            );
                          if (!target) return;
                          if (!target.hasAttribute("data-return"))
                            target.click();
                          if (
                            target.hasAttribute("data-layers") ||
                            target.hasAttribute("data-preview-banner")
                          )
                            requestAnimationFrame(() =>
                              target.scrollIntoView({ block: "center" }),
                            );
                        },
                      ])
                  : (rolePage
                      ? [3, 4, 5, 7, 9]
                      : [tab === 0 ? 1 : 0, 3, 6, 2, 9]
                    )
                      .filter((i) => i !== tab)
                      .slice(0, 4)
                      .map((i) => [
                        (rolePage
                          ? views.people[i]
                          : tab < 2
                            ? (
                                {
                                  0: "Приветствие",
                                  1: "Прощание",
                                  3: "Правила авторолей",
                                  6: "Проверка новичков",
                                  2: "Редактор баннера",
                                } as Record<number, string>
                              )[i]
                            : undefined) ?? tabs[i],
                        () => {
                          showRequests(false);
                          open(i);
                          draw(undefined);
                        },
                        rolePage
                          ? {
                              inspect:
                                tab === 3 && (i === 4 || i === 5)
                                  ? shortTabs[i]
                                  : undefined,
                              back: i === 3,
                            }
                          : undefined,
                      ])
              }
              title={tab <= 2 ? "Предпросмотр" : "Участники"}
              tip={
                tab <= 2 && g.modules.membersReady
                  ? "Проверьте текст и баннер перед публикацией в Discord."
                  : g.modules.membersReady
                    ? "Для выдачи ролей проверьте, что они расположены ниже роли бота."
                    : "Для приветствий и прощаний включите Server Members Intent в Discord и перезапустите бота."
              }
            />
            <section ref={content} key={tab} className="peopleContent">
              <h2>
                {requests && tab === 6 ? "Заявки на вход" : views.people[tab]}
              </h2>
              <p className="purposeText">
                {
                  [
                    "Сообщение для новых участников",
                    "Сообщение при выходе участника",
                    "Соберите изображение для приветствия или прощания.",
                    "Условия проверяются для новых участников.",
                    "Выдача и продление доступа",
                    "Участники смогут выбрать роли сами.",
                    "Определите, как новичок получит доступ к серверу.",
                    "Выберите, какие роли вернуть при повторном входе.",
                    "Проверьте, кто приглашает новых участников.",
                    "Проверьте последние действия с участниками.",
                  ][tab]
                }
              </p>
              {!roles.length && <p role="status">{g.modules.roleHint}</p>}
              <fieldset disabled={busy}>
                {tab < 2 && (
                  <>
                    {c.notices.map((x, i) => {
                      const change = (p: Partial<Notice>) =>
                        patch({ notices: replace(c.notices, i, p) });
                      if (["leave", "kick", "ban"].includes(x.event) !== !!tab)
                        return null;
                      return (
                        <article className="noticeRows24" key={i}>
                          <ValueRow
                            caption={
                              x.event === "join" ? "Выбор канала" : undefined
                            }
                            title={
                              x.event === "join"
                                ? "Канал отправки"
                                : events[x.event] + " · Канал отправки"
                            }
                            value={
                              x.channel === "dm"
                                ? "Личные сообщения"
                                : ch.find((v) => v.id === x.channel)?.name ||
                                  "Выбрать"
                            }
                            icon={Hash}
                          >
                            {select(
                              "Событие",
                              x.event,
                              entries(events).slice(tab ? 3 : 0, tab ? 6 : 3),
                              (event) =>
                                change({ event: event as Notice["event"] }),
                              "",
                            )}
                            {select(
                              "Канал отправки",
                              x.channel,
                              tab
                                ? ch
                                : [
                                    { id: "dm", name: "Личные сообщения" },
                                    ...ch,
                                  ],
                              (channel) => change({ channel }),
                            )}
                          </ValueRow>
                          <NoticeText
                            server={g.name}
                            members={g.members}
                            farewell={tab === 1}
                            value={x.text}
                            save={(text) => change({ text })}
                          />
                          <ValueRow
                            title="Вставить переменную"
                            caption="Переменные"
                            value={
                              x.text.match(/\{[a-z_]+\}/)?.[0] ?? "Выбрать"
                            }
                            icon={Braces}
                          >
                            <p>
                              Нажмите, чтобы добавить переменную в конец
                              сообщения. Для вставки в середину откройте «Текст
                              сообщения».
                            </p>
                            {keys(tab ? "farewell" : "welcome")
                              .filter((k) => k !== "{content}")
                              .map((k) => (
                                <button
                                  type="button"
                                  key={k}
                                  onClick={(e) => {
                                    change({ text: x.text + k });
                                    e.currentTarget.closest("dialog")?.close();
                                  }}
                                >
                                  {k}{" "}
                                  {example(g.name, g.members, "")[
                                    k.slice(1, -1)
                                  ] || ""}
                                </button>
                              ))}
                          </ValueRow>
                          <ValueRow
                            title="Шаблон"
                            caption="Библиотека шаблонов"
                            value={
                              page.templates.find((v) => v.id === x.template)
                                ?.name || "Стандартный"
                            }
                            icon={FileText}
                          >
                            {select(
                              "Шаблон",
                              x.template,
                              page.templates,
                              (template) => change({ template }),
                            )}
                          </ValueRow>
                          <ValueRow
                            title="Баннер"
                            value={x.banner || "Без баннера"}
                            icon={ImageIcon}
                          >
                            {select(
                              "Баннер",
                              x.banner,
                              c.designs.map((d) => ({
                                name: d.name,
                                id: d.name,
                              })),
                              (banner) => change({ banner }),
                            )}
                          </ValueRow>
                          <Detail
                            caption="Условия отправки"
                            open={
                              !!(
                                x.template ||
                                x.banner ||
                                x.delay ||
                                x.remove ||
                                x.random ||
                                x.exclude.length
                              )
                            }
                          >
                            <summary>
                              <SlidersHorizontal size={17} />
                              Условия отправки
                              <span className="rowValue24">Настроить</span>
                            </summary>
                            <div className="grid17">
                              {num("Задержка, сек.", x.delay, (delay) =>
                                change({ delay }),
                              )}
                              {num(
                                "Удалить через, сек. · 0 оставить",
                                x.remove,
                                (remove) => change({ remove }),
                              )}
                            </div>
                            {toggle("Случайный вариант", x.random, (random) =>
                              change({ random }),
                            )}
                            {many(
                              "Исключённые роли",
                              x.exclude,
                              all,
                              (exclude) => change({ exclude }),
                            )}
                          </Detail>
                          <button
                            type="button"
                            className="notice24"
                            onClick={() => render(x.template, x.text)}
                          >
                            <Eye size={17} />
                            Предпросмотр
                            <span>
                              {example(g.name, g.members, "").nickname}
                            </span>
                            <ChevronRight size={16} />
                          </button>
                          <div className="noticeManage24">
                            <button
                              onClick={() =>
                                patch({ notices: omit(c.notices, i) })
                              }
                            >
                              Удалить
                            </button>
                          </div>
                        </article>
                      );
                    })}
                    <div className="noticeAdd24">
                      <button
                        onClick={() =>
                          patch({
                            notices: [
                              ...c.notices,
                              {
                                event: tab ? "leave" : "join",
                                channel: "",
                                text: tab
                                  ? "До встречи, {nickname}!"
                                  : "Добро пожаловать, {user}!",
                                delay: 0,
                                remove: 0,
                                random: false,
                                template: "",
                                banner: "",
                                exclude: [],
                              },
                            ],
                          })
                        }
                      >
                        ＋ Добавить сообщение
                      </button>
                    </div>
                  </>
                )}
                {tab === 2 && (
                  <BannerEditor
                    rows={c.designs}
                    set={(designs) => patch({ designs })}
                    preview={(design, user) =>
                      run({ op: "preview", design, user })
                    }
                    src={page.preview}
                  />
                )}
                {tab === 3 && (
                  <>
                    <p>
                      Для текущих участников запустите проверку вручную.
                      Счётчики сообщений зависят от включённой статистики.
                    </p>
                    {c.rules.map((r, i) => {
                      const change = (x: Partial<Auto>) =>
                        patch({ rules: replace(c.rules, i, x) });
                      return (
                        <Detail key={r.id} caption="Правило авторолей">
                          <summary>
                            {roles.find((item) => item.id === r.role)?.name ||
                              "Выберите роль"}
                          </summary>
                          <article key={r.id}>
                            {select("Роль", r.role, roles, (role) =>
                              change({ role }),
                            )}
                            {toggle(
                              "Снимать вместо выдачи",
                              r.remove,
                              (remove) => change({ remove }),
                            )}
                            {toggle(
                              "Отменять действие при прекращении условия",
                              r.reverse,
                              (reverse) => change({ reverse }),
                            )}
                            {num("Задержка в секундах", r.delay, (delay) =>
                              change({ delay }),
                            )}
                            {select(
                              "Условия",
                              r.any ? "or" : "and",
                              entries({ and: "Все · И", or: "Любое · ИЛИ" }),
                              (x) => change({ any: x === "or" }),
                              "",
                            )}
                            {r.when.map((x, j) => (
                              <div className="grid17 conditionRow" key={j}>
                                {select(
                                  "Условие",
                                  x.kind,
                                  entries(conditions),
                                  (kind) =>
                                    change({
                                      when: replace(r.when, j, {
                                        kind: kind as typeof x.kind,
                                        value: "",
                                      }),
                                    }),
                                  "",
                                )}
                                {x.kind === "role"
                                  ? select(
                                      "Нужная роль",
                                      x.value,
                                      all,
                                      (value) =>
                                        change({
                                          when: replace(r.when, j, { value }),
                                        }),
                                    )
                                  : !["join", "boost", "verified"].includes(
                                      x.kind,
                                    ) &&
                                    text(
                                      x.kind === "invite" ? "Код" : "Минимум",
                                      x.value,
                                      (value) =>
                                        change({
                                          when: replace(r.when, j, { value }),
                                        }),
                                    )}
                                <button
                                  onClick={() =>
                                    change({ when: omit(r.when, j) })
                                  }
                                >
                                  Убрать условие
                                </button>
                              </div>
                            ))}
                            <button
                              onClick={() =>
                                change({
                                  when: [
                                    ...r.when,
                                    { kind: "join", value: "" },
                                  ],
                                })
                              }
                            >
                              ＋ Условие
                            </button>
                            {many("Исключения", r.exclude, all, (exclude) =>
                              change({ exclude }),
                            )}
                            <button
                              onClick={() => patch({ rules: omit(c.rules, i) })}
                            >
                              Удалить правило
                            </button>
                          </article>
                        </Detail>
                      );
                    })}
                    <button
                      onClick={() =>
                        patch({
                          rules: [
                            ...c.rules,
                            {
                              id: crypto.randomUUID(),
                              role: "",
                              delay: 0,
                              remove: false,
                              reverse: false,
                              exclude: [],
                              any: false,
                              when: [{ kind: "join", value: "" }],
                            },
                          ],
                        })
                      }
                    >
                      ＋ Правило
                    </button>
                    <button
                      onClick={async () =>
                        (await ask(
                          "Применить сохранённые правила ко всем участникам?",
                        )) && run({ op: "apply" })
                      }
                    >
                      Применить к существующим участникам
                    </button>
                  </>
                )}
                {tab === 4 && (
                  <>
                    <Detail caption="Участники">
                      <summary>
                        {user ? <Entity id={user} /> : "Участники"}
                      </summary>
                      <Single
                        kind="Участники"
                        label="Участник"
                        value={user}
                        change={person}
                      />
                    </Detail>
                    <Detail caption="Выбор ролей">
                      <summary>
                        {roles.find((r) => r.id === role)?.name ||
                          "Выбор ролей"}
                      </summary>
                      {select("Роль", role, roles, assign)}
                    </Detail>
                    {num("Срок или продление в минутах", mins, time)}
                    {toggle("Сообщить в ЛС об окончании", notify, dm)}
                    {btn("Выдать", {
                      op: "temp",
                      user,
                      role,
                      minutes: mins,
                      notify,
                    })}
                    <Detail>
                      <summary>Активные роли</summary>
                      {!page.leases.length && <p>Временных ролей пока нет.</p>}
                      {page.leases.map((x) => (
                        <article key={x.user + x.role}>
                          <Entity id={x.user} /> ·{" "}
                          {all.find((y) => y.id === x.role)?.name ??
                            "Удалённая роль"}{" "}
                          · до {new Date(x.due).toLocaleString()} · осталось{" "}
                          {Math.max(0, Math.ceil((x.due - Date.now()) / 60000))}{" "}
                          мин.
                          <br />
                          {btn("Продлить на " + mins + " мин.", {
                            op: "extend",
                            ...x,
                            minutes: mins,
                          })}
                          <button
                            onClick={async () =>
                              (await ask("Снять роль досрочно?")) &&
                              run({ op: "remove", ...x, minutes: 0 })
                            }
                          >
                            Снять
                          </button>
                        </article>
                      ))}
                    </Detail>
                  </>
                )}
                {tab === 5 && (
                  <>
                    {c.panels.map((p, i) => {
                      const change = (v: Partial<Panel>) =>
                        patch({ panels: replace(c.panels, i, v) });
                      return (
                        <article key={p.id}>
                          {text("Заголовок", p.title, (title) =>
                            change({ title }),
                          )}
                          {text("Категория", p.category, (category) =>
                            change({ category }),
                          )}
                          <div className="grid17">
                            {select("Канал", p.channel, ch, (channel) =>
                              change({ channel }),
                            )}
                            {select(
                              "Шаблон без действий",
                              p.template,
                              page.templates,
                              (template) => change({ template }),
                            )}
                            {select(
                              "Выбор",
                              p.mode,
                              entries({
                                buttons: "Кнопки",
                                menu: "Меню",
                                reaction: "Реакции",
                              }),
                              (mode) => change({ mode: mode as Panel["mode"] }),
                              "",
                            )}
                            {select(
                              "Требуется роль",
                              p.required,
                              all,
                              (required) => change({ required }),
                            )}
                            {num("Мин. уровень", p.level, (level) =>
                              change({ level }),
                            )}
                            {num("Мин. выбор", p.min, (min) => change({ min }))}
                            {num(
                              "Максимум · 1 для взаимоисключения",
                              p.max,
                              (max) => change({ max }),
                            )}
                          </div>
                          {p.items.map((x, j) => {
                            const edit = (y: Partial<typeof x>) =>
                              change({ items: replace(p.items, j, y) });
                            return (
                              <details key={j} open>
                                <summary>{x.label || "Новая роль"}</summary>
                                <div className="grid17">
                                  {select("Роль", x.role, roles, (role) =>
                                    edit({
                                      role,
                                      label:
                                        roles.find((r) => r.id === role)
                                          ?.name ?? "",
                                    }),
                                  )}
                                  <Detail>
                                    <summary>Название и текст</summary>
                                    {text("Подпись", x.label, (label) =>
                                      edit({ label }),
                                    )}
                                    {text("Эмодзи", x.emoji, (emoji) =>
                                      edit({ emoji }),
                                    )}
                                    {text(
                                      "Описание",
                                      x.description,
                                      (description) => edit({ description }),
                                    )}
                                  </Detail>
                                  {select(
                                    "Цвет кнопки",
                                    String(x.color),
                                    entries({
                                      "1": "Синий",
                                      "2": "Серый",
                                      "3": "Зелёный",
                                      "4": "Красный",
                                    }),
                                    (color) => edit({ color: Number(color) }),
                                    "",
                                  )}
                                  {num(
                                    "Лимит владельцев · 0 без лимита",
                                    x.limit,
                                    (limit) => edit({ limit }),
                                  )}
                                </div>
                                <button
                                  onClick={() =>
                                    change({ items: omit(p.items, j) })
                                  }
                                >
                                  Убрать роль
                                </button>
                              </details>
                            );
                          })}
                          <button
                            onClick={() =>
                              change({
                                items: [
                                  ...p.items,
                                  {
                                    role: "",
                                    label: "",
                                    description: "",
                                    color: 1,
                                    emoji: "",
                                    limit: 0,
                                  },
                                ],
                              })
                            }
                          >
                            ＋ Роль
                          </button>
                          <button onClick={() => render(p.template, p.title)}>
                            Предпросмотр
                          </button>
                          {btn(
                            p.message ? "Обновить публикацию" : "Опубликовать",
                            { op: "panel", id: p.id },
                          )}
                          <button
                            onClick={async () =>
                              (await ask(
                                "Отключить панель? Сообщение останется в Discord.",
                              )) && patch({ panels: omit(c.panels, i) })
                            }
                          >
                            Отключить
                          </button>
                          <div className="message15">
                            {p.category}
                            <br />
                            {p.items.map((x) => (
                              <button
                                key={x.role}
                                disabled
                                style={{
                                  background: [
                                    "",
                                    "#5865f2",
                                    "#51535e",
                                    "#218454",
                                    "#c93841",
                                  ][x.color],
                                  color: "white",
                                }}
                              >
                                {x.emoji} {x.label}
                              </button>
                            ))}
                          </div>
                        </article>
                      );
                    })}
                    <button
                      onClick={() =>
                        patch({
                          panels: [
                            ...c.panels,
                            {
                              id: crypto.randomUUID(),
                              title: "Выберите роли",
                              channel: "",
                              message: "",
                              template: "",
                              category: "",
                              required: "",
                              mode: "buttons",
                              level: 0,
                              min: 0,
                              max: 1,
                              items: [],
                            },
                          ],
                        })
                      }
                    >
                      ＋ Панель
                    </button>
                  </>
                )}
                {tab === 6 && (
                  <>
                    {!requests ? (
                      <>
                        <p>
                          Проверка действует для новых участников. Сначала
                          сохраните настройки, затем опубликуйте сообщение в
                          канале, доступном новичкам.
                        </p>
                        {select(
                          "Способ",
                          v.mode,
                          entries({
                            off: "Отключено",
                            button: "Кнопка",
                            reaction: "Реакция ✅",
                            captcha: "CAPTCHA · пример",
                            manual: "Одобрение модератором",
                          }),
                          (mode) => verify({ mode: mode as Verify["mode"] }),
                          "",
                        )}
                        {v.mode !== "off" && (
                          <>
                            {select("Канал", v.channel, ch, (channel) =>
                              verify({ channel }),
                            )}
                            <textarea
                              rows={4}
                              value={v.text}
                              onChange={(e) => verify({ text: e.target.value })}
                            />
                            {select(
                              "Роль до проверки",
                              v.pending,
                              roles,
                              (pending) => verify({ pending }),
                            )}
                            {many(
                              "Выдать после проверки",
                              v.roles,
                              roles,
                              (roles) => verify({ roles }),
                            )}
                            {num(
                              "Минимальный возраст аккаунта, дней",
                              v.age,
                              (age) => verify({ age }),
                            )}
                            {num("Попытки CAPTCHA", v.attempts, (attempts) =>
                              verify({ attempts }),
                            )}
                            {num(
                              "Исключить через, мин. · 0 отключено",
                              v.kick,
                              (kick) => verify({ kick }),
                            )}
                            {btn("Опубликовать проверку", {
                              op: "verifyPanel",
                            })}
                          </>
                        )}
                        <button
                          type="button"
                          className="settingRow drill"
                          data-inspect="Заявки на вход"
                          onClick={() => showRequests(true)}
                        >
                          Заявки на вход
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          data-return
                          className="back24"
                          onClick={() => showRequests(false)}
                        >
                          ← Проверка
                        </button>
                        <h3>Ожидают проверки</h3>
                        {!page.pending.length && <p>Новых заявок пока нет.</p>}
                        {page.pending.map((x) => (
                          <article key={x.user}>
                            <Entity id={x.user} /> ·{" "}
                            {x.requested ? "Заявка подана" : "Ожидание"} ·
                            попыток {x.tries}
                            <Detail>
                              <summary>Заявка на вход</summary>
                              <p>
                                <Entity id={x.user} /> · попыток {x.tries}
                              </p>
                              {btn("Одобрить", { op: "approve", user: x.user })}
                              {btn("Сброс попыток", {
                                op: "reset",
                                user: x.user,
                              })}
                            </Detail>
                          </article>
                        ))}
                      </>
                    )}
                  </>
                )}
                {tab === 7 && (
                  <>
                    <p>
                      Опыт, уровень, сообщения и голосовое время связаны с
                      аккаунтом участника и сохраняются по правилам своих
                      модулей. Временные роли возвращаются до окончания срока.
                      Настройки ниже относятся к снимкам ролей и никнейма при
                      выходе.
                    </p>
                    {toggle("Вернуть безопасные роли", opt.roles, (roles) =>
                      patch({ restore: { ...opt, roles } }),
                    )}
                    {toggle("Восстановить никнейм", opt.nick, (nick) =>
                      patch({ restore: { ...opt, nick } }),
                    )}
                    {num("Хранить снимок, дней", opt.days, (days) =>
                      patch({ restore: { ...opt, days } }),
                    )}
                    {many("Не восстанавливать", opt.exclude, all, (exclude) =>
                      patch({ restore: { ...opt, exclude } }),
                    )}
                  </>
                )}
                {tab === 8 && (
                  <>
                    {toggle("Считать приглашения", c.track, (track) =>
                      patch({ track }),
                    )}
                    {num(
                      "Минимальный возраст аккаунта для зачёта, дней",
                      c.age,
                      (age) => patch({ age }),
                    )}
                    <p>
                      Для чтения приглашений нужно право управления сервером.
                      Если источник неоднозначен, балл не начисляется. Для
                      наград выберите условие «Активных приглашённых» в
                      авторолях.
                    </p>
                    <Detail>
                      <summary>Приглашения участников</summary>
                      <Referrals a={page.refs} />
                    </Detail>
                  </>
                )}
                {tab === 9 && (
                  <>
                    <Detail>
                      <summary>Фильтры журнала</summary>
                      <Single
                        kind="Участники"
                        label="Участник"
                        value={historyUser}
                        change={filterUser}
                      />
                      {text("Поиск по событию", filter, search)}
                    </Detail>
                    {!historyRows.length && (
                      <p role="status">
                        {page.history.length
                          ? "По этим фильтрам событий нет."
                          : "Событий пока нет."}
                      </p>
                    )}
                    {historyRows.map((x, i) => (
                      <Detail key={i} caption="Детали события">
                        <summary>
                          <span>
                            <EventDescription text={x.detail} />
                          </span>
                        </summary>
                        <p key={i}>
                          {new Date(x.at).toLocaleString()} ·{" "}
                          <Entity id={x.user} /> ·{" "}
                          <EventDescription text={x.detail} />
                        </p>
                      </Detail>
                    ))}
                  </>
                )}
                {preview && <Preview doc={preview} bot={bot} g={g} />}
              </fieldset>
            </section>
          </main>
        ) : (
          <main>
            <div className="loadState25" role="status">
              {busy
                ? "Загрузка участников…"
                : note || "Нет данных об участниках"}
              {!busy && (
                <button onClick={() => run({ op: "list" })}>Повторить</button>
              )}
            </div>
          </main>
        )}
        <footer>
          <Back
            onClick={() => {
              if (tab) {
                showRequests(false);
                open(requests ? 6 : tab === 4 || tab === 5 ? 3 : 0);
                draw(undefined);
              } else jump("");
            }}
          />
          <output aria-live="polite">
            {page && (busy ? "Загрузка…" : note)}
          </output>
          <div>
            <button
              disabled={busy}
              onClick={async () => {
                if (!dirty || (await ask("Отменить правки?")))
                  run({ op: "list" });
              }}
            >
              Обновить
            </button>
            <button
              data-save=""
              className="primary"
              disabled={busy || !dirty}
              onClick={() => run({ op: "save", config: c })}
            >
              Сохранить
            </button>
          </div>
        </footer>
      </section>
    </>
  );
}
