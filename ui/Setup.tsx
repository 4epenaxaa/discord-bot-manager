import { intentStatus } from "../shared/modules";
import React, { useState } from "react";
import { CheckCircle2, ArrowRight, GraduationCap } from "lucide-react";
import { jump, shortcuts } from "./navigation";
import type { Status } from "../shared/bot";

const lessons: Record<string, string> = {
  people:
    "В «Приветствиях» выберите канал, напишите текст и откройте предпросмотр. Сохраните сообщение, когда оно будет готово.",
  moderation:
    "Откройте «Фильтры» и выберите правило. Начните с записи в журнал без наказания. Проверьте исключения перед включением.",
  access:
    "Найдите команду в каталоге и откройте её доступ. Проверьте разрешённые роли и каналы перед сохранением.",
  ranking:
    "Укажите опыт за сообщение и минуту разговора. Проверьте стоимость первых уровней и настройте награды.",
  music:
    "Войдите в голосовой канал. Выберите его в плеере и добавьте трек по названию или ссылке на YouTube.",
  statistics:
    "Выберите период. Сравните число сообщений и время в голосовых каналах. Данные появятся после включения сбора и активности участников.",
  studio:
    "Выберите канал и напишите сообщение. Проверьте предпросмотр. Отправка и тест в канал публикуют сообщение в Discord.",
  journal12:
    "Выберите категорию событий и период, затем откройте запись. В настройках аудита укажите, какие события сохранять.",
};

