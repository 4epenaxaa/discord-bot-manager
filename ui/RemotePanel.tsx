import { version as bundled } from "../shared/backup";
import { Detail } from "./next/Detail";
import React, { useState } from "react";
import {
  operations,
  type Operation,
  type Host,
  type Login,
  type Remote,
  type Role,
  type VpsAPI,
} from "../shared/vps";
const titles = {
  uninstall: "Удалить бота с VPS?",
  install: "Установить бота на VPS?",
  start: "Запустить службу?",
  stop: "Остановить службу и получить данные?",
  restart: "Перезапустить службу?",
  update: "Обновить службу?",
  rollback: "Откатить версию службы?",
  release: "Аварийный возврат на ПК",
  access: "Изменить доступ?",
};
const roles = {
  owner: "Владелец",
  admin: "Администратор",
  operator: "Оператор",
  observer: "Наблюдатель",
  revoke: "Отозвать доступ",
};
const hints = {
  uninstall:
    "Служба остановится, автозапуск отключится, файл токена на VPS будет удалён. База и файлы останутся в закрытом архиве на VPS. Профиль на ПК и бот в Discord сохранятся.",
  install:
    "База выбранного проекта и токен бота будут переданы по SSH. Токен останется в отдельном файле на VPS, доступном root и службе. После остановки через панель владельца данные вернутся на ПК.",
  update:
    "Установится серверная сборка из этой версии приложения. Активная служба перезапустится. Перед переключением сохраняется копия базы. Токен останется на VPS.",
  rollback: "Служба вернётся к предыдущей сборке. Изменения в базе сохранятся.",
  start:
    "При переносе с ПК локальный бот остановится. Данные будут проверены перед запуском на VPS.",
  stop: "Бот отключится от Discord. После остановки приложение перенесёт настройки, историю и статистику на ПК. Дождитесь подтверждения.",
  restart: "Соединение с Discord будет прервано на время перезапуска.",
  release:
    "Подтверждаю, что бот на VPS остановлен и автозапуск отключён. Этот шаг только снимает местную блокировку. На ПК останется прежняя копия данных.",
};
type Props = {
  host: Host;
  initial?: Remote;
  onAlternative: () => void;
  login?: Login;
  useSaved?: boolean;
  visible: boolean;
  useSession?: boolean;
  stored?: boolean;
  project: number;
  api: VpsAPI;
  verified: boolean;
  ready: boolean;
  reserved: boolean;
  reserve: (value: boolean) => void;
  busy: boolean;
  lock: (value: boolean) => void;
};
export function RemotePanel({
  host,
  initial,
  onAlternative,
  login,
  useSaved,
  visible,
  useSession,
  stored,
  project,
  api,
  verified,
  ready,
  reserved,
  reserve,
  busy,
  lock,
}: Props) {
  const [access, showAccess] = useState(false);
  const [delegated, mode] = useState(false);
  const [report, show] = useState<Remote | undefined>(initial);
  const [confirmation, confirmName] = useState("");
  const [pending, ask] = useState<Operation | "release">();
  const [user, setUser] = useState("");
  const [role, choose] = useState<Role | "revoke">("observer");
  const [error, fail] = useState("");
  const [notice, notify] = useState("");
  const [running, run] = useState(false);
  async function perform(action: Operation | "release") {
    lock(true);
    run(true);
    fail("");
    notify("");
    ask(undefined);
    try {
      const result = await api(
        action === "release"
          ? { type: "release", project }
          : {
              project,
              type: "operate",
              host,
              login,
              useSaved:
                useSaved || !!(stored && report?.syncConflict && !login),
              useSession: useSession && !report?.syncConflict,
              delegated,
              action,
              ...(report?.syncConflict &&
              (action === "start" || action === "stop")
                ? {
                    acceptSnapshot:
                      action === "start"
                        ? report.syncConflict.vps
                        : report.syncConflict.pc,
                  }
                : {}),
              ...(action === "uninstall"
                ? { expectedBot: report?.bot, confirmation }
                : {}),
              user,
              role,
            },
      );
      if (action === "uninstall") {
        if (result.remote?.state !== "removed")
          throw Error("Проверьте состояние службы.");
        show(undefined);
        notify(
          "Имя свободно. Теперь можно установить нового бота. База прежнего бота на VPS — " +
            result.remote.archive,
        );
        return;
      }
      show(result.remote);
      if (result.remote?.syncConflict) return;
      if (result.remote?.synced) {
        notify(
          result.remote.synced === "pull"
            ? "Данные с VPS проверены и сохранены. Теперь можно запустить бота на ПК."
            : "Данные с ПК проверены. Бот запущен на VPS.",
        );
        return;
      }
      notify(
        action === "release"
          ? "Локальный запуск разрешён."
          : useSession && action === "status"
            ? ""
            : result.panel
              ? "Служба доступна. Подключаем панель управления…"
              : "Ответ от VPS получен. Для повторной проверки нажмите «Проверить службу».",
      );
    } catch (e) {
      showAccess(false);
      show(undefined);
      fail(
        e instanceof Error
          ? e.message.split("Error: ").pop()!
          : "Ошибка операции",
      );
    } finally {
      try {
        reserve(!!(await api({ type: "read", project })).reserved);
      } catch {
        fail("Проверьте связь с ядром.");
      }
      window.dispatchEvent(new Event("dbm-panel"));
      run(false);
      lock(false);
    }
  }
  const checked = React.useRef(false);
  React.useEffect(() => {
    if (!useSession) {
      checked.current = false;
      return;
    }
    if (visible && !checked.current && !busy && !initial) {
      checked.current = true;
      void perform("status");
    }
  }, [visible, useSession, busy, initial]);
  verified ||= !!(stored && report?.syncConflict);
  const canManage = !delegated || report?.role === "admin";
  return (
    <fieldset className="remote" disabled={busy}>
      <h3>Управление службой · dbm@{host.instance}</h3>
      {verified ? (
        <>
          <Detail caption="Способ доступа">
            <summary>
              Способ доступа · {delegated ? "Участник" : "Владелец"}
            </summary>
            <label>
              Способ доступа
              <select
                value={delegated ? "member" : "owner"}
                onChange={(e) => {
                  showAccess(false);
                  mode(e.target.value === "member");
                  show(undefined);
                  ask(undefined);
                  fail("");
                  notify("");
                }}
              >
                <option value="owner">Владелец · root или sudo</option>
                <option value="member">Участник · по логину Linux</option>
              </select>
            </label>
            <p>Права зависят от пользователя Linux.</p>
          </Detail>
          {!ready && !delegated && (
            <p role="alert">
              Для установки нужен systemd. Подготовьте VPS и повторите проверку.
            </p>
          )}
          <div className="actions">
            <button data-status onClick={() => perform("status")}>
              {operations.status}
            </button>
            {!delegated && !report && ready && !useSession && (
              <button
                data-operation="install"
                className="primary"
                onClick={() => ask("install")}
              >
                Установить на VPS
              </button>
            )}
          </div>
          {report?.syncConflict && (
            <div role="alert">
              <strong>Данные на ПК и VPS различаются</strong>
              <p>
                Нет общей версии или данные менялись отдельно. Бот остановлен.
                Выберите, какую копию использовать. Перед заменой сохранится
                резервная копия.
              </p>
              <button data-sync-source="pc" onClick={() => ask("start")}>
                Использовать данные ПК и запустить на VPS
              </button>
              <button data-sync-source="vps" onClick={() => ask("stop")}>
                Использовать данные VPS на ПК
              </button>
            </div>
          )}
          {report?.conflict && (
            <div role="alert">
              <strong>Имя «{host.instance}» занято другим ботом</strong>
              <p>
                Для установки рядом выберите новое имя и повторите подключение.
                Чтобы освободить текущее имя, удалите старого бота с VPS.
              </p>
              {!reserved && (
                <button onClick={onAlternative}>Подобрать другое имя</button>
              )}
            </div>
          )}
          {report && (
            <div className="vpsReport">
              <div className="serviceHeading">
                <div hidden={access}>
                  <strong>
                    {roles[report.role]} · {report.version ?? "VPS"} ·{" "}
                    {(
                      {
                        active: "Служба работает",
                        inactive: "Служба остановлена",
                        activating: "Запускается",
                        deactivating: "Останавливается",
                        failed: "Ошибка запуска",
                        missing: "Не установлена",
                      } as Record<string, string>
                    )[report.state] ?? report.state}
                  </strong>
                  {report.version && (
                    <p>
                      {report.version === bundled
                        ? "Версии приложения и бота совпадают"
                        : report.version.localeCompare(bundled, "en", {
                              numeric: true,
                            }) < 0
                          ? "Доступно обновление бота до " + bundled
                          : "Бот новее приложения. Сначала обновите приложение до " +
                            report.version}
                    </p>
                  )}
                  <p>
                    {report.discord
                      ? "Бот в сети Discord"
                      : "Подключение к Discord пока не подтверждено"}
                  </p>
                </div>
                {!delegated && (
                  <button data-access onClick={() => showAccess(!access)}>
                    {access ? "← Управление службой" : "Доступ к VPS"}
                  </button>
                )}
              </div>
              <div hidden={access}>
                {report.bot && <p>Установленный бот · {report.bot}</p>}
                {report.issue && (
                  <p role="alert">
                    Диагностика за последние сутки · {report.issue}
                  </p>
                )}
                <div className="actions">
                  {!report.conflict &&
                    !report.syncConflict &&
                    (
                      [
                        "start",
                        "stop",
                        "restart",
                        "update",
                        "rollback",
                      ] as const
                    ).map((x) => {
                      const visible =
                        x === "rollback"
                          ? !delegated && report.previous
                          : x === "update"
                            ? !delegated
                            : canManage ||
                              (x === "restart" && report.role === "operator");
                      return (
                        visible && (
                          <button
                            className={x === "restart" ? "primary" : undefined}
                            disabled={
                              x === "update" &&
                              !!report.version &&
                              report.version.localeCompare(bundled, "en", {
                                numeric: true,
                              }) > 0
                            }
                            data-operation={x}
                            key={x}
                            onClick={() => ask(x)}
                          >
                            {!delegated && x === "stop"
                              ? "Остановить и перенести на ПК"
                              : !delegated && x === "start" && !reserved
                                ? "Перенести и запустить на VPS"
                                : operations[x]}
                          </button>
                        )
                      );
                    })}
                  {!report.syncConflict &&
                    !delegated &&
                    report.role === "owner" &&
                    report.bot && (
                      <button
                        className="danger"
                        data-operation="uninstall"
                        onClick={() => {
                          confirmName("");
                          ask("uninstall");
                        }}
                      >
                        {operations.uninstall}
                      </button>
                    )}
                </div>
              </div>
              {!delegated && access && (
                <>
                  <Detail>
                    <summary>Доступ к службе</summary>
                    <p>
                      Укажите отдельного пользователя Linux без sudo и доступа к
                      данным бота. Наблюдатель видит состояние, оператор может
                      перезапустить бота, администратор также может запустить и
                      остановить его.
                    </p>
                    {report.grants?.map((g) => (
                      <p key={g.user}>
                        {g.user} · {roles[g.role]}
                      </p>
                    ))}
                  </Detail>
                  {report.grants?.map((g) => (
                    <p key={g.user}>
                      {g.user} · {roles[g.role]}{" "}
                      <button
                        data-operation="revoke"
                        onClick={() => {
                          setUser(g.user);
                          choose("revoke");
                          ask("access");
                        }}
                      >
                        Отозвать
                      </button>
                    </p>
                  ))}
                  <div className="vpsFields">
                    <label>
                      Логин Linux
                      <input
                        type="text"
                        value={user}
                        onChange={(e) => {
                          setUser(e.target.value);
                          ask(undefined);
                        }}
                      />
                    </label>
                    <label>
                      Роль
                      <select
                        value={role}
                        onChange={(e) => {
                          choose(e.target.value as typeof role);
                          ask(undefined);
                        }}
                      >
                        {(
                          ["observer", "operator", "admin", "revoke"] as const
                        ).map((x) => (
                          <option key={x} value={x}>
                            {roles[x]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <button
                    data-operation="access"
                    disabled={!user.trim()}
                    onClick={() => ask("access")}
                  >
                    Изменить доступ
                  </button>
                </>
              )}
            </div>
          )}
        </>
      ) : (
        <p>Проверьте и сохраните подключение, чтобы управлять службой.</p>
      )}
      {reserved && !useSession && (
        <button data-operation="release" onClick={() => ask("release")}>
          Аварийный возврат на ПК
        </button>
      )}
      {pending &&
        pending !== "status" &&
        (verified || pending === "release") && (
          <div className="detail24">
            <dialog
              className="sheet24"
              aria-labelledby="remote-confirm-title"
              ref={(el) => {
                if (el && !el.open) el.showModal();
              }}
              onCancel={() => ask(undefined)}
            >
              <header>
                <strong id="remote-confirm-title">
                  {pending === "access" && role === "revoke"
                    ? "Отозвать доступ?"
                    : titles[pending]}
                </strong>
                <button aria-label="Закрыть" onClick={() => ask(undefined)}>
                  ×
                </button>
              </header>
              <div className="sheetBody24">
                <strong>
                  {pending === "release"
                    ? "Возврат на ПК"
                    : operations[pending]}{" "}
                  · {host.user}@{host.host} · {host.instance}
                </strong>
                {pending === "install" && (
                  <ol>
                    <li>
                      При необходимости установить отдельные Node.js и npm.
                      Локальный бот остановится автоматически.
                    </li>
                    <li>
                      Создать пользователя dbm-{host.instance}, установить файлы
                      в /opt/dbm-{host.instance} и зависимости через npm.
                    </li>
                    <li>
                      Перенести снимок проекта в /var/lib/dbm-{host.instance},
                      запустить службу и включить автозапуск после подключения к
                      Discord.
                    </li>
                  </ol>
                )}
                <p>
                  {report?.syncConflict &&
                  (pending === "start" || pending === "stop")
                    ? pending === "start"
                      ? "Заменить данные на VPS копией с ПК?"
                      : "Заменить данные на ПК копией с VPS?"
                    : pending === "access"
                      ? user + " · " + roles[role]
                      : delegated && pending === "stop"
                        ? "Остановить службу без переноса данных на этот ПК?"
                        : hints[pending]}
                </p>
                {pending === "uninstall" && (
                  <label>
                    Для удаления бота {report?.bot} введите имя «{host.instance}
                    »
                    <input
                      autoComplete="off"
                      value={confirmation}
                      onChange={(e) => confirmName(e.target.value)}
                    />
                  </label>
                )}
              </div>
              <footer>
                <button data-cancel-operation onClick={() => ask(undefined)}>
                  Отмена
                </button>
                <button
                  className="primary"
                  disabled={
                    pending === "uninstall" && confirmation !== host.instance
                  }
                  onClick={() => perform(pending)}
                >
                  <span className="buttonLabel24">
                    {pending === "uninstall" ? "Удалить с VPS" : "Подтвердить"}
                  </span>
                </button>
              </footer>
            </dialog>
          </div>
        )}
      {running && (
        <p role="status">
          Выполняется запрос к VPS. Установка может занять несколько минут.
          Оставьте приложение открытым.
        </p>
      )}
      {notice && <p>{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
