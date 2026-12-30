import { Detail } from "./next/Detail";
import { confirmAction } from "./ask";
import React, { useEffect, useState } from "react";
import { RemotePanel } from "./RemotePanel";
import { type Login, type Remote } from "../shared/vps";
import { Server } from "lucide-react";
import type { Host, VpsAPI, Check } from "../shared/vps";

const empty: Host = {
  host: "",
  port: 22,
  user: "root",
  instance: "main",
  key: "",
};
const labels = {
  host: "IP или домен",
  port: "Порт SSH",
  user: "Пользователь SSH",
  instance: "Имя экземпляра",
};
export function VpsPanel({
  visible = true,
  project,
  api,
  connected,
  remoteError,
  onOverview,
}: {
  project: number;
  visible?: boolean;
  api: VpsAPI;
  onOverview: () => void;
  connected?: boolean;
  remoteError?: string;
}) {
  const [quick, setQuick] = useState(true);
  const [stage, progress] = useState("");
  const [installed, finish] = useState<Remote>();
  const [looking, search] = useState(false);
  const serial = React.useRef(0);
  async function lookup() {
    if (
      !quick ||
      draft.key ||
      !draft.host ||
      !draft.user ||
      candidate ||
      looking
    )
      return;
    const seq = ++serial.current;
    search(true);
    fail("");
    try {
      const result = await api({
        type: "identify",
        project,
        host: { ...draft, key: "" },
      });
      if (seq === serial.current) preview(result.identity);
    } catch (e) {
      if (seq === serial.current)
        fail(
          e instanceof Error ? e.message.split("Error: ").pop()! : "Ошибка SSH",
        );
    } finally {
      if (seq === serial.current) search(false);
    }
  }
  const [method, choose] = useState<"password" | "agent" | "file">("password");
  const [stored, markStored] = useState(false);
  const [remember, setRemember] = useState(false);
  const [usingSaved, setUsingSaved] = useState(false);
  const [login, authorize] = useState<Login>();
  const [candidate, preview] = useState<{ key: string; fingerprint: string }>();
  const pass = React.useRef<HTMLInputElement>(null);
  const file = React.useRef<HTMLInputElement>(null);
  function resetLogin() {
    setUsingSaved(false);
    setRemember(false);
    finish(undefined);
    authorize(undefined);
    show(undefined);
    if (pass.current) pass.current.value = "";
    if (file.current) file.current.value = "";
  }
  async function discover() {
    lock(true);
    fail("");
    preview(undefined);
    show(undefined);
    authorize(undefined);
    try {
      const result = await api({
        type: "identify",
        project,
        host: { ...draft, key: "" },
      });
      preview(result.identity);
    } catch (e) {
      fail(
        e instanceof Error ? e.message.split("Error: ").pop()! : "Ошибка SSH",
      );
    } finally {
      lock(false);
    }
  }
  const [reserved, reserve] = useState(false);
  const [saved, save] = useState<Host>();
  const [draft, set] = useState(empty);
  const [busy, lock] = useState(true);
  const [report, show] = useState<Check>();
  const [error, fail] = useState("");

  useEffect(() => {
    let live = true;
    api({ type: "read", project })
      .then(({ host, reserved, hasPassword }) => {
        if (live) {
          reserve(!!reserved);
          markStored(!!hasPassword);
          save(host);
          set(host ?? empty);
        }
      })
      .catch(() => {
        if (live) fail("Не удалось прочитать профиль VPS.");
      })
      .finally(() => {
        if (live) lock(false);
      });
    return () => {
      live = false;
    };
  }, [project, api]);
  const sameProfile =
    saved &&
    draft.host === saved.host &&
    draft.port === saved.port &&
    draft.user === saved.user &&
    draft.key === saved.key &&
    draft.instance === saved.instance;
  const matching = stored && sameProfile;
  const session = !!(connected && sameProfile && !report && !installed);
  function edit(value: Host) {
    serial.current++;
    search(false);
    finish(undefined);
    if (value.user !== draft.user) resetLogin();
    if (value.host !== draft.host || value.port !== draft.port) {
      value = {
        ...value,
        key:
          saved?.host === value.host.trim() && saved.port === value.port
            ? saved.key
            : "",
      };
      resetLogin();
    }
    preview(undefined);
    authorize(undefined);
    set(value);
    fail("");
    show(undefined);
  }
  async function submit(remove = false, install = false, connect = false) {
    if (install && !draft.key && !candidate) {
      await lookup();
      return;
    }
    finish(undefined);
    progress(install ? "Проверяем вход на VPS…" : "");
    lock(true);
    authorize(undefined);
    fail("");
    show(undefined);
    try {
      let auth: Login | undefined;
      if (!remove && method !== "agent") {
        const password = pass.current?.value ?? "";
        if (method === "password") auth = { method, password };
        else {
          const selected = file.current?.files?.[0];
          if (!selected || selected.size > 65536)
            throw Error("Выберите приватный ключ OpenSSH до 64 КБ.");
          auth = { method, key: await selected.text(), passphrase: password };
        }
      }
      const target = install
        ? { ...draft, key: draft.key || candidate!.key }
        : draft;
      let useSaved = !!(
        matching &&
        auth?.method === "password" &&
        !auth.password
      );
      if (useSaved) auth = undefined;
      const result = await api(
        remove
          ? { project, type: "forget" }
          : {
              project,
              type: "check",
              host: target,
              login: auth,
              useSaved,
              remember,
            },
      );
      set(result.host ?? empty);
      preview(undefined);

      resetLogin();
      markStored(!!result.hasPassword);
      if (method === "password" && result.hasPassword) {
        useSaved = true;
        auth = undefined;
      }
      setUsingSaved(useSaved);
      authorize(auth);
      save(result.host);
      show(result.check);
      if ((install || connect) && result.host) {
        if (!result.check?.systemd)
          throw Error("Для автозапуска нужен сервер с systemd.");
        progress(
          connect
            ? "Подключаем панель управления…"
            : "Подготавливаем сервер и переносим бота. Оставьте приложение открытым, это может занять несколько минут.",
        );
        try {
          const out = await api({
            project,
            type: "operate",
            host: result.host,
            login: auth,
            useSaved,
            action: connect ? "status" : "install",
            delegated: false,
          });
          finish(out.remote);
          window.dispatchEvent(new Event("dbm-panel"));
        } finally {
          reserve(!!(await api({ project, type: "read" })).reserved);
          const fresh = await api({
            type: "check",
            project,
            host: result.host,
            login: auth,
            useSaved,
          }).catch(() => undefined);
          show(fresh?.check ?? result.check);
        }
      }
    } catch (e) {
      fail(
        e instanceof Error
          ? e.message.split("Error: ").pop()!
          : "Ошибка подключения",
      );
    } finally {
      progress("");
      lock(false);
    }
  }
  return (
    <section className="vps">
      <section className="mod modulePage serverInstall">
        {reserved && (
          <div className="remoteHint">
            <span>
              {connected
                ? "Панель подключена. Настройки и статистика загружаются с VPS."
                : remoteError ||
                  "Подключите панель для управления работающим ботом."}
            </span>
            {connected && <button onClick={onOverview}>К серверам</button>}
          </div>
        )}
        {saved && (
          <RemotePanel
            key={JSON.stringify(saved) + String(!!installed)}
            host={saved}
            login={login}
            useSaved={usingSaved}
            visible={visible}
            useSession={session}
            stored={!!matching}
            initial={installed}
            onAlternative={() => {
              const base = draft.instance.replace(/-\d+$/, "").slice(0, 16);
              const suffix =
                Number(draft.instance.match(/-(\d{1,5})$/)?.[1] ?? 1) + 1;
              edit({ ...draft, instance: base + "-" + suffix });
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLInputElement>(
                    ".hostForm input[name=instance]",
                  )
                  ?.select(),
              );
            }}
            verified={!!report || session}
            ready={!!report?.systemd || session}
            project={project}
            api={api}
            reserved={reserved}
            reserve={reserve}
            lock={lock}
            busy={busy}
          />
        )}
        <div className="installLayout">
          <div className="installGuide">
            <h3>
              <Server size={16} /> {saved ? saved.host : "Подключение сервера"}
            </h3>
            <p>
              {quick
                ? "Укажите данные от VPS. Приложение само подготовит сервер, остановит локального бота и перенесёт проект с токеном по SSH. Панель работает с данными на VPS. При переключении приложение автоматически перенесёт данные работающего бота."
                : "Расширенные настройки SSH"}
            </p>
            {reserved && (
              <p>
                Для управления нужен вход владельца SSH. С сохранённым паролем
                панель подключается автоматически при запуске приложения. Для
                старой службы выберите «Проверить службу» → «Обновить».
              </p>
            )}
            {quick && (
              <Detail>
                <summary>Установка на VPS</summary>
                <p>Оставьте приложение открытым до завершения установки.</p>
                <ol>
                  <li>Проверка SSH и ключа сервера</li>
                  <li>Установка зависимостей</li>
                  <li>Перенос проекта и запуск службы</li>
                </ol>
              </Detail>
            )}
          </div>
          <fieldset disabled={busy} className="hostForm">
            <h3>{quick ? "Данные для входа" : "Параметры SSH"}</h3>
            <div className="vpsFields">
              {(Object.keys(labels) as Array<keyof typeof labels>).map(
                (key) => (
                  <label key={key}>
                    {labels[key]}
                    <input
                      type={key === "port" ? "number" : "text"}
                      disabled={busy}
                      name={key}
                      value={draft[key]}
                      onChange={(e) =>
                        edit({
                          ...draft,
                          [key]:
                            key === "port"
                              ? Number(e.target.value)
                              : e.target.value,
                        })
                      }
                    />
                  </label>
                ),
              )}
            </div>
            <p>
              У каждого бота на VPS своё имя, например main или music.
              Используйте от 1 до 24 строчных латинских букв, цифр и дефисов.
              Начните с буквы.
            </p>
            <div hidden={quick}>
              <button
                type="button"
                disabled={!draft.host || !draft.user}
                onClick={discover}
              >
                Получить отпечаток сервера
              </button>
              {candidate && (
                <div className="vpsReport">
                  <strong>
                    {saved && saved.key !== candidate.key
                      ? "Внимание! Ключ отличается от сохранённого."
                      : "Сверьте отпечаток сервера"}
                  </strong>
                  <p>
                    <code>{candidate.fingerprint}</code>
                  </p>
                  <p>
                    В консоли провайдера выполните{" "}
                    <code>
                      ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
                    </code>
                    . Подтверждайте только при полном совпадении SHA256.
                  </p>
                  <button
                    onClick={() => edit({ ...draft, key: candidate.key })}
                  >
                    Отпечаток совпадает
                  </button>{" "}
                  <button onClick={() => preview(undefined)}>Отмена</button>
                </div>
              )}
              <Detail>
                <summary>Ключ сервера Ed25519</summary>
                <label>
                  Публичный ключ сервера Ed25519
                  <input
                    type="text"
                    disabled={busy}
                    placeholder="ssh-ed25519 AAAA…"
                    value={draft.key}
                    onChange={(e) => {
                      if (e.target.value.includes("PRIVATE KEY")) {
                        fail("Нужен только публичный ключ сервера.");
                        return;
                      }
                      edit({ ...draft, key: e.target.value });
                    }}
                  />
                </label>
                <p>
                  Для ручного ввода в консоли провайдера выполните{" "}
                  <code>cat /etc/ssh/ssh_host_ed25519_key.pub</code> и вставьте
                  полученную строку. Не вставляйте приватный ключ.
                </p>
              </Detail>
              <Detail caption="Способ входа">
                <summary>
                  Способ входа ·{" "}
                  {method === "file"
                    ? "Файл ключа"
                    : method === "agent"
                      ? "SSH-агент"
                      : "Пароль"}
                </summary>
                <label>
                  Способ входа
                  <select
                    value={method}
                    onChange={(e) => {
                      resetLogin();
                      choose(e.target.value as typeof method);
                      fail("");
                    }}
                  >
                    <option value="password">Пароль SSH</option>
                    <option value="file">Файл ключа</option>
                    <option value="agent">SSH-агент Windows</option>
                  </select>
                </label>
                {method === "file" && (
                  <Detail>
                    <summary>Файл ключа</summary>
                    <label>
                      Приватный ключ OpenSSH или PEM
                      <input
                        type="file"
                        ref={file}
                        onChange={() => {
                          finish(undefined);
                          authorize(undefined);
                          show(undefined);
                        }}
                      />
                    </label>
                  </Detail>
                )}
              </Detail>
            </div>
            {method !== "agent" && (
              <label>
                {method === "file" ? "Пароль ключа (если задан)" : "Пароль SSH"}
                <input
                  ref={pass}
                  onFocus={() => void lookup()}
                  type="password"
                  autoComplete="off"
                  placeholder={
                    report
                      ? "Вход выполнен"
                      : matching && method === "password"
                        ? "Сохранён на этом ПК"
                        : "Введите пароль"
                  }
                  onChange={() => {
                    authorize(undefined);
                    finish(undefined);
                    show(undefined);
                  }}
                />
              </label>
            )}
            {method === "password" && !report && (
              <label className="rememberSSH">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                <span>
                  {matching
                    ? "Запомнить новый пароль при замене"
                    : "Запомнить пароль на этом ПК для автоматического подключения"}
                </span>
              </label>
            )}
            {stored && (
              <div>
                {matching && method === "password" && !report && (
                  <p>Оставьте поле пустым для входа с сохранённым паролем.</p>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    lock(true);
                    try {
                      await api({ type: "forgetPassword", project });
                      resetLogin();
                      markStored(false);
                      window.dispatchEvent(new Event("dbm-panel"));
                    } catch {
                      fail("Не удалось удалить пароль SSH.");
                    } finally {
                      lock(false);
                    }
                  }}
                >
                  Забыть пароль
                </button>
              </div>
            )}
            {quick && candidate && (
              <div className="vpsReport firstTrust">
                <Detail>
                  <summary>Первое подключение</summary>
                  <p>Сервер · {draft.host}</p>
                  <code>{candidate.fingerprint}</code>
                  <p>Сверьте отпечаток с данными провайдера.</p>
                </Detail>
                <p>
                  <code>{candidate.fingerprint}</code>
                </p>
                Сверьте отпечаток с данными провайдера перед передачей пароля.
              </div>
            )}
            {reserved && !connected && draft.key && !report && (
              <button
                data-connect-panel
                className="primary"
                disabled={busy}
                onClick={() => submit(false, false, true)}
              >
                Подключить панель
              </button>
            )}
            {quick && !report && !connected && (
              <button
                className="primary quickInstall"
                disabled={
                  busy || looking || !draft.host || !draft.user || !draft.port
                }
                onClick={() => submit(false, true)}
              >
                {looking
                  ? "Получаем отпечаток…"
                  : candidate
                    ? "Доверять и установить бота"
                    : draft.key
                      ? reserved
                        ? "Подготовить или запустить службу"
                        : "Установить бота"
                      : "Подключить VPS"}
              </button>
            )}
            {stage && <p role="status">{stage}</p>}

            <button
              type="button"
              className="link"
              data-vps-mode
              aria-expanded={!quick}
              onClick={() => {
                serial.current++;
                search(false);
                preview(undefined);
                resetLogin();
                choose("password");
                setQuick(!quick);
                fail("");
                finish(undefined);
              }}
            >
              {quick ? "Дополнительные настройки" : "Простая установка"}
            </button>
            {((report && (login || usingSaved)) || connected || installed) && (
              <button
                onClick={async () => {
                  if (await confirmAction("endSSH")) {
                    await api({ project, type: "disconnect" });
                    resetLogin();
                    window.dispatchEvent(new Event("dbm-panel"));
                  }
                }}
              >
                Завершить сеанс SSH
              </button>
            )}
            <div className="actions" hidden={quick}>
              <button
                data-verify-host
                className={quick ? "checkOnly" : "primary"}
                disabled={
                  busy ||
                  !draft.host ||
                  !draft.user ||
                  !draft.instance ||
                  looking ||
                  !!candidate ||
                  !draft.key
                }
                onClick={() => submit()}
              >
                {busy ? "Подождите…" : "Проверить и сохранить"}
              </button>
              {saved && (
                <button
                  disabled={busy}
                  onClick={async () => {
                    if (await confirmAction("forgetHost", draft.host))
                      await submit(true);
                  }}
                >
                  Забыть подключение на ПК
                </button>
              )}
            </div>
          </fieldset>
        </div>
        {error && <p role="alert">{error}</p>}
        {report && !installed && (
          <div className="vpsReport">
            <Detail caption="SSH проверен">
              <summary>SSH проверен · настройки сохранены</summary>
              <p>
                {report.os} · Node.js{" "}
                {report.node === "missing" ? "не найден" : report.node} · npm{" "}
                {report.npm ? "доступен" : "не найден"} · systemd{" "}
                {report.systemd ? "доступен" : "недоступен"}
              </p>
              <p>
                dbm@{draft.instance} ·{" "}
                {report.service === "active"
                  ? "служба активна"
                  : report.service === "inactive"
                    ? "служба неактивна или не установлена"
                    : report.service}
              </p>
              <code>{report.fingerprint}</code>
            </Detail>
          </div>
        )}
      </section>
    </section>
  );
}
