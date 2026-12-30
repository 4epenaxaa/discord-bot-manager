import type { Policy, UpdateState } from "../shared/github";
import { version } from "../shared/backup";
import { inform } from "./ask";
import { confirmAction } from "./ask";
import { Detail } from "./next/Detail";
import { useEffect, useState } from "react";
import { Settings2, Power, HardDrive } from "lucide-react";
import type { Preferences } from "../shared/desktop";
import type { Project } from "../shared/api";
export function Settings({
  projects,
  guide,
}: {
  projects: Project[];
  guide: () => void;
}) {
  const [p, set] = useState<Preferences>(),
    [message, tell] = useState(""),
    [busy, lock] = useState(false);
  const [updates, state] = useState<UpdateState>(),
    [draft, change] = useState<Policy>();
  async function sync(
    action: "check" | "download" | "install" | "cancel" | "state",
  ) {
    try {
      state(await window.manager.bot.github(action));
    } catch {
      tell("Служба обновлений недоступна.");
    }
  }
  useEffect(() => {
    if (!window.manager.bot?.github) return;
    void sync("state");
    const timer = setInterval(() => void sync("state"), 1500);
    return () => clearInterval(timer);
  }, []);
  const options = draft ?? updates?.policy;
  async function run(op: "get" | "save" | "clear") {
    lock(true);
    try {
      if (op === "save" && draft) {
        const result = await window.manager.bot.github("save", draft);
        state(result);
        if (result.busy || !result.message.includes("сохранены")) {
          tell(result.busy ? "Дождитесь окончания загрузки." : result.message);
          return;
        }
        change(undefined);
      }
      const result = await window.manager.desktop(op, p);
      if (op !== "clear") set(result);
      if (op !== "get") void inform(op === "clear" ? "cacheDone" : "settings");
      tell(
        op === "get"
          ? ""
          : op === "clear"
            ? "Кеш браузера очищен."
            : "Настройки сохранены.",
      );
    } catch {
      if (op !== "get") void inform("denied");
      tell(
        "Не удалось выполнить операцию. Проверьте доступ к настройкам Windows.",
      );
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    void run("get");
  }, []);
  return (
    <>
      <h1>Приложение</h1>
      <p>Настройки этого компьютера действуют для всех проектов.</p>
      <fieldset disabled={busy} className="settings20 localSettings">
        {p && (
          <>
            <section className="windowPrefs">
              <div className="dashHeading">
                <Settings2 />
                <h2>Запуск и окно</h2>
              </div>
              {(
                [
                  ["login", "Запускать вместе с Windows"],
                  ["hidden", "Запускать свёрнутым в трей"],
                  ["tray", "При закрытии окна оставлять ботов в трее"],
                  ["notifications", "Уведомлять об ошибках подключения"],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="check">
                  <input
                    type="checkbox"
                    checked={p[k]}
                    onChange={(e) => set({ ...p, [k]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
            </section>
            <section>
              <button className="openGuide29" type="button" onClick={guide}>
                Открыть мастер настройки бота
              </button>
              <Detail>
                <summary>Как пользоваться приложением</summary>
                <h3>Проекты и серверы</h3>
                <p>
                  Один проект управляет одним ботом. Переключайте проекты вверху
                  слева. Если бот добавлен на несколько серверов, выберите
                  нужный в баннере раздела.
                </p>
                <h3>Настройки и поиск</h3>
                <p>
                  Нажмите Ctrl + K и введите название функции. Для изменения
                  правил сервера нажмите «Сохранить» в нужном разделе.
                </p>
                <h3>Запуск</h3>
                <p>
                  Управление локальным ботом находится в «Обзоре». Для работы
                  после закрытия окна включите сворачивание в трей. Если бот
                  работает на VPS, используйте «Личный VPS» для перезапуска и
                  переноса на ПК.
                </p>
                <h3>Копии и диагностика</h3>
                <p>
                  Перед большими изменениями откройте «Копии» и создайте архив.
                  Если бот не отвечает, откройте «Диагностику» в боковом меню и
                  проверьте соединение и права.
                </p>
              </Detail>
              <Detail>
                <summary>
                  <Power size={17} />
                  Автозапуск ботов
                </summary>
                <p>
                  При открытии приложения. Профили, закреплённые за VPS,
                  пропускаются.
                </p>
                {projects.filter((x) => x.botName).length === 0 && (
                  <p>Сначала подключите бота.</p>
                )}
                {projects
                  .filter((x) => x.botName)
                  .map((x) => (
                    <label key={x.id} className="check">
                      <input
                        type="checkbox"
                        checked={p.start.includes(x.id)}
                        onChange={(e) =>
                          set({
                            ...p,
                            start: e.target.checked
                              ? [...p.start, x.id]
                              : p.start.filter((id) => id !== x.id),
                          })
                        }
                      />
                      {x.name} · {x.botName}
                    </label>
                  ))}
              </Detail>
            </section>
            <section>
              <div className="dashHeading">
                <HardDrive />
                <h2>Журнал и кеш</h2>
              </div>
              <Detail>
                <summary>Журнал сеанса</summary>
                <label>
                  Записей в журнале сеанса
                  <select
                    value={p.logs}
                    onChange={(e) =>
                      set({ ...p, logs: Number(e.target.value) })
                    }
                  >
                    {[20, 40, 100, 250].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
              </Detail>
              <button
                onClick={async () => {
                  if (await confirmAction("cache")) await run("clear");
                }}
              >
                Очистить кеш браузера
              </button>
            </section>
            <section style={{ gridColumn: "1 / -1" }}>
              <h2>Обновление приложения · {version}</h2>
              {updates && options && (
                <div style={{ display: "grid", gap: 12, marginBlock: 16 }}>
                  <label>
                    Публичный репозиторий GitHub
                    <input
                      value={options.repo}
                      placeholder="https://github.com/владелец/проект"
                      onChange={(e) =>
                        change({ ...options, repo: e.target.value })
                      }
                    />
                  </label>
                  {(
                    [
                      ["auto", "Проверять при запуске и каждые 6 часов"],
                      ["download", "Скачивать новые версии при проверке"],
                      [
                        "exit",
                        "Устанавливать загруженную версию при полном выходе",
                      ],
                      ["vps", "Обновлять ботов на VPS при автоподключении"],
                    ] as const
                  ).map(([k, title]) => (
                    <label key={k} className="check">
                      <input
                        type="checkbox"
                        checked={options[k]}
                        onChange={(e) =>
                          change({ ...options, [k]: e.target.checked })
                        }
                      />
                      {title}
                    </label>
                  ))}
                  <p>
                    Локальный бот обновляется вместе с приложением.
                    Автообновление VPS перезапускает работающие службы всех
                    подключаемых проектов с сохранённым паролем владельца.
                  </p>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {updates.busy ? (
                      <button onClick={() => void sync("cancel")}>
                        Отменить
                      </button>
                    ) : (
                      <>
                        <button
                          disabled={!!draft || !options.repo}
                          onClick={() => void sync("check")}
                        >
                          Проверить обновления
                        </button>
                        {updates.latest && !updates.ready && (
                          <button
                            disabled={!!draft}
                            onClick={() => void sync("download")}
                          >
                            Скачать {updates.latest}
                          </button>
                        )}
                        {updates.ready && (
                          <button
                            className="primary"
                            disabled={!!draft}
                            onClick={() => void sync("install")}
                          >
                            Установить {updates.ready}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  <output role="status">
                    {draft
                      ? "Сохраните настройки, чтобы применить изменения."
                      : updates.message ||
                        (!options.repo
                          ? "Для проверки укажите адрес репозитория."
                          : "")}
                  </output>
                </div>
              )}
              <p>
                Для обновления из файла выберите установщик Windows (.exe).
                Оставьте файл подписи .sig рядом с ним. Перед обновлением
                сохраните изменения.
              </p>
              <button
                onClick={async () => {
                  lock(true);
                  try {
                    tell(await window.manager.bot.installUpdate());
                  } catch {
                    tell("Не удалось открыть обновление.");
                  } finally {
                    lock(false);
                  }
                }}
              >
                Выбрать обновление
              </button>
            </section>
            <div className="localActions">
              <output role="status">{message}</output>
              <button
                data-save=""
                className="primary"
                onClick={() => run("save")}
              >
                Сохранить настройки
              </button>
            </div>
          </>
        )}
        {!p && <output role="status">{message}</output>}
      </fieldset>
    </>
  );
}
