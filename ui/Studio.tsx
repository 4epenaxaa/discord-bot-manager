import { inform } from "./ask";
import { confirmAction } from "./ask";
import { useView, views } from "./next/views";
import { Detail, ValueRow, PageSelection } from "./next/Detail";
import { Single } from "./Picker";

import { insert, Toolbar, Markdown } from "./StudioFormat";
import { Buttons, ButtonPreview } from "./StudioButtons";
import { showPublications, visibleTarget } from "./features";
import { parseDate, type Draft } from "../shared/publications";
import {
  validateLetter,
  expand,
  keys,
  count,
  example,
} from "../shared/studioText";
import { starters, starter, roleIds, swapRole } from "../shared/starters";
import { checkShape, type Entry } from "../shared/studio";
import { Images } from "./StudioImages";
import { useEffect, useRef, useState } from "react";
import type { Status } from "../shared/bot";
import {
  blank,
  card,
  targets,
  type Target,
  type Letter,
  type StudioTask,
  type StudioPage,
  type Card,
} from "../shared/studio";
import "./studio.css";
export type Server = Status["guilds"][number];
export type Update = (d: Letter) => void;
export function reorder<T>(rows: T[], from: number, to: number) {
  const a = rows.slice();
  if (
    from < 0 ||
    to < 0 ||
    from >= a.length ||
    to >= a.length ||
    !Number.isInteger(from)
  )
    return rows;
  a.splice(to, 0, ...a.splice(from, 1));
  return a;
}
export function Tools<T>({
  rows,
  i,
  change,
  max,
}: {
  rows: T[];
  i: number;
  change: (rows: T[]) => void;
  max: number;
}) {
  return (
    <div className="tools15">
      <button disabled={!i} onClick={() => change(reorder(rows, i, i - 1))}>
        ↑
      </button>
      <button
        disabled={i === rows.length - 1}
        onClick={() => change(reorder(rows, i, i + 1))}
      >
        ↓
      </button>
      <button
        disabled={rows.length >= max}
        onClick={() =>
          change([
            ...rows.slice(0, i + 1),
            structuredClone(rows[i]),
            ...rows.slice(i + 1),
          ])
        }
      >
        Дублировать
      </button>
      <button onClick={() => change(rows.filter((_, n) => n !== i))}>
        Убрать
      </button>
    </div>
  );
}
function Cards({ d, update }: { d: Letter; update: Update }) {
  const cards = (a: Card[]) => update({ ...d, cards: a });
  return (
    <>
      {d.cards.map((c, i) => {
        function patch(p: Partial<Card>) {
          cards(d.cards.map((x, j) => (i === j ? { ...c, ...p } : x)));
        }
        function field(
          k: Exclude<keyof Card, "fields">,
          label: string,
          max = 2048,
        ) {
          return (
            <label>
              {label}
              <input
                value={
                  c[k].startsWith("data:image/")
                    ? "Локальное изображение"
                    : c[k]
                }
                onFocus={(e) => {
                  if (c[k].startsWith("data:image/")) e.currentTarget.select();
                }}
                maxLength={max}
                onChange={(e) => patch({ [k]: e.target.value })}
              />
            </label>
          );
        }
        return (
          <Detail
            className="block15"
            pageName={"Карточка Embed " + (i + 1)}
            open
            key={i}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const n = e.dataTransfer.getData("application/x-card");
              if (n) {
                e.preventDefault();
                cards(reorder(d.cards, Number(n), i));
              }
            }}
          >
            <summary
              draggable
              onDragStart={(e) =>
                e.dataTransfer.setData("application/x-card", String(i))
              }
            >
              ⠿ Embed {i + 1} · {c.title || "Карточка"}
            </summary>
            <Detail>
              <summary>Порядок блоков</summary>
              <p>
                Блок {i + 1} из {d.cards.length}
              </p>
              <Tools rows={d.cards} i={i} change={cards} max={10} />
            </Detail>
            <Detail>
              <summary>Содержание Embed</summary>
              <div className="pair15">
                {field("title", "Заголовок", 256)}
                {field("url", "Ссылка заголовка")}
              </div>
              <label>
                Описание · {c.description.length}/4096
                <textarea
                  rows={4}
                  value={c.description}
                  onChange={(e) => patch({ description: e.target.value })}
                />
              </label>
            </Detail>
            <div className="pair15">
              <ValueRow title="Цвет карточки" value={c.color || "По умолчанию"}>
                <label>
                  Цвет
                  <input
                    type="color"
                    value={
                      /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#9785ff"
                    }
                    onChange={(e) => patch({ color: e.target.value })}
                  />
                </label>
              </ValueRow>
              {field("color", "HEX", 7)}
            </div>
            <Detail>
              <summary>Автор и изображения</summary>
              {field("author", "Автор", 256)}
              {field("authorUrl", "Ссылка автора")}
              {field("icon", "Аватар автора")}
              <Detail>
                <summary>Внешнее изображение</summary>
                <p>Укажите прямую ссылку HTTPS на изображение.</p>
                {field("thumbnail", "Миниатюра")}
                {field("image", "Баннер")}
              </Detail>
            </Detail>
            {c.fields.map((f, j) => {
              const edit = (p: Partial<typeof f>) =>
                patch({
                  fields: c.fields.map((v, n) =>
                    n === j ? { ...f, ...p } : v,
                  ),
                });
              return (
                <Detail caption="Поле Embed" key={j}>
                  <summary>{f.name || "Поле " + (j + 1)}</summary>
                  <label>
                    Поле {j + 1}
                    <input
                      value={f.name}
                      maxLength={256}
                      onChange={(e) => edit({ name: e.target.value })}
                    />
                  </label>
                  <textarea
                    aria-label="Значение поля"
                    value={f.value}
                    maxLength={1024}
                    onChange={(e) => edit({ value: e.target.value })}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={f.inline}
                      onChange={(e) => edit({ inline: e.target.checked })}
                    />{" "}
                    В одну строку
                  </label>
                  <Tools
                    rows={c.fields}
                    change={(fields) => patch({ fields })}
                    i={j}
                    max={25}
                  />
                </Detail>
              );
            })}
            <button
              data-new-field
              disabled={c.fields.length >= 25}
              onClick={() =>
                patch({
                  fields: [...c.fields, { name: "", value: "", inline: false }],
                })
              }
            >
              ＋ Поле
            </button>
            <Detail>
              <summary>Подпись и время</summary>
              {field("footer", "Подпись", 2048)}
              {field("footerIcon", "Иконка подписи")}
              <label>
                <input
                  type="checkbox"
                  checked={c.timestamp === "now"}
                  onChange={(e) =>
                    patch({ timestamp: e.target.checked ? "now" : "" })
                  }
                />{" "}
                Время отправки
              </label>
              {c.timestamp !== "now" && (
                <input
                  aria-label="Дата"
                  type="datetime-local"
                  value={c.timestamp}
                  onChange={(e) => patch({ timestamp: e.target.value })}
                />
              )}
            </Detail>
          </Detail>
        );
      })}
      <button
        disabled={d.cards.length >= 10}
        data-new-card
        onClick={() => cards([...d.cards, card()])}
      >
        ＋ Добавить Embed
      </button>
    </>
  );
}
function Picture({ src, kind }: { src: string; kind: string }) {
  const [approved, allow] = useState("");
  if (!src) return null;
  if (approved === src && /^https:\/\//.test(src))
    return (
      <img
        className={kind}
        alt="Изображение"
        referrerPolicy="no-referrer"
        src={src}
      />
    );
  return /^(data:image\/(png|jpeg|gif);base64,|https:\/\/(cdn.discordapp.com|i.ytimg.com)\/)/.test(
    src,
  ) ? (
    <img className={kind} alt="" src={src} />
  ) : /^https:\/\//.test(src) ? (
    <button title={src} onClick={() => allow(src)}>
      Загрузить с {src.split("/")[2]}
    </button>
  ) : null;
}
export function Preview({
  doc,
  bot,
  g,
}: {
  g: Server;
  doc: Letter;
  bot: Status["bot"];
}) {
  return (
    <div className="message15">
      <div className="who15">
        {bot?.avatar && <img src={bot.avatar} alt="" />}
        <strong>{bot?.name || "Бот"}</strong>
        <small> APP </small> ·{" "}
        {new Date().toLocaleTimeString("ru", {
          hour: "2-digit",
          minute: "2-digit",
        })}
      </div>
      <Markdown s={doc.content} />
      {doc.cards.map((c, i) => (
        <div className="embed15" style={{ borderColor: c.color }} key={i}>
          <Picture src={c.thumbnail} kind="thumb15" />
          <b>
            <Picture src={c.icon} kind="icon15" />
            {c.author}
          </b>
          {c.title && (
            <h3 style={{ color: c.url ? "#4ba7fa" : undefined }}>{c.title}</h3>
          )}
          <Markdown s={c.description} />
          <div className="fields15">
            {c.fields.map((f, j) => (
              <div style={{ gridColumn: f.inline ? "auto" : "1/-1" }} key={j}>
                <strong>{f.name}</strong>
                <Markdown s={f.value} />
              </div>
            ))}
          </div>
          <Picture src={c.image} kind="banner15" />
          <small>
            <Picture src={c.footerIcon} kind="icon15" />
            {c.footer}
            {c.timestamp &&
              " · " +
                (c.timestamp === "now"
                  ? new Date()
                  : new Date(c.timestamp)
                ).toLocaleString("ru")}
          </small>
        </div>
      ))}
      {doc.attachments.map((src, i) => (
        <Picture key={i} src={src} kind="banner15" />
      ))}
      <ButtonPreview doc={doc} g={g} />
    </div>
  );
}
export function Studio({
  g,
  bot,
  request,
}: {
  g: Server;
  bot: Status["bot"];
  request: (task: StudioTask) => Promise<Status>;
}) {
  const focused = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const dialog = useRef<HTMLElement>(null);
  const [pane, switchPane] = useState(0);
  const [part, showPart] = useState("");
  useView("studio", part || views.studio[pane]);
  function openPane(index: number) {
    showPart("");
    switchPane(index);
    dialog.current?.querySelector(".edit15")?.scrollTo(0, 0);
  }
  const [d, setDoc] = useState(blank),
    [page, setPage] = useState<StudioPage>({ entries: [], emojis: [] }),
    [channel, select] = useState(""),
    [target, purpose] = useState<Target>("post"),
    [name, title] = useState(""),
    [folder, group] = useState(""),
    [notice, tell] = useState(""),
    [busy, lock] = useState(false),
    [light, theme] = useState(false),
    [mobile, phone] = useState(false);
  const past = useRef<Letter[]>([]),
    future = useRef<Letter[]>([]),
    dirty = useRef(false),
    opened = useRef(false);
  const [json, raw] = useState(""),
    [date, when] = useState(""),
    [zone, timezone] = useState(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    ),
    [period, repeat] = useState<Draft["period"]>("once"),
    [saved, status] = useState("");
  const update: Update = (next) => {
    if (next === d) return;
    past.current = [...past.current.slice(-19), d];
    future.current = [];
    dirty.current = true;
    setDoc(next);
  };
  function rewind(redo = false) {
    const from = redo ? future : past,
      to = redo ? past : future;
    const next = from.current.pop();
    if (next) {
      to.current.push(d);
      dirty.current = true;
      setDoc(next);
    }
  }
  async function send(task: StudioTask) {
    lock(true);
    tell("");
    try {
      const res = await request(task);
      if (res.studio) setPage(res.studio);
      if (task.op === "send" || task.op === "test") void inform("sent");
      if (task.op === "edit") void inform("updated");
      tell(res.result || "");
      return res.studio;
    } catch (e) {
      if (
        /недостаточно прав|нет доступа к каналу|missing permissions|missing access/i.test(
          String(e),
        )
      )
        void inform("channelDenied");
      tell(e instanceof Error ? e.message : "Не удалось выполнить действие.");
    } finally {
      lock(false);
    }
  }
  const [member, chooseMember] = useState("");
  const [editing, setEditing] = useState(""),
    [template, setTemplate] = useState(""),
    [query, search] = useState("");
  async function read(x: Entry, duplicate = false) {
    const result = await send({ op: "load", kind: x.kind, id: x.id });
    if (!result?.doc) return;
    openPane(0);
    if (x.kind === "draft") {
      dirty.current = false;
      setDoc(result.doc);
      past.current = [];
      future.current = [];
    } else update(result.doc);
    chooseMember("");
    title(x.name + (duplicate ? " · копия" : ""));
    group(x.kind === "template" ? x.folder : "");
    select(x.channel);
    setTemplate(x.kind === "template" && !duplicate ? x.id : "");
    setEditing(x.kind === "sent" && !duplicate ? x.id : "");
    purpose(
      x.kind === "draft" &&
        Object.hasOwn(targets, x.folder) &&
        visibleTarget(x.folder)
        ? (x.folder as Target)
        : x.kind === "binding"
          ? (x.id as Target)
          : "post",
    );
  }
  const base = { member, doc: d, channel, target, name, folder };
  useEffect(() => {
    if (!dirty.current) return;
    let active = true;
    status("Сохранение…");
    const timer = setTimeout(() => {
      if (!dirty.current) return;
      request({ ...base, folder: target, op: "draft" })
        .then((res) => {
          if (active) {
            status("Черновик сохранён");
            if (res.studio)
              setPage((prev) => ({
                ...prev,
                entries: [
                  ...res.studio!.entries.filter((x) => x.kind === "draft"),
                  ...prev.entries.filter((x) => x.kind !== "draft"),
                ],
              }));
          }
        })
        .catch(() => {
          if (active) status("Ошибка сохранения");
        });
    }, 700);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [d, name, channel, target]);
  async function open() {
    const res = await send({ op: "list" });
    const draft = res?.entries.find((x) => x.kind === "draft");
    if (!opened.current && !dirty.current && draft) await read(draft);
    opened.current = true;
  }
  let problem = "";
  try {
    validateLetter(expand(d, example(g.name, g.members, channel)));
  } catch (e) {
    problem = (e as Error).message;
  }
  function schedule() {
    try {
      void send({
        ...base,
        op: "schedule",
        plan: { due: parseDate(date, zone), period, zone },
      });
    } catch (e) {
      tell((e as Error).message);
    }
  }
  useEffect(() => {
    void open();
  }, []);
  return (
    <>
      <PageSelection.Provider value={{ name: part, show: showPart }}>
        <section
          onKeyDown={(e) => {
            if (
              !e.ctrlKey ||
              (e.target instanceof HTMLElement && e.target.closest(".raw15"))
            )
              return;
            if (["KeyZ", "KeyY"].includes(e.code)) {
              e.preventDefault();
              rewind(e.code === "KeyY" || e.shiftKey);
            }
          }}
          ref={dialog}
          className="studio15 inlineEditor"
          data-expanded={part === "Предпросмотр" || undefined}
        >
          <header>
            <button disabled={!past.current.length} onClick={() => rewind()}>
              Отменить
            </button>
            <button
              disabled={!future.current.length}
              onClick={() => rewind(true)}
            >
              Повторить
            </button>
            <nav className="composeNav">
              {["Сообщение", "Библиотека", "Опубликовано"].map((item, i) => (
                <button
                  key={item}
                  aria-pressed={i === pane}
                  onClick={() => openPane(i)}
                >
                  {item}
                </button>
              ))}
            </nav>
          </header>
          <main>
            <section
              className="edit15"
              onFocusCapture={(e) => {
                const el = e.target;
                if (
                  (el instanceof HTMLTextAreaElement &&
                    !el.closest(".raw15")) ||
                  (el instanceof HTMLInputElement &&
                    el.type === "text" &&
                    el.closest(".block15"))
                )
                  focused.current = el;
              }}
            >
              <div hidden={pane !== 0}>
                <div className="composeTarget">
                  <ValueRow title="Назначение" value={targets[target]}>
                    <button
                      type="button"
                      aria-pressed={target === "post"}
                      onClick={() => purpose("post")}
                    >
                      Сообщение
                    </button>
                    {["События сервера", "Ответы команд", "Ошибки команд"].map(
                      (name, i) => (
                        <Detail key={name} className="targetOptions24">
                          <summary>{name}</summary>
                          <p>
                            {
                              [
                                "Канал отправки задаётся в настройках модуля.",
                                "Когда показывать это сообщение?",
                                "Выберите причину отказа.",
                              ][i]
                            }
                          </p>
                          {(Object.keys(targets) as Target[])
                            .filter(
                              (t) =>
                                t !== "post" &&
                                visibleTarget(t) &&
                                (t === "denyBot" || t === "denyError"
                                  ? 2
                                  : t.startsWith("deny")
                                    ? 1
                                    : 0) === i,
                            )
                            .map((t) => (
                              <button
                                type="button"
                                key={t}
                                aria-pressed={target === t}
                                onClick={(e) => {
                                  purpose(t);
                                  e.currentTarget.closest("dialog")?.close();
                                }}
                              >
                                {targets[t]}
                              </button>
                            ))}
                        </Detail>
                      ),
                    )}
                    <Detail>
                      <summary>Привязать шаблон</summary>
                      <p>Текст события подставляется вместо {"{content}"}.</p>
                      {page.entries
                        .filter((x) => x.kind === "template")
                        .map((x) => (
                          <button
                            key={x.id}
                            onClick={async () => {
                              const before = target;
                              await read(x, true);
                              purpose(before);
                            }}
                          >
                            {x.name}
                          </button>
                        ))}
                      <p>
                        Проверьте назначение и нажмите «Применить» в редакторе.
                      </p>
                    </Detail>
                  </ValueRow>
                  <ValueRow
                    title="Канал отправки"
                    value={
                      g.modules.channels.find((c) => c.id === channel)?.name ??
                      "Выберите канал"
                    }
                  >
                    <label>
                      Канал отправки
                      <select
                        value={channel}
                        onChange={(e) => select(e.target.value)}
                      >
                        <option value="">Выберите канал</option>
                        {g.modules.channels.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </ValueRow>
                </div>
                {target !== "post" && (
                  <p>
                    {target === "level"
                      ? "Выберите канал для повышения уровня."
                      : "Отправку и канал определяет модуль. Включите его в настройках."}{" "}
                    Вставьте {"{content}"} для текста события. Чтобы вернуть
                    обычный вид, удалите привязку в библиотеке.
                  </p>
                )}
              </div>
              <div hidden={pane !== 1} className="library15">
                <div className="tools15">
                  {starters.map(
                    ([text, t], i) =>
                      visibleTarget(t) && (
                        <button
                          key={i}
                          onClick={() => {
                            update(starter(i));
                            purpose(t);
                            title(text);
                            setEditing("");
                            setTemplate("");
                          }}
                        >
                          {text}
                        </button>
                      ),
                  )}
                </div>
                <Detail>
                  <summary>Сохранить в библиотеку</summary>
                  <div className="pair15">
                    <label>
                      Название
                      <input
                        value={name}
                        onChange={(e) => title(e.target.value)}
                      />
                    </label>
                    <label>
                      Папка
                      <input
                        value={folder}
                        onChange={(e) => group(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="tools15">
                    <button
                      data-save=""
                      disabled={busy}
                      onClick={() => send({ ...base, op: "template" })}
                    >
                      Сохранить новым
                    </button>
                    {template && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          send({ ...base, op: "template", id: template })
                        }
                      >
                        Обновить шаблон
                      </button>
                    )}
                  </div>
                </Detail>
                <div className="tools15">
                  <Detail>
                    <summary>Экспорт JSON</summary>
                    <button
                      disabled={busy}
                      onClick={() => send({ ...base, op: "export" })}
                    >
                      Экспорт JSON
                    </button>
                  </Detail>
                  <Detail>
                    <summary>Импорт JSON</summary>
                    <label>
                      Импорт JSON
                      <input
                        type="file"
                        accept=".json"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (!f) return;
                          try {
                            if (f.size > 15000000) throw Error();
                            update(checkShape(JSON.parse(await f.text())));
                            title(f.name.replace(/\.json$/i, ""));
                            select("");
                            setEditing("");
                            setTemplate("");
                            tell(
                              "Выберите канал и проверьте сопоставление ролей.",
                            );
                          } catch {
                            void inform("badJson");
                            tell("Нужен JSON конструктора размером до 15 МБ.");
                          }
                        }}
                      />
                    </label>
                  </Detail>
                </div>
                <ValueRow
                  title="Поиск в библиотеке"
                  value={query || "Все записи"}
                >
                  <input
                    type="search"
                    placeholder="Поиск по названию или папке"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                </ValueRow>
                {page.entries
                  .filter(
                    (x) =>
                      ["template", "draft", "binding"].includes(x.kind) &&
                      (x.kind !== "binding" || visibleTarget(x.id)) &&
                      (x.name + " " + x.folder)
                        .toLowerCase()
                        .includes(query.toLowerCase()),
                  )
                  .map((x) => (
                    <Detail key={x.id + x.kind} caption="Действия с записью">
                      <summary>{x.name || "Без названия"}</summary>
                      <div className="tools15" key={x.id + x.kind}>
                        <button disabled={busy} onClick={() => read(x)}>
                          {x.kind === "draft"
                            ? "Черновик"
                            : x.kind === "binding"
                              ? "Модуль"
                              : x.folder}{" "}
                          · {x.name || "Без названия"}
                        </button>
                        {x.kind === "template" && (
                          <>
                            <button
                              onClick={() =>
                                send({ op: "favorite", id: x.id, kind: x.kind })
                              }
                            >
                              {x.favorite ? "★" : "☆"}
                            </button>
                            <button onClick={() => read(x, true)}>
                              Дублировать
                            </button>
                          </>
                        )}
                        <button
                          onClick={async () =>
                            (await confirmAction(
                              x.kind === "binding" ? "unbind" : "entry",
                            )) &&
                            send({ op: "remove", id: x.id, kind: x.kind }).then(
                              (res) => {
                                if (res && x.kind === "draft") {
                                  dirty.current = false;
                                  status("");
                                }
                              },
                            )
                          }
                        >
                          Удалить
                        </button>
                      </div>
                    </Detail>
                  ))}
              </div>
              <div hidden={pane !== 0}>
                {roleIds(d)
                  .filter((id) => !g.modules.roles.some((r) => r.id === id))
                  .map((id) => (
                    <Detail key={id}>
                      <summary>Заменить роль</summary>
                      <label key={id}>
                        Заменить недоступную роль
                        <select
                          value=""
                          onChange={(e) =>
                            update(swapRole(d, id, e.target.value))
                          }
                        >
                          <option value="">Выберите новую роль</option>
                          {g.modules.roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </Detail>
                  ))}
              </div>
              <div hidden={pane !== 2}>
                {!page.entries.some((x) => x.kind === "sent") && (
                  <button onClick={() => inform("emptyPosts")}>
                    Записей нет
                  </button>
                )}
                {page.entries
                  .filter((x) => x.kind === "sent")
                  .map((x) => (
                    <Detail key={x.id} caption="Управление публикацией">
                      <summary>{x.name || "Сообщение"}</summary>
                      <div className="publicationInfo">
                        <b>{x.name}</b> ·{" "}
                        {g.modules.channels.find((r) => r.id === x.channel)
                          ?.name ?? "Недоступный канал"}{" "}
                        · {new Date(x.updated).toLocaleString("ru")}
                        <div className="tools15">
                          <button
                            onClick={async () => {
                              if (await confirmAction("editPost", x.name))
                                await read(x);
                            }}
                          >
                            Изменить
                          </button>
                          <button onClick={() => read(x, true)}>
                            Копия или шаблон
                          </button>
                          <button
                            onClick={async () =>
                              (await confirmAction("jumpPost")) &&
                              send({ op: "jump", kind: "sent", id: x.id })
                            }
                          >
                            Открыть в Discord
                          </button>
                          <button
                            disabled={busy}
                            onClick={async () => {
                              if (
                                (await confirmAction("post")) &&
                                (await send({
                                  op: "remove",
                                  kind: "sent",
                                  id: x.id,
                                })) &&
                                editing === x.id
                              )
                                setEditing("");
                            }}
                          >
                            Удалить
                          </button>
                        </div>
                      </div>
                    </Detail>
                  ))}
              </div>
              <div hidden={pane !== 0}>
                <h2>Сообщение</h2>
                <Detail>
                  <summary>История правок</summary>
                  <button
                    disabled={!future.current.length}
                    onClick={() => rewind(true)}
                  >
                    Повторить изменение
                  </button>
                  {[...past.current].reverse().map((doc, i) => (
                    <button type="button" key={i} onClick={() => update(doc)}>
                      {i + 1} ·{" "}
                      {doc.content.slice(0, 60) ||
                        "Блоков Embed · " + doc.cards.length}
                    </button>
                  ))}
                </Detail>
                <div className="composeText">
                  <Toolbar
                    emojis={page.emojis}
                    vars={keys(target)}
                    write={(a, b) =>
                      insert(
                        focused.current?.isConnected
                          ? focused.current
                          : (dialog.current?.querySelector<HTMLTextAreaElement>(
                              "#main15",
                            ) ?? null),
                        a,
                        b,
                      )
                    }
                  />
                  <label>
                    <span>{d.content.length} / 2000</span>
                    <textarea
                      rows={4}
                      id="main15"
                      aria-label="Текст сообщения"
                      placeholder="Напишите сообщение для канала…"
                      value={d.content}
                      onChange={(e) =>
                        update({ ...d, content: e.target.value })
                      }
                    />
                  </label>
                </div>
                <Cards d={d} update={update} />
                <Images
                  d={d}
                  update={update}
                  page={page}
                  tell={tell}
                  send={send}
                />
                <Buttons d={d} g={g} update={update} />
                <Detail
                  onEnter={() => raw(JSON.stringify(d, null, 2))}
                  className="raw15"
                  pageName="Редактор JSON"
                  onToggle={(e) => {
                    if (e.currentTarget.open) raw(JSON.stringify(d, null, 2));
                  }}
                >
                  <summary>Редактировать JSON</summary>
                  <textarea
                    rows={12}
                    value={json}
                    onChange={(e) => raw(e.target.value)}
                  />
                  <button
                    onClick={() => {
                      try {
                        update(checkShape(JSON.parse(json)));
                        tell("JSON применён");
                      } catch {
                        void inform("badJson");
                        tell("Проверьте структуру JSON.");
                      }
                    }}
                  >
                    Применить JSON
                  </button>
                  <button onClick={() => raw(JSON.stringify(d, null, 2))}>
                    Обновить из редактора
                  </button>
                </Detail>
                {showPublications && target === "post" && (
                  <Detail>
                    <summary>Запланировать публикацию</summary>
                    <label>
                      Дата и время
                      <input
                        type="datetime-local"
                        value={date}
                        onChange={(e) => when(e.target.value)}
                      />
                    </label>
                    <label>
                      Часовой пояс
                      <input
                        value={zone}
                        onChange={(e) => timezone(e.target.value)}
                      />
                    </label>
                    <select
                      value={period}
                      onChange={(e) =>
                        repeat(e.target.value as Draft["period"])
                      }
                    >
                      <option value="once">Один раз</option>
                      <option value="hour">Каждый час</option>
                      <option value="day">Ежедневно</option>
                      <option value="week">Еженедельно</option>
                    </select>
                    <button
                      disabled={!date || !channel || busy || !!problem}
                      onClick={schedule}
                    >
                      В очередь публикаций
                    </button>
                  </Detail>
                )}
              </div>
            </section>
            <section className="preview15">
              <div className="tools15">
                {part === "Предпросмотр" ? (
                  <button
                    type="button"
                    data-return
                    className="back24"
                    onClick={() => showPart("")}
                  >
                    ← Назад
                  </button>
                ) : (
                  <button
                    type="button"
                    data-inspect="Предпросмотр"
                    onClick={() => showPart("Предпросмотр")}
                  >
                    Предпросмотр
                  </button>
                )}
                <button aria-pressed={light} onClick={() => theme(!light)}>
                  Светлая тема
                </button>
                <button aria-pressed={mobile} onClick={() => phone(!mobile)}>
                  Телефон
                </button>
              </div>
              <div
                className={
                  (light ? "light15 " : "") + (mobile ? "mobile15" : "")
                }
              >
                <small>
                  Текст · {d.content.length}/2000 · Embed · {count(d)}/6000 ·
                  Переменные показаны на примере
                </small>
                {problem &&
                  (d.content || d.cards.length || d.attachments.length ? (
                    <p role="alert">{problem}</p>
                  ) : (
                    <p>Начните писать или добавьте вложение.</p>
                  ))}
                {/@everyone|@here|<@&/.test(d.content) && (
                  <p>Массовые упоминания в тексте отключены.</p>
                )}
                <Preview
                  g={g}
                  doc={expand(
                    d,
                    example(
                      g.name,
                      g.members,
                      g.modules.channels.find((c) => c.id === channel)?.name ??
                        "",
                    ),
                  )}
                  bot={bot}
                />
                {part === "Предпросмотр" &&
                  ["Светлая тема", "На телефоне"].map((t, i) => (
                    <Detail key={t}>
                      <summary>{t}</summary>
                      <div className={i ? "mobile15" : "light15"}>
                        <Preview
                          g={g}
                          doc={expand(
                            d,
                            example(
                              g.name,
                              g.members,
                              g.modules.channels.find((c) => c.id === channel)
                                ?.name ?? "",
                            ),
                          )}
                          bot={bot}
                        />
                      </div>
                    </Detail>
                  ))}
              </div>
              {target === "post" && (
                <Detail className="rowDetails">
                  <summary>Участник для примера</summary>
                  <Single
                    kind="Участники"
                    label="Участник для подстановки переменных"
                    value={member}
                    change={chooseMember}
                  />
                </Detail>
              )}
            </section>
          </main>
          <footer>
            <output role="status">{notice || saved}</output>
            {pane !== 0 ? (
              <button onClick={() => openPane(0)}>Вернуться к сообщению</button>
            ) : (
              <div className="tools15">
                <button
                  data-save=""
                  disabled={busy}
                  onClick={async () => {
                    if (await send({ ...base, folder: target, op: "draft" }))
                      tell("Черновик сохранён");
                  }}
                >
                  Сохранить черновик
                </button>
                {editing && (
                  <>
                    <button
                      disabled={busy || !channel}
                      onClick={() => send({ ...base, op: "edit", id: editing })}
                    >
                      Обновить оригинал
                    </button>
                    <button onClick={() => setEditing("")}>
                      Отвязать копию
                    </button>
                  </>
                )}
                {target !== "post" && (
                  <button
                    disabled={busy}
                    onClick={() => send({ ...base, op: "bind" })}
                  >
                    Применить · {targets[target]}
                  </button>
                )}
                <button
                  disabled={busy || !channel}
                  onClick={async () =>
                    (await confirmAction(
                      "test",
                      g.modules.channels.find((c) => c.id === channel)?.name,
                    )) && send({ ...base, op: "test" })
                  }
                >
                  Тест в канал
                </button>
                <button
                  className="primary"
                  disabled={busy || !channel}
                  onClick={async () =>
                    (await confirmAction(
                      "send",
                      g.modules.channels.find((c) => c.id === channel)?.name,
                    )) && send({ ...base, op: "send" })
                  }
                >
                  {editing ? "Отправить копию" : "Отправить"}
                </button>
              </div>
            )}
          </footer>
        </section>
      </PageSelection.Provider>
    </>
  );
}
