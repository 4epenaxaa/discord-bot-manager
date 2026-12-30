import { inform } from "./ask";
import { confirmAction } from "./ask";
import { Detail, ValueRow, PageSelection } from "./next/Detail";
import { JumpList } from "./next/Section";

import { useEffect, useState } from "react";
import {
  groups,
  categories,
  kinds,
  type BackupPage,
  type Request,
  type Options,
} from "../shared/backup";
import "./backups.css";
function Schedule({
  projects,
  data,
  run,
}: {
  data: BackupPage;
  projects: Profile[];
  run: (t: Request) => unknown;
}) {
  const [p, set] = useState(data.policy);
  return (
    <div>
      <h3>Автокопирование · {data.policy.status}</h3>
      <p>
        Последняя копия {date(data.policy.last)} · Следующая{" "}
        {date(data.policy.next)}
      </p>
      <label>
        <input
          type="checkbox"
          checked={p.start}
          onChange={(e) => set({ ...p, start: e.target.checked })}
        />
        При запуске
      </label>
      <label>
        <input
          type="checkbox"
          checked={p.exit}
          onChange={(e) => set({ ...p, exit: e.target.checked })}
        />
        При выходе через трей
      </label>
      <Detail caption="Периодичность">
        <summary>
          Периодичность
          <span className="rowValue24">
            {p.interval ? p.interval + " мин" : "Выключено"}
          </span>
        </summary>
        <select
          value={p.interval}
          onChange={(e) => set({ ...p, interval: +e.target.value })}
        >
          {[0, 60, 360, 720, 1440, 10080].map((n, i) => (
            <option key={n} value={n}>
              {
                [
                  "Отключено",
                  "Каждый час",
                  "Каждые 6 часов",
                  "Каждые 12 часов",
                  "Каждый день",
                  "Каждую неделю",
                ][i]
              }
            </option>
          ))}
          <option
            value={
              ![0, 60, 360, 720, 1440, 10080].includes(p.interval)
                ? p.interval
                : 30
            }
          >
            Свой интервал
          </option>
        </select>
      </Detail>
      <Detail>
        <summary>Хранение автокопий</summary>
        {(["interval", "keep", "days", "mb"] as const).map((k, i) => (
          <label key={k}>
            {["Интервал, минут", "Количество", "Срок, дней", "Объём, МБ"][i]}
            <input
              type="number"
              min={i ? 1 : 0}
              value={p[k]}
              onChange={(e) => set({ ...p, [k]: +e.target.value })}
            />
          </label>
        ))}
        {p.interval > 0 && p.interval % 1440 === 0 && (
          <label>
            Время
            <input
              type="time"
              value={new Date(p.minutes * 60000).toISOString().slice(11, 16)}
              onChange={(e) =>
                set({ ...p, minutes: e.target.valueAsNumber / 60000 || 0 })
              }
            />
          </label>
        )}
        <p>
          Очистка касается только автоматических копий. Последняя и закреплённые
          сохраняются.
        </p>
      </Detail>
      <Detail>
        <summary>Копирование на VPS</summary>
        <label>
          Дополнительно отправлять автокопию одного профиля на его VPS через
          SSH-агент. На диске VPS копия хранится без пароля.
          <select
            value={p.mirror || 0}
            onChange={(e) => set({ ...p, mirror: +e.target.value })}
          >
            <option value={0}>Не отправлять</option>
            {projects.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
      </Detail>
      <Detail>
        <summary>Дополнительные папки</summary>
        {data.policy.folders.map((f, index) => (
          <p key={f}>
            {f}
            <button onClick={() => run({ op: "removeFolder", index })}>
              Отключить
            </button>
          </p>
        ))}
        <button onClick={() => run({ op: "addFolder" })}>
          Добавить папку для автокопий
        </button>
      </Detail>
      <button
        data-save=""
        className="primary"
        onClick={() => run({ op: "policy", policy: p })}
      >
        Сохранить расписание
      </button>
    </div>
  );
}
function SummaryView({ s }: { s: import("../shared/backup").Summary }) {
  return (
    <div>
      <p>
        Версия {s.version} · {date(s.at)} ·{" "}
        {s.tokens ? "Есть токены" : "Без токенов"}
      </p>
      <p>
        {s.projects.map((p) => p.name).join(", ")} ·{" "}
        {s.groups.map((g) => categories[g]).join(", ")}
      </p>
      <p>
        Будет добавлено {s.add} · заменено {s.replace} · пропущено {s.skip} ·
        удалено {s.remove}
      </p>
      <p>
        {Object.entries({
          guilds: "Серверы",
          users: "Участники",
          journal: "Аудит",
          music_lists: "Плейлисты",
          studio: "Студия",
          people: "Роли и участники",
          leases: "Временные роли",
          scores: "Уровни",
          cases_log: "Наказания",
        })
          .map(([k, v]) => v + " " + (s.counts[k] || 0))
          .join(" · ")}
      </p>
    </div>
  );
}
type Profile = { id: number; name: string };
const date = (n: number) => (n ? new Date(n).toLocaleString("ru") : "—"),
  size = (n: number) => (n / 1048576).toFixed(2) + " МБ";
export function Backups({ projects }: { projects: Profile[] }) {
  const [transfer, protect] = useState(""),
    [archive, ready] = useState(""),
    [pw, setPw] = useState("");
  const [remoteId, previewRemote] = useState("");
  const [host, choose] = useState(0),
    [ssh, key] = useState("");
  const [restore, showRestore] = useState("");
  const [tab, go] = useState(-1);
  const titles = [
    "Создание копии",
    "Автокопирование",
    "Перенос на другой ПК",
    "Архивы на VPS",
  ];
  const [data, set] = useState<BackupPage>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [password, pass] = useState(""),
    [tokens, include] = useState(false),
    [title, name] = useState(""),
    [query, search] = useState(""),
    [day, filter] = useState(""),
    [sort, order] = useState("at"),
    [selected, select] = useState(""),
    [opts, setOptions] = useState<Options>({
      groups,
      project: 0,
      mode: "merge",
      conflict: "keep",
      name: "",
    });
  function change(next: Options) {
    setOptions(next);
    set((prev) => (prev?.preview ? { ...prev, preview: undefined } : prev));
  }
  async function run(t: Request) {
    wait(true);
    fail("");
    try {
      const result = await window.manager.backup(t);
      if (
        t.op === "latest" &&
        result.items.length &&
        result.message?.startsWith("Последняя доступная")
      ) {
        select(result.items[0].id);
        search("");
        filter("");
        pass("");
        change({ ...opts, project: 0, groups });
      }
      if (restore && !result.items.some((item) => item.id === selected))
        showRestore("");
      if (t.op === "create")
        void inform(
          t.title === "Перенос на другой ПК" ? "transferReady" : "archive",
        );
      if (t.op === "remote" && t.action === "create") void inform("remote");
      set(result);
      return result;
    } catch (e) {
      if (t.op === "preview") void inform("archiveBad");
      fail((e as Error).message.split("Error: ").pop()!);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void run({ op: "list" });
  }, []);
  if (!data) return <p>{error || "Загрузка…"}</p>;
  const overview = tab < 0 || data.emergency;
  const remote = data.remote;
  const send = (action: import("../shared/backup").RemoteOp, id = "") =>
    run({
      op: "remote",
      action,
      project: host,
      id,
      password,
      login: ssh ? { method: "password", password: ssh } : undefined,
      ticket: remote?.preview?.ticket,
    });
  const preview = data.preview;
  const list = data.items
    .filter(
      (m) =>
        [m.title, m.description, ...m.profiles]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()) &&
        (!day || new Date(m.at).toLocaleDateString("sv-SE") === day),
    )
    .sort(
      (a, b) =>
        Number(b.pin) - Number(a.pin) ||
        (sort === "size" ? b.size - a.size : b.at - a.at),
    );
  const pick = (profiles: Profile[]) => (
    <>
      <ValueRow
        title="Состав профилей"
        value={
          profiles.find((p) => p.id === opts.project)?.name ?? "Все профили"
        }
      >
        <select
          value={opts.project}
          onChange={(e) => change({ ...opts, project: +e.target.value })}
        >
          <option value={0}>Все профили</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </ValueRow>
      <Detail>
        <summary>Разделы копии · {opts.groups.length}</summary>
        <button
          onClick={() =>
            change({
              ...opts,
              groups: opts.groups.length === groups.length ? [] : groups,
            })
          }
        >
          Выбрать всё / снять
        </button>
        {groups.map((g) => (
          <label key={g}>
            <input
              type="checkbox"
              checked={opts.groups.includes(g)}
              onChange={(e) =>
                change({
                  ...opts,
                  groups: e.target.checked
                    ? [...opts.groups, g]
                    : opts.groups.filter((x) => x !== g),
                })
              }
            />
            {categories[g]}
          </label>
        ))}
      </Detail>
    </>
  );
  return (
    <div className="copyLayout24">
      <fieldset className="backups" disabled={busy}>
        <div hidden={!overview}>
          <h2>Резервные копии</h2>
          <div className="backupOverview">
            <div>
              База данных<strong>{size(data.size)}</strong>
            </div>
            <div>
              Всего копий<strong>{data.items.length}</strong>
            </div>
            <div>
              Размер архивов
              <strong>
                {size(data.items.reduce((s, x) => s + x.size, 0))}
              </strong>
            </div>
          </div>
          <Detail className="storageLocation">
            <summary>Папка с копиями</summary>
            <code>{data.home}</code>
          </Detail>
        </div>
        <div role="status">{busy ? "Выполняется…" : error || data.message}</div>
        {data.emergency && (
          <p>
            <button onClick={() => inform("emergency")}>Аварийный режим</button>{" "}
            При восстановлении исходная база сохранится рядом с новой с
            расширением .damaged. Приложение перезапустится.
          </p>
        )}
        <div className="backupActions" hidden={!overview}>
          {!data.emergency && (
            <button className="primary" data-copy="0" onClick={() => go(0)}>
              Создать копию
            </button>
          )}
          <button onClick={() => run({ op: "latest" })}>
            Найти последнюю без пароля
          </button>
          <button onClick={() => run({ op: "logs" })}>Диагностика</button>
          <Detail>
            <summary>Импорт файла</summary>
            <button onClick={() => run({ op: "import" })}>Импорт файла</button>
          </Detail>
          <button onClick={() => run({ op: "checkDb" })}>Проверить базу</button>
        </div>
        {!data.emergency && (
          <>
            <section hidden={overview} className="modulePage backupTools">
              <button data-copies className="back24" onClick={() => go(-1)}>
                ← Копии
              </button>
              <h2>{titles[tab]}</h2>
              <div hidden={tab !== 2}>
                <p>
                  1. На этом ПК создайте зашифрованную копию всех профилей с
                  токенами Discord. Пароли SSH, ключи и доступ к подпискам не
                  переносятся. Запомните пароль архива.
                </p>
                <Detail>
                  <summary>Подготовить перенос</summary>
                  <input
                    type="password"
                    placeholder="Пароль от 8 символов"
                    value={transfer}
                    onChange={(e) => protect(e.target.value)}
                  />
                  <button
                    disabled={transfer.trim().length < 8}
                    onClick={async () => {
                      const r = await run({
                        op: "create",
                        groups,
                        project: 0,
                        password: transfer,
                        tokens: true,
                        title: "Перенос на другой ПК",
                      });
                      if (r) {
                        ready(r.items[0].id);
                        protect("");
                      }
                    }}
                  >
                    Подготовить перенос
                  </button>
                </Detail>
                <p>
                  2. Сохраните файл на другом носителе и остановите исходного
                  бота.
                </p>
                <button
                  data-save=""
                  disabled={!archive}
                  onClick={() => run({ op: "export", id: archive })}
                >
                  Сохранить файл переноса
                </button>
                <p>
                  3. На новом ПК импортируйте файл. Откройте архив, введите
                  пароль, выберите «Восстановление» и проверьте предпросмотр.
                  После восстановления запустите только один экземпляр бота.
                </p>
                <button onClick={() => run({ op: "import" })}>
                  Импорт на этом ПК
                </button>
              </div>
              <div hidden={tab !== 0}>
                {pick(projects)}
                <div className="archiveFields">
                  <label>
                    Название копии
                    <input
                      placeholder="Например, перед обновлением"
                      value={title}
                      onChange={(e) => name(e.target.value)}
                    />
                  </label>
                </div>
                <ValueRow
                  title="Защита архива"
                  value={pw ? "С паролем" : "Без пароля"}
                >
                  <label>
                    Пароль архива
                    <input
                      type="password"
                      placeholder="Пароль по желанию"
                      value={pw}
                      onChange={(e) => setPw(e.target.value)}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={tokens}
                      onChange={(e) => include(e.target.checked)}
                    />
                    Включить токены Discord · нужен пароль от 8 символов
                  </label>
                </ValueRow>
                <button
                  className="primary"
                  onClick={async () => {
                    if (
                      await run({
                        op: "create",
                        ...opts,
                        password: pw,
                        title,
                        tokens,
                      })
                    ) {
                      setPw("");
                      include(false);
                    }
                  }}
                >
                  Создать
                </button>
              </div>
              <div hidden={tab !== 3}>
                <p>
                  Обновите службу до 0.19.10. Для просмотра восстановления и
                  записи остановите службу. Передача на VPS сохраняет копию без
                  шифрования на диске сервера.
                </p>
                <Detail>
                  <summary>Доступ к архивам VPS</summary>
                  <select
                    value={host}
                    onChange={(e) => {
                      choose(+e.target.value);
                      key("");
                      set({ ...data, remote: undefined });
                    }}
                  >
                    <option value={0}>Выберите профиль</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="password"
                    placeholder="Пароль SSH или пусто для агента"
                    value={ssh}
                    onChange={(e) => key(e.target.value)}
                  />
                  <button disabled={!host} onClick={() => send("list")}>
                    Проверить VPS
                  </button>
                </Detail>
                {remote && (
                  <>
                    <p>Свободно {size(remote.free)}</p>
                    <button onClick={() => send("create")}>
                      Создать на VPS
                    </button>
                    <button
                      onClick={() => send(remote.auto ? "disable" : "enable")}
                    >
                      {remote.auto ? "Выключить" : "Включить"} ежедневные копии
                    </button>
                    {remote.files.map((f) => (
                      <p key={f.id}>
                        {date(f.at)} · {size(f.size)}
                        <button onClick={() => send("download", f.id)}>
                          Скачать
                        </button>
                        <button
                          onClick={() => {
                            previewRemote(f.id);
                            send("preview", f.id);
                          }}
                        >
                          Предпросмотр
                        </button>
                        {remote.preview && remoteId === f.id && (
                          <button
                            onClick={async () => {
                              if (await confirmAction("replace"))
                                send("restore", f.id);
                            }}
                          >
                            Восстановить на VPS
                          </button>
                        )}
                      </p>
                    ))}
                    {remote.preview && (
                      <Detail>
                        <summary>Восстановление на VPS</summary>
                        <SummaryView s={remote.preview} />
                      </Detail>
                    )}
                  </>
                )}
              </div>
              <div hidden={tab !== 1}>
                <Schedule projects={projects} data={data} run={run} />
              </div>
            </section>
          </>
        )}
        <div hidden={!overview}>
          <div hidden={!!restore} className="archiveHeading">
            <h3>Архивы · {list.length}</h3>
            <Detail>
              <summary>Поиск архивов</summary>
              <input
                placeholder="Поиск по названию или профилю"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <input
                aria-label="Дата архива"
                type="date"
                value={day}
                onChange={(e) => filter(e.target.value)}
              />
              <select
                aria-label="Сортировка архивов"
                value={sort}
                onChange={(e) => order(e.target.value)}
              >
                <option value="at">Сначала новые</option>
                <option value="size">По размеру</option>
              </select>
            </Detail>
          </div>
          {!list.length && (
            <p>
              {data.items.length ? (
                "По этим условиям ничего не найдено."
              ) : (
                <button onClick={() => inform("noArchives")}>
                  Архивов нет
                </button>
              )}
            </p>
          )}
          <PageSelection.Provider value={{ name: restore, show: showRestore }}>
            {list
              .filter((m) => !restore || m.id === selected)
              .map((m) => (
                <details
                  key={m.id}
                  open={selected === m.id}
                  onToggle={(e) => {
                    if (e.currentTarget.open && selected !== m.id) {
                      select(m.id);
                      set({ ...data, preview: undefined });
                      pass("");
                      change({ ...opts, project: 0, groups });
                    }
                  }}
                >
                  <summary
                    onClick={(e) => {
                      if (restore) e.preventDefault();
                    }}
                  >
                    {m.pin ? "★ " : ""}
                    {m.title} {m.encrypted ? "🔒" : ""}
                    <small>
                      {date(m.at)} · {kinds[m.kind]} · {size(m.size)} ·{" "}
                      {m.error ||
                        (m.checked
                          ? "Проверено " + date(m.checked)
                          : "Не проверено")}
                    </small>
                  </summary>
                  {selected === m.id && (
                    <>
                      <div hidden={!!restore}>
                        <p>{m.profiles.join(", ")}</p>
                        {m.kind === "upgrade" && (
                          <Detail>
                            <summary>Перед обновлением</summary>
                            <p>
                              {m.title} · {date(m.at)} · {size(m.size)}
                            </p>
                            <p>
                              Эта копия создана перед обновлением базы. Чтобы
                              вернуть данные, откройте восстановление и
                              проверьте предпросмотр.
                            </p>
                          </Detail>
                        )}
                        <Detail>
                          <summary>Сведения об архиве</summary>
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const f = new FormData(e.currentTarget);
                              run({
                                op: "edit",
                                id: m.id,
                                title: String(f.get("title")),
                                description: String(f.get("desc")),
                                pin: f.has("pin"),
                              });
                            }}
                          >
                            <input name="title" defaultValue={m.title} />
                            <input
                              name="desc"
                              placeholder="Описание"
                              defaultValue={m.description}
                            />
                            <label>
                              <input
                                type="checkbox"
                                name="pin"
                                defaultChecked={m.pin}
                              />
                              Закрепить
                            </label>
                            <button data-save="">Сохранить</button>
                          </form>
                        </Detail>
                        {m.encrypted && (
                          <input
                            type="password"
                            placeholder="Пароль архива"
                            value={password}
                            onChange={(e) => pass(e.target.value)}
                          />
                        )}
                        <Detail>
                          <summary>Проверить архив</summary>
                          <button
                            onClick={() =>
                              run({ op: "verify", id: m.id, password })
                            }
                          >
                            Проверить
                          </button>
                        </Detail>
                        {host > 0 && (
                          <button
                            onClick={async () => {
                              if (await confirmAction("transfer", m.title))
                                send("upload", m.id);
                            }}
                          >
                            На VPS
                          </button>
                        )}
                        <Detail>
                          <summary>Действия с файлом</summary>
                          <button
                            onClick={() => run({ op: "export", id: m.id })}
                          >
                            Экспорт
                          </button>
                          <button
                            onClick={() => run({ op: "duplicate", id: m.id })}
                          >
                            Дублировать
                          </button>
                          <button onClick={() => run({ op: "open", id: m.id })}>
                            В папке
                          </button>
                          <button
                            disabled={m.pin}
                            onClick={async () => {
                              if (await confirmAction("remove", m.title))
                                run({ op: "delete", id: m.id });
                            }}
                          >
                            Удалить
                          </button>
                        </Detail>
                      </div>
                      <Detail pageName="Восстановление">
                        <summary>Восстановление</summary>
                        <p>
                          Подключения SSH из архива не переносятся. На новом ПК
                          заново проверьте адрес и отпечаток ключа VPS. При
                          полной замене сохраняются локальные подключения для
                          тех же ботов.
                        </p>
                        <Detail>
                          <summary>Режим восстановления</summary>
                          <select
                            data-restore-mode
                            value={opts.mode}
                            onChange={(e) =>
                              change({
                                ...opts,
                                mode: e.target.value as Options["mode"],
                              })
                            }
                          >
                            <option value="merge">Объединить</option>
                            <option value="replace">Заменить</option>
                            <option value="new">Новый профиль</option>
                          </select>
                        </Detail>
                        {opts.mode === "new" && (
                          <Detail>
                            <summary>В новый профиль</summary>
                            <label>
                              Имя
                              <input
                                value={opts.name}
                                onChange={(e) =>
                                  change({ ...opts, name: e.target.value })
                                }
                              />
                              Повторная привязка одного бота пропускается.
                            </label>
                          </Detail>
                        )}
                        {opts.mode === "merge" && (
                          <Detail>
                            <summary>Совпадающие записи</summary>
                            <select
                              value={opts.conflict}
                              onChange={(e) =>
                                change({
                                  ...opts,
                                  conflict: e.target
                                    .value as Options["conflict"],
                                })
                              }
                            >
                              <option value="keep">Сохранить текущие</option>
                              <option value="take">Взять из архива</option>
                              <option value="skip">
                                Пропустить совпадения
                              </option>
                            </select>
                          </Detail>
                        )}
                        {opts.mode === "replace" && (
                          <Detail>
                            <summary>Полная замена</summary>
                            <p>
                              Полная замена удалит текущие профили, включая
                              отсутствующие в архиве. Для восстановления токенов
                              на другом ПК нужна зашифрованная копия с токенами.
                            </p>
                            <p>
                              Перед продолжением проверьте список удаляемых
                              записей в предпросмотре.
                            </p>
                          </Detail>
                        )}
                        {preview && pick(preview.projects)}
                        <button
                          data-restore-preview
                          onClick={() =>
                            run({
                              op: "preview",
                              options: opts,
                              password,
                              id: m.id,
                            })
                          }
                        >
                          Предпросмотр
                        </button>
                        {preview && (
                          <>
                            <Detail>
                              <summary>
                                {opts.mode === "replace"
                                  ? "Предпросмотр замены"
                                  : "Предпросмотр восстановления"}
                              </summary>
                              <SummaryView s={preview} />
                            </Detail>
                            <p>
                              Будет заменено {preview.replace} · удалено{" "}
                              {preview.remove}
                            </p>
                            <p>
                              Перед записью сохраним текущие данные без токенов.
                              После изменения параметров повторите просмотр.
                            </p>
                            <button
                              className="primary"
                              onClick={async () => {
                                if (
                                  (await confirmAction("restore", m.title)) &&
                                  (await run({
                                    op: "restore",
                                    options: opts,
                                    id: m.id,
                                    password,
                                    ticket: preview.ticket,
                                  }))
                                ) {
                                  await inform("recovery");
                                  location.reload();
                                }
                              }}
                            >
                              Восстановить
                            </button>
                          </>
                        )}
                      </Detail>
                    </>
                  )}
                </details>
              ))}
          </PageSelection.Provider>
        </div>
      </fieldset>
      {!data.emergency && (
        <JumpList
          links={[-1, 0, 1, 2, 3]
            .filter((i) => i !== tab)
            .map((i) => [
              titles[i] ?? "Копии",
              () => {
                if (!busy) {
                  showRestore("");
                  go(i);
                }
              },
            ])}
          title="Проверка данных"
          tip="Откройте архив и выберите восстановление, чтобы просмотреть изменения до записи."
        />
      )}
    </div>
  );
}