export function Setup({
  state,
  guild,
  project,
  start,
  busy,
  invite,
  portal,
  reopen,
  selectGuild,
}: {
  state: Status;
  guild?: Status["guilds"][number];
  project: number;
  start: () => void;
  busy: boolean;
  invite: (copy: boolean) => void;
  portal: () => void;
  reopen: boolean;
  selectGuild: (id: string) => void;
}) {
  const base = "onboarding:" + project + ":" + state.bot?.id;
  const progress = base + ":step:" + guild?.id;
  const key = progress + ":result";
  const [hidden, hide] = useState(
    () =>
      !reopen && !!(localStorage.getItem(key) || localStorage.getItem(base)),
  );
  const [step, change] = useState(() => Number(localStorage.getItem(progress)));
  React.useEffect(() => {
    if (reopen) {
      localStorage.removeItem(key);
      localStorage.removeItem(base);
    }
  }, [reopen, key, base]);
  const [lesson, choose] = useState(
    () => localStorage.getItem(progress + ":lesson") || "people",
  );
  const current = !guild ? 2 : step === 4 || step === 5 ? step : 3;
  const online =
    state.phase === "online" && (!state.reserved || state.remoteConnected);
  function set(n: number) {
    localStorage.setItem(progress, String(n));
    change(n);
  }
  function leave(done: boolean) {
    localStorage.setItem(key, done ? "done" : "skipped");
    if (done) {
      localStorage.removeItem(progress);
      localStorage.removeItem(progress + ":lesson");
    }
    sessionStorage.removeItem(base + ":return");
    hide(true);
    jump("");
  }
  function visit(route: string) {
    sessionStorage.setItem(base + ":return", "1");
    jump(route);
  }
  if (hidden)
    return (
      <button
        className="link"
        onClick={() => {
          localStorage.removeItem(key);
          localStorage.removeItem(base);
          hide(false);
        }}
      >
        Открыть мастер настройки
      </button>
    );
  return (
    <section className="setup20 guide29" data-step={current + 1}>
      <div className="guideHead">
        <strong>
          <GraduationCap size={20} /> Настройка бота
        </strong>
        <button className="link" onClick={() => leave(false)}>
          Отложить
        </button>
      </div>
      <div className="setupProgress">
        <span>Шаг {current + 1} из 6</span>
        <progress max={6} value={current + 1} aria-label="Настройка бота" />
      </div>
      <div className="steps20">
        {["Профиль", "Токен", "Подключение", "Права", "Модули", "Проверка"].map(
          (name, i) => (
            <span
              key={name}
              data-active={current === i}
              aria-current={current === i ? "step" : undefined}
            >
              {i < current ? <CheckCircle2 size={16} /> : i + 1} {name}
            </span>
          ),
        )}
      </div>
      {guild && state.guilds.length > 1 && (
        <label>
          Сервер для настройки
          <select
            value={guild.id}
            onChange={(e) => selectGuild(e.target.value)}
          >
            {state.guilds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {current === 2 && (
        <>
          <h2>
            {state.reserved
              ? "Подключение через VPS"
              : online
                ? "Добавьте бота на сервер"
                : "Запустите бота"}
          </h2>
          <p role="status">
            {state.reserved && !state.remoteConnected
              ? "Откройте «Личный VPS» и подключите панель к службе."
              : state.phase === "connecting"
                ? "Ждём ответа Discord…"
                : state.phase === "failed"
                  ? "Подключение не удалось. Проверьте сеть и токен в диагностике."
                  : online
                    ? "Discord пока не вернул ни одного сервера. После приглашения список обновится автоматически."
                    : "Если бот уже есть на сервере, достаточно запустить его. Для работы на ПК оставьте приложение открытым."}
          </p>
          <div className="actions">
            {!state.reserved && !online && (
              <button
                className="primary"
                disabled={busy || state.phase === "connecting"}
                onClick={start}
              >
                Запустить на ПК
              </button>
            )}
            <button onClick={() => visit("vps")}>Личный VPS</button>
            <button onClick={() => visit("health")}>Диагностика</button>
          </div>
          <h3>Приглашение в Discord</h3>
          <p>
            Выберите сервер и подтвердите установку. Если сервером управляет
            другой человек, передайте ему ссылку.
          </p>
          <div className="actions">
            <button onClick={() => invite(false)}>Пригласить бота</button>
            <button onClick={() => invite(true)}>Скопировать ссылку</button>
          </div>
        </>
      )}
      {current === 3 && guild && (
        <>
          <h2>Проверка прав · {guild.name}</h2>
          <p>
            {guild.canSend
              ? "Бот может отправлять сообщения. Проверьте также права в выбранном канале."
              : "Проверьте права роли бота на просмотр канала и отправку сообщений в Discord."}
          </p>
          <div className="intentRows">
            {[
              [
                "Участники",
                "Server Members Intent",
                guild.modules.membersReady,
                guild.modules.membersAllowed,
              ],
              [
                "Тексты сообщений",
                "Message Content Intent",
                guild.modules.contentReady,
                guild.modules.contentAllowed,
              ],
            ].map(([label, intent, ready, allowed]) => (
              <div key={String(intent)}>
                <span>
                  {label}
                  <small>{intent}</small>
                </span>
                <b data-ready={!!ready || !!allowed}>
                  {intentStatus(
                    !!ready,
                    typeof allowed === "boolean" ? allowed : undefined,
                  )}
                </b>
              </div>
            ))}
          </div>
          <p>
            «Включено в Discord» означает, что доступ разрешён. Бот запрашивает
            его при запуске, когда он нужен включённым модулям. После изменения
            разрешений или включения модуля перезапустите бота.
          </p>
          {state.reserved &&
            guild.modules.membersAllowed === undefined &&
            !guild.modules.membersReady && (
              <p>
                Если служба VPS не передаёт данные о разрешениях, обновите её в
                разделе «Личный VPS».
              </p>
            )}
          <div className="actions">
            <button onClick={portal}>Developer Portal</button>
            <button onClick={() => visit("health")}>Диагностика</button>
            <button className="primary" onClick={() => set(4)}>
              Далее <ArrowRight size={16} />
            </button>
          </div>
        </>
      )}
      {current === 4 && guild && (
        <>
          <h2>Что хотите настроить?</h2>
          <p>
            Выберите раздел для подсказки. Открытие раздела не меняет настройки
            сервера.
          </p>
          <div className="lessonList">
            {shortcuts
              .filter(([id]) => id !== "music" || guild.music)
              .map(([id, title, Icon]) => (
                <button
                  key={id}
                  aria-pressed={lesson === id}
                  onClick={() => {
                    choose(id);
                    localStorage.setItem(progress + ":lesson", id);
                  }}
                >
                  <Icon size={16} />
                  {title}
                </button>
              ))}
          </div>
          {shortcuts
            .filter(([id]) => lesson === id && (id !== "music" || guild.music))
            .map(([id, title]) => (
              <div className="lessonHint" key={id}>
                <p>{lessons[id]}</p>
                <button onClick={() => visit(id)}>
                  Открыть «{title}» <ArrowRight size={16} />
                </button>
              </div>
            ))}
          <div className="actions">
            <button onClick={() => set(3)}>Назад</button>
            <button className="primary" onClick={() => set(5)}>
              К проверке
            </button>
          </div>
        </>
      )}
      {current === 5 && guild && (
        <>
          <h2>Проверьте бота в Discord</h2>
          <p role="status">
            {online ? "В сети" : "Нет соединения"} ·{" "}
            {state.reserved ? "Личный VPS" : "Этот ПК"} · {guild.name}
          </p>
          <p>
            В текстовом канале выберите команду /ping именно этого бота и
            отправьте её. Если бот ответил, настройку можно завершить.
          </p>
          {!guild.canSend && (
            <p role="alert">
              Проверьте разрешение на отправку сообщений в канале.
            </p>
          )}
          <p>
            {state.reserved
              ? "После закрытия приложения бот продолжит работать на VPS."
              : "Чтобы бот оставался в сети, оставьте приложение в трее или перенесите бота на VPS."}
          </p>
          <div className="actions">
            <button
              className="primary"
              disabled={!online}
              onClick={() => leave(true)}
            >
              Бот ответил · Завершить
            </button>
            <button onClick={() => visit("health")}>Диагностика</button>
            <button onClick={() => visit("vps")}>Личный VPS</button>
            <button onClick={() => set(4)}>Назад</button>
          </div>
        </>
      )}
    </section>
  );
}
