import { intentStatus } from "../shared/modules";
import { inform, confirmAction } from "./ask";
import { Detail } from "./next/Detail";
import { useView, views } from "./next/views";
import { useState } from "react";
import { Activity, Download } from "lucide-react";
import type { BotAPI, Status } from "../shared/bot";

import { jump } from "./Overview";
export function Diagnostics({
  state,
  guild,
  api,
  project,
}: {
  state: Status;
  guild?: Status["guilds"][number];
  api: BotAPI;
  project: number;
}) {
  const [outcomes, report] = useState<Record<string, string>>({});
  const [search, find] = useState("");
  const [test, mark] = useState<Record<string, string>>({}),
    [busy, lock] = useState(false),
    [voice, select] = useState("");
  const [tab, switchTab] = useState(0);
  useView("health", views.health[tab]);
  const groups = [
    "Система",
    "Discord",
    "Этот ПК",
    "Личный VPS",
    "Голос",
    "Отчёт",
  ];
  const group: Record<string, number> = {
    Discord: 1,
    "Права сервера": 1,
    "Журнал аудита": 1,
    Intents: 1,
    SQLite: 2,
    "FFmpeg и Opus": 2,
    "Личный VPS": 3,
    "Голосовой канал": 4,
  };
  const captions: Record<string, string> = {
    Discord: state.reserved
      ? "Запуск на VPS"
      : state.phase === "online"
        ? "Подключение к Discord"
        : state.phase === "connecting"
          ? "Идёт подключение"
          : "Бот не подключён",
    "Права сервера": !guild
      ? "Сервер не выбран"
      : guild.canSend
        ? "Права сервера"
        : "Не хватает прав",
    "Журнал аудита": "Доступ к журналу Discord",
    Intents: "Доступ к событиям Discord",
    SQLite: "Проверка SQLite",
    "FFmpeg и Opus": "Тест FFmpeg и Opus",
    "Личный VPS": "Проверка службы VPS",
    "Голосовой канал": guild?.music?.channel
      ? "Бот уже в голосовом канале"
      : !guild?.musicChannels?.length
        ? "Нет доступных каналов"
        : "Выберите голосовой канал",
    ...outcomes,
  };
  const rows: Record<string, string> = {
    Discord: state.reserved
      ? "Запуск закреплён за VPS. Проверьте службу."
      : state.phase === "online"
        ? "Подключён · " + (state.ping ?? "—") + " мс"
        : state.phase === "connecting"
          ? "Подключение"
          : "Проверьте токен и запустите бота.",
    "Права сервера": !guild
      ? "Выберите сервер после запуска."
      : guild.canSend
        ? "Можно читать и отправлять сообщения. Проверьте также права отдельных каналов."
        : "Добавьте роли бота просмотр каналов и отправку сообщений.",
    "Журнал аудита": guild?.canAudit
      ? "Доступен"
      : "Проверьте право просмотра журнала аудита.",
    Intents: guild
      ? "Участники " +
        intentStatus(guild.modules.membersReady, guild.modules.membersAllowed) +
        " · Содержимое сообщений " +
        intentStatus(guild.modules.contentReady, guild.modules.contentAllowed)
      : "Ожидаем подключения",
    SQLite: "Проверка по запросу",
    "FFmpeg и Opus": "Проверка без подключения к голосовому каналу",
    "Личный VPS": "Проверка службы через SSH",
    "Голосовой канал": guild?.music?.channel
      ? "Остановите воспроизведение и выйдите из канала перед проверкой."
      : !guild?.musicChannels?.length
        ? "Проверьте права бота на просмотр каналов и подключение."
        : "Выберите канал и подтвердите проверку.",
    ...test,
  };
  async function run(
    name: string,
    fn: () => Promise<[string, string]>,
    failure: string,
    errorTitle: string,
  ) {
    lock(true);
    report((prev) => ({ ...prev, [name]: "Проверяем…" }));
    mark((prev) => ({ ...prev, [name]: "Проверяем…" }));
    try {
      const [title, result] = await fn();
      report((prev) => ({ ...prev, [name]: title }));
      mark((prev) => ({ ...prev, [name]: result }));
    } catch {
      report((prev) => ({ ...prev, [name]: errorTitle }));
      mark((prev) => ({ ...prev, [name]: failure }));
    } finally {
      lock(false);
    }
  }
  async function download() {
    try {
      if (await window.manager.saveReport(rows)) void inform("diagSaved");
    } catch {
      void inform("diagFailed");
    }
  }
  return (
    <section className="settings20 diagnosticGrid">
      <nav className="diagnosticTabs">
        {groups.map((label, i) => (
          <button
            key={label}
            aria-pressed={i === tab}
            onClick={() => switchTab(i)}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="checkResults" aria-live="polite">
        <h3>{tab ? groups[tab] : "Состояние системы"}</h3>
        {tab === 4 && (
          <>
            <p>
              Проверка воспроизведёт два сигнала в выбранном голосовом канале.
            </p>
            <ol>
              <li>Войдите в голосовой канал.</li>
              <li>Выберите его в списке и подтвердите подключение бота.</li>
              <li>Проверьте звук и результат в этом окне.</li>
            </ol>
          </>
        )}
        {tab === 5 && (
          <p>
            Отчёт включает результаты проверок этого сеанса без имён, адресов и
            токенов.
          </p>
        )}
        {Object.entries(rows)
          .filter(([key]) => !tab || tab === 5 || group[key] === tab)
          .map(([name, value]) => (
            <Detail key={name} caption={captions[name] ?? name}>
              <summary>
                <Activity size={17} />
                {name}
                <span className="rowValue24">{value}</span>
              </summary>
              <p role="status">{value}</p>
              {name === "Голосовой канал" &&
                outcomes[name] === "Запрос отправлен" && (
                  <div className="actions">
                    {["Сигналы слышны", "Звук не слышен"].map((result) => (
                      <button
                        key={result}
                        onClick={() => {
                          report((prev) => ({ ...prev, [name]: result }));
                          mark((prev) => ({
                            ...prev,
                            [name]:
                              result === "Сигналы слышны"
                                ? "Проверка подтверждена участником."
                                : "Проверьте громкость, права на речь и доступ к UDP.",
                          }));
                        }}
                      >
                        {result}
                      </button>
                    ))}
                  </div>
                )}
              {name === "Intents" &&
                [
                  ["Содержимое сообщений", "Message Content Intent"],
                  ["События участников", "Server Members Intent"],
                ].map(([label, intent]) => (
                  <Detail key={intent}>
                    <summary>{label}</summary>
                    <p>Discord Developer Portal / Bot</p>
                    <p>
                      Откройте Privileged Gateway Intents. Включите {intent},
                      сохраните изменения и перезапустите бота.
                    </p>
                  </Detail>
                ))}
              {name === "Журнал аудита" && guild && (
                <button onClick={() => jump("journal12")}>
                  Открыть журнал
                </button>
              )}
              {tab !== group[name] && (
                <button
                  onClick={(e) => {
                    e.currentTarget.closest("dialog")?.close();
                    switchTab(group[name]);
                  }}
                >
                  Перейти · {groups[group[name]]}
                </button>
              )}
              {tab === group[name] && (
                <p>
                  {tab === 1
                    ? "Проверьте разрешения роли бота и настройки приложения Discord."
                    : "Запустите проверку на панели действий. Результат появится в этом разделе."}
                </p>
              )}
            </Detail>
          ))}
      </div>
      <div className="checkActions" data-check={tab}>
        <h3>
          {!tab
            ? "Быстрые переходы"
            : tab === 5
              ? "Отчёт"
              : "Запустить проверку"}
        </h3>
        {!tab && (
          <nav className="checks24">
            <Detail>
              <summary>Найти проверку</summary>
              <input
                type="search"
                aria-label="Поиск проверки"
                value={search}
                onChange={(e) => find(e.target.value)}
              />
              {Object.keys(rows)
                .filter((n) => n.toLowerCase().includes(search.toLowerCase()))
                .map((n) => (
                  <button
                    key={n}
                    onClick={(e) => {
                      e.currentTarget.closest("dialog")?.close();
                      switchTab(group[n]);
                    }}
                  >
                    {n}
                  </button>
                ))}
            </Detail>
            {views.health.slice(1).map((label, i) => (
              <button
                type="button"
                className="settingRow drill"
                key={label}
                onClick={() => switchTab(i + 1)}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
        {tab === 1 ? (
          <button onClick={() => jump("settings")}>
            Проверить настройки бота
          </button>
        ) : tab === 5 ? null : (
          tab !== 0 && <p>Результат появится напротив названия проверки.</p>
        )}
        <fieldset disabled={busy} className="actions">
          <button
            data-test-db
            className="primary"
            onClick={() =>
              run(
                "SQLite",
                async () => {
                  await window.manager.backup({ op: "checkDb" });
                  return ["База в порядке", "Целостность проверена"];
                },
                "Откройте резервные копии и проверьте базу.",
                "Ошибка проверки SQLite",
              )
            }
          >
            Проверить базу
          </button>
          <button
            data-test-codec
            onClick={() =>
              run(
                "FFmpeg и Opus",
                async () => [
                  "Аудиотест пройден",
                  (await window.manager.audioCheck()) + " пакетов · успешно",
                ],
                "Проверьте установку FFmpeg и Opus.",
                "Ошибка обработки аудио",
              )
            }
          >
            Тест аудио на ПК
          </button>
          <button
            data-test-remote
            onClick={() =>
              run(
                "Личный VPS",
                async () => {
                  const { host, panel } = await api.vps({
                    type: "read",
                    project,
                  });
                  if (!host)
                    return ["VPS не добавлен", "Добавьте VPS в настройках."];
                  const { remote } = await api.vps({
                    type: "operate",
                    action: "status",
                    useSession: !!panel,
                    host,
                    project,
                    delegated: false,
                  });
                  return remote?.discord
                    ? ["Служба работает", "Подключён к Discord"]
                    : [
                        "Нет подтверждения от Discord",
                        "Соединение с Discord не подтверждено.",
                      ];
                },
                "Проверьте SSH-агент или войдите в разделе VPS.",
                "Нет доступа по SSH",
              )
            }
          >
            Проверить VPS
          </button>
          <Detail>
            <summary>Личный VPS</summary>
            <p>Переход из диагностики в управление сервером.</p>
            <button onClick={() => jump("vps")}>
              Перейти к управлению службой
            </button>
          </Detail>
        </fieldset>
        {guild?.music && (
          <fieldset className="actions" disabled={busy}>
            <legend>Тест голосового канала</legend>
            <select
              aria-label="Голосовой канал для проверки"
              value={voice}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">Голосовой канал</option>
              {guild.musicChannels?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              disabled={!voice || !!guild.music.channel}
              onClick={async () => {
                if (await confirmAction("voice"))
                  void run(
                    "Голосовой канал",
                    async () => {
                      await api.command({
                        type: "music",
                        project,
                        guild: guild.id,
                        music: { action: "test", channel: voice },
                      });
                      return [
                        "Запрос отправлен",
                        "Проверьте звук в канале и журнал сеанса.",
                      ];
                    },
                    "Проверьте права на подключение, речь и доступ к UDP.",
                    "Звук не слышен",
                  );
              }}
            >
              Проверить голос
            </button>
          </fieldset>
        )}
        <Detail>
          <summary>Что попадёт в отчёт</summary>
          <p>
            Версия приложения и время формирования, состояние подключения, права
            и результаты ручных проверок. Имена, адреса и токены не включаются.
          </p>
        </Detail>
        <Detail>
          <summary>Сохранить отчёт</summary>
          <p>DBM-diagnostics.json</p>
          <button data-save="" onClick={download}>
            <Download size={17} />
            Сохранить отчёт без имён, адресов и токенов
          </button>
        </Detail>
      </div>
    </section>
  );
}
