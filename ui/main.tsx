import { Detail } from "./next/Detail";
import { confirmAction } from "./ask";
import { ContextBanner } from "./next/Section";
import { Rail } from "./next/Rail";

import { Settings } from "./Settings";
import { Backups } from "./Backups";
import { BotPanel } from "./BotPanel";
import type { BotAPI } from "../shared/bot";
import React, { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Trash2,
  Plus,
  Bot,
  ChevronsUpDown,
  ChevronRight,
  Check,
  X,
} from "lucide-react";
import type { Execute, Action, Snapshot } from "../shared/api";
import { Appearance } from "./Appearance";
import "./style.css";
import "./overview.css";
import "./workspace.css";
import "./controls.css";
import "./appearance20.css";
import "./modules20.css";
import { localLook, style } from "./ThemeTools";
import { pages, jump } from "./navigation";
import "./shell.css";

import "./sections.css";
import "./workspaces.css";
import "./desk.css";
import "./next/theme.css";
import "./next/kit.css";
import "./next/rail.css";
import "./next/home.css";
import "./next/guide.css";
import "./next/sections.css";
import "./next/details.css";
import { Finder } from "./Finder";
declare global {
  interface Window {
    manager: {
      backup: import("../shared/backup").BackupAPI;
      fleet?: () => Promise<import("../shared/api").Fleet>;
      retryCore?: () => Promise<void>;
      saveReport: (checks: Record<string, string>) => Promise<boolean>;
      audioCheck: () => Promise<number>;
      zoom?: (n: number) => void;
      desktop: import("../shared/desktop").DesktopAPI;
      execute: Execute;
      bot: BotAPI;
    };
  }
}

function Avatar({ project }: { project: Snapshot["projects"][number] }) {
  const [failed, setFailed] = useState("");
  return project.avatar && project.avatar !== failed ? (
    <img
      className="projectAvatar"
      loading="lazy"
      decoding="async"
      src={project.avatar}
      alt={project.botName || project.name}
      onError={() => setFailed(project.avatar!)}
    />
  ) : (
    <span>{Array.from(project.botName || project.name)[0].toUpperCase()}</span>
  );
}
const projectState = {
  online: "В сети",
  connecting: "Подключается",
  offline: "Остановлен",
  vps: "На VPS",
  failed: "Ошибка запуска",
};
function App() {
  const [systemLight, setSystemLight] = useState(
    () => matchMedia("(prefers-color-scheme: light)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: light)");
    const update = () => setSystemLight(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [look, apply] = useState(localLook);
  useEffect(() => window.manager.zoom?.(look.scale), [look.scale]);
  const [fleet, report] = useState<import("../shared/api").Fleet>({});
  useEffect(() => {
    let pending = false,
      active = true;
    const poll = async () => {
      if (pending || document.hidden || !window.manager.fleet) return;
      pending = true;
      try {
        const next = await window.manager.fleet();
        if (active)
          report((old) => {
            const ids = Object.keys(next);
            return ids.length === Object.keys(old).length &&
              ids.every((id) => old[Number(id)] === next[Number(id)])
              ? old
              : next;
          });
      } catch {
        // Keep the last known status until the next successful poll.
      } finally {
        pending = false;
      }
    };
    void poll();
    document.addEventListener("visibilitychange", poll);
    const timer = setInterval(poll, 5000);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", poll);
      clearInterval(timer);
    };
  }, []);
  const [state, setState] = useState<Snapshot>();
  const profile = React.useMemo(() => ({}), [state?.selected]);
  const [sections, setSections] = useState<{
    project: number;
    online: boolean;
    music: boolean;
  }>();
  const onSections = React.useCallback(
    (project: number, online: boolean, music: boolean) =>
      setSections({ project, online, music }),
    [],
  );
  const projects = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(
    () => Number(localStorage.getItem("lastPage")) || 0,
  );
  useEffect(() => localStorage.setItem("lastPage", String(page)), [page]);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  async function run(action: Action) {
    try {
      setState(await window.manager.execute(action));
      setError("");
      return true;
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message.split("Error: ").pop()!
          : "Ошибка операции",
      );
      return false;
    }
  }
  useEffect(() => {
    void run({ type: "read" });
  }, []);
  const [core, coreState] = useState("online");
  useEffect(() => {
    let timer: number | undefined;
    const update = (event: Event) => {
      const phase = (event as CustomEvent<string>).detail;
      window.clearTimeout(timer);
      coreState(phase);
      if (phase === "ready") {
        void run({ type: "read" });
        timer = window.setTimeout(() => coreState("online"), 5000);
      }
    };
    window.addEventListener("dbm-core", update);
    return () => {
      window.removeEventListener("dbm-core", update);
      window.clearTimeout(timer);
    };
  }, []);
  const recovery = core !== "online" && (
    <div role="status" className="coreRecovery">
      {core === "ready"
        ? "Связь восстановлена. Проверьте последние изменения."
        : core === "failed"
          ? "Не удалось восстановить ядро. Проверьте свободное место на диске."
          : "Восстанавливаем связь с ядром…"}
      {core === "failed" && (
        <button onClick={() => void window.manager.retryCore?.()}>
          Повторить запуск
        </button>
      )}
    </div>
  );
  if (!state)
    return (
      <main>
        {recovery}
        {error || "Загружаем проекты…"}
        {error && (
          <div
            data-theme="dark"
            style={{ overflow: "auto", maxHeight: "80vh" }}
          >
            <Backups projects={[]} />
          </div>
        )}
        {error && (
          <button onClick={() => run({ type: "read" })}>Повторить</button>
        )}
      </main>
    );
  const current = state.projects.find((x) => x.id === state.selected);
  const available =
    current && sections?.project === current.id ? sections : undefined;
  const online =
    !!current &&
    (available?.online ??
      (fleet[current.id] === "online" || fleet[current.id] === "vps"));
  const add = () => {
    setError("");
    dialog.current?.showModal();
  };
  const select = async (id: number) => {
    if (await run({ type: "select", id })) setPage(0);
  };
  function go(key: string) {
    if (key.startsWith("app")) {
      const index = Number(key.slice(3));
      if (index === 0) {
        jump("");
        if (current) localStorage.removeItem("section:" + current.id);
      }
      setPage(index);
    } else if (current) {
      if (page === 0) jump(key);
      else {
        localStorage.setItem("section:" + current.id, key);
        setPage(0);
      }
    }
    document.querySelector(".workspace>main")?.scrollTo(0, 0);
  }
  return (
    <div
      className={"app workspace minimal nextUI" + (look.motion ? "" : " still")}
      data-theme={state.theme}
      data-palette={
        state.theme === "system"
          ? systemLight
            ? "light"
            : "dark"
          : state.theme
      }
      data-wall={look.mode !== "Тема"}
      style={style(look, state.accent)}
    >
      {recovery}
      {page > 0 && (
        <Rail
          route="preferences"
          online={online}
          hasProject={!!current}
          music={available?.music ?? true}
          go={(key) => go(key || "app0")}
          settings={() => go("app4")}
        />
      )}
      <header className="workspaceTop" aria-label="Навигация">
        <Finder
          go={go}
          project={!!current}
          online={online}
          music={available?.music ?? true}
        />
        <div className="rail">
          <button
            className="projectSwitch"
            title="Выбрать проект"
            aria-pressed={!!current}
            onClick={() => projects.current?.togglePopover()}
          >
            {current ? <Avatar project={current} /> : <Bot size={19} />}
            <span>{current?.botName || current?.name || "Проекты"}</span>
            <ChevronsUpDown size={15} />
          </button>
          <div className="projectList" popover="auto" ref={projects}>
            {state.projects.map((x) => (
              <button
                key={x.id}
                title={x.name}
                aria-pressed={x.id === state.selected}
                onClick={() => {
                  projects.current?.hidePopover();
                  void select(x.id);
                }}
              >
                <Avatar project={x} />
                <span>{x.name}</span>
                <i className="healthDot" data-phase={fleet[x.id]} />
              </button>
            ))}
            <button
              title="Создать проект"
              onClick={() => {
                projects.current?.hidePopover();
                add();
              }}
            >
              <Plus size={18} />
              Создать проект
            </button>
          </div>
        </div>
      </header>
      <main
        key={page + ":" + state.selected}
        onClickCapture={(e) => {
          if (
            (e.target as Element).closest(
              ".chapter>.modtabs button, .chapter .drill, .setupHint button,.composeNav button",
            )
          )
            e.currentTarget.scrollTo(0, 0);
        }}
      >
        <article>
          {page > 0 && (
            <>
              <div className="pageHeading">
                <div className="pageName">
                  <h1>Настройки</h1>
                </div>
              </div>
              <ContextBanner
                heading={
                  current?.botName || current?.name || "Discord Bot Manager"
                }
                sub={"Этот компьютер / " + pages[page][0]}
              />
            </>
          )}
          {page > 0 && (
            <div
              className="preferencesNav"
              role="navigation"
              aria-label="На этом компьютере"
            >
              {[4, 2, 1, 3].map((i) => {
                const [name] = pages[i];
                return (
                  <button
                    key={name}
                    onClick={() => go("app" + i)}
                    aria-current={page === i ? "page" : undefined}
                  >
                    {(
                      { 1: "Проекты", 2: "Оформление", 3: "Копии" } as Record<
                        number,
                        string
                      >
                    )[i] ?? name}
                  </button>
                );
              })}
            </div>
          )}
          {error && !dialog.current?.open && <p role="alert">{error}</p>}
          {page === 4 && (
            <Settings
              projects={state.projects}
              guide={() => (current ? go("settings/guide") : add())}
            />
          )}
          {page === 3 && <Backups projects={state.projects} />}
          {page === 0 && (
            <>
              {current ? (
                <BotPanel
                  profile={profile}
                  onSections={onSections}
                  settingsMenu={() => go("app4")}
                  key={current.id}
                  project={current}
                  api={window.manager.bot}
                  onAvatar={(avatar, botName) =>
                    setState(
                      (prev) =>
                        prev && {
                          ...prev,
                          projects: prev.projects.map((x) =>
                            x.id === current.id ? { ...x, avatar, botName } : x,
                          ),
                        },
                    )
                  }
                />
              ) : (
                <section className="hero firstRun">
                  <h1>Настройте первого бота</h1>
                  <p>
                    Проект хранит настройки одного бота. Мастер поможет
                    подключить его к Discord и проверить работу на сервере.
                  </p>
                  <ol>
                    <li>Создайте проект и подключите бота по токену</li>
                    <li>Пригласите бота на сервер и проверьте права</li>
                    <li>Выберите функции и проверьте ответ на /ping</li>
                  </ol>
                  <button className="primary" onClick={add}>
                    <Plus size={18} />
                    Новый проект
                  </button>
                  <button className="restoreProject" onClick={() => go("app3")}>
                    Восстановить из копии
                  </button>
                </section>
              )}
            </>
          )}
          {page === 1 && (
            <>
              <h1>Мои проекты</h1>
              <Detail>
                <summary>Первый запуск</summary>
                <p>Подключите бота к серверу.</p>
                <ol>
                  <li>Создайте проект</li>
                  <li>Добавьте токен в настройках бота</li>
                  <li>Откройте приглашение и выберите сервер Discord</li>
                </ol>
                <button
                  onClick={(e) => {
                    e.currentTarget.closest("dialog")?.close();
                    add();
                  }}
                >
                  Новый проект
                </button>
              </Detail>
              <p>Проектов на этом компьютере · {state.projects.length}</p>
              <section className="projectShelf">
                <button className="primary" onClick={add}>
                  <Plus size={18} /> Новый проект
                </button>
                {state.projects.map((x) => (
                  <div className="projectRow" key={x.id}>
                    <button className="project" onClick={() => select(x.id)}>
                      <Avatar project={x} />
                      <span>
                        <b>{x.name}</b>
                        <small>
                          {x.botName || "Подключить бота"}
                          {x.id === state.selected ? " · выбран" : ""}
                        </small>
                      </span>
                      <em
                        className="projectPhase"
                        data-live={fleet[x.id] === "online"}
                      >
                        {x.botName
                          ? (projectState[fleet[x.id]] ?? "Проверяем…")
                          : "Без бота"}
                      </em>
                      {x.id === state.selected ? <Check /> : <ChevronRight />}
                    </button>
                    <Detail
                      caption={x.botName ? x.name + " · " + x.botName : x.name}
                    >
                      <summary>Сведения</summary>
                      <p>
                        Этот компьютер ·{" "}
                        {x.botName
                          ? (projectState[fleet[x.id]] ?? "Проверяем…")
                          : "Без бота"}
                      </p>
                      <button
                        disabled={x.id === state.selected}
                        onClick={(e) => {
                          e.currentTarget.closest("dialog")?.close();
                          void select(x.id);
                        }}
                      >
                        Выбрать проект
                      </button>
                    </Detail>
                    <button
                      className="deleteProject"
                      title={"Удалить проект " + x.name}
                      onClick={async () => {
                        if (await confirmAction("deleteProject", x.name))
                          void run({ type: "delete", id: x.id });
                      }}
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                ))}
              </section>
            </>
          )}
          {page === 2 && (
            <Appearance
              look={look}
              apply={(next) => {
                try {
                  localStorage.setItem("appearance20", JSON.stringify(next));
                  apply(next);
                } catch {
                  setError(
                    "Нет места для темы. Выберите изображение меньшего размера.",
                  );
                }
              }}
              state={state}
              save={(theme, accent) =>
                run({ type: "appearance", theme, accent })
              }
            />
          )}
        </article>
      </main>
      <dialog
        className="projectCreation24"
        ref={dialog}
        onClose={() => setError("")}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            if (
              await run({
                type: "create",
                name: String(new FormData(form).get("name")),
              })
            ) {
              form.reset();
              dialog.current?.close();
              setPage(0);
            }
          }}
        >
          <button
            className="close"
            type="button"
            aria-label="Закрыть"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
          <h2>Новый проект</h2>
          <p>Шаг 1 из 6 · Профиль</p>
          <p>Введите только название, без токена бота.</p>
          <label>
            Название
            <input
              name="name"
              required
              maxLength={40}
              autoFocus
              placeholder="Например, Nova"
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary">Создать проект</button>
        </form>
      </dialog>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
