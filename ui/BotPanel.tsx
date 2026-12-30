import { Detail } from "./next/Detail";
import { inform } from "./ask";
import { confirmAction } from "./ask";
import { CurrentView } from "./next/views";
import { ContextBanner } from "./next/Section";
import { SlidersHorizontal } from "lucide-react";
import { Rail } from "./next/Rail";
import { HeadingSlot, TabRequest, destinations } from "./navigation";
import { PickerScope } from "./Picker";
import { Diagnostics } from "./Diagnostics";

import { Setup } from "./Setup";

import { tools } from "./navigation";

import { ChevronDown } from "lucide-react";
import { shortcuts, jump, Overview, Connection } from "./Overview";
import { Statistics } from "./Statistics";
import { Journal } from "./Journal";
import { People } from "./People";
import { Access } from "./Access";
import { Studio } from "./Studio";
import { MusicPanel } from "./MusicPanel";
import { showPublications } from "./features";
import { Sources } from "./Sources";
import { PublicationsPanel } from "./Publications";
import { VpsPanel } from "./VpsPanel";
import { RankingPanel } from "./Ranking";
import { CommunityPanel } from "./Community";

import { inviteOptions } from "../shared/bot";
import { Moderation } from "./Moderation";
import { ProfileEditor } from "./ProfileEditor";
import React, { useEffect, useRef, useState } from "react";
import { Play, Square, RotateCw, Copy, ExternalLink } from "lucide-react";
import type { BotAPI, Command, Status } from "../shared/bot";
import type { Project } from "../shared/api";
const labels = {
  offline: "Остановлен",
  connecting: "Подключение…",
  online: "В сети",
  failed: "Ошибка подключения",
};
export function BotPanel({
  settingsMenu,
  profile,
  onSections,
  project,
  api,
  onAvatar,
}: {
  settingsMenu: () => void;
  profile?: { status?: Status; checked?: number; guild?: string };
  onSections?: (project: number, online: boolean, music: boolean) => void;
  project: Project;
  api: BotAPI;
  onAvatar: (avatar: string | null, name: string | null) => void;
}) {
  const [state, set] = useState<Status | undefined>(() => profile?.status);
  React.useLayoutEffect(() => {
    if (profile && state) profile.status = state;
  }, [state, profile]);
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [notice, notify] = useState("");
  const [permissions, allow] = useState(3072);
  const ticket = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const id = project.id;
  const [chosen, choose] = useState(
    () => localStorage.getItem("server:" + id) || "",
  );
  useEffect(() => {
    let nextCheck = profile?.guild === chosen ? (profile?.checked ?? 0) : 0;
    let live = true,
      pending = false;
    async function refresh() {
      if (pending || Date.now() < nextCheck) return;
      pending = true;
      const version = ticket.current;
      try {
        const result = await api.command({
          project: id,
          type: "status",
          selectedGuild: chosen,
        });
        if (live && version === ticket.current) {
          nextCheck = Date.now() + (result.remoteConnected ? 9000 : 3000);
          if (profile) {
            profile.checked = nextCheck;
            profile.guild = chosen;
          }
          set(result);
          fail((old) =>
            old.startsWith("Не удалось обновить состояние бота.") ? "" : old,
          );
        }
      } catch {
        if (live)
          fail("Не удалось обновить состояние бота. Повторяем подключение…");
      } finally {
        pending = false;
      }
    }
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    void refresh();
    const updatePanel = () => {
      nextCheck = 0;
      if (profile) profile.checked = 0;
      void refresh();
    };
    window.addEventListener("dbm-panel", updatePanel);
    document.addEventListener("visibilitychange", visible);
    const timer = setInterval(visible, 3000);
    return () => {
      live = false;
      window.removeEventListener("dbm-panel", updatePanel);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [id, api, chosen, profile]);
  async function run(command: Command, done?: (text: string) => void) {
    lock(true);
    fail("");
    notify("");
    ticket.current++;
    try {
      const next = await api.command(command);
      set(next);
      if (command.type === "bind" && next.bot) {
        void inform("bind");
        navigate("settings/guide");
        localStorage.setItem("section:" + id, "settings/guide");
      }
      done?.(next.result ?? "Готово");
      onAvatar(next.bot?.avatar ?? null, next.bot?.name ?? null);
    } catch (e) {
      if (command.type === "bind") void inform("bindError");
      if (
        command.type === "memberAction" ||
        command.type === "memberInfo" ||
        command.type === "shield" ||
        command.type === "music" ||
        command.type === "feed" ||
        command.type === "schedule" ||
        command.type === "ranking" ||
        command.type === "xp" ||
        command.type === "community" ||
        command.type === "publish" ||
        command.type === "rules" ||
        command.type === "profile" ||
        command.type === "moderation" ||
        command.type === "importAudit"
      )
        throw e;
      fail(
        e instanceof Error
          ? e.message.split("Error: ").pop()!
          : "Не удалось выполнить операцию",
      );
    } finally {
      ticket.current++;
      lock(false);
    }
  }
  const [heading, setHeading] = useState<HTMLDivElement | null>(null);
  const [visit, bumpVisit] = useState(0);
  const [path, navigate] = useState(() => {
    const key = localStorage.getItem("section:" + id);
    return key === "community" ? "people" : key || "";
  });
  function switchGuild(value: string) {
    choose(value);
    localStorage.setItem("server:" + id, value);
    document.querySelector(".workspace>main")?.scrollTo(0, 0);
  }
  const [botPage, showBotPage] = useState("Профиль бота");
  const [view, setView] = useState("");
  const requested = path.split("/")[0];
  const [opened, remember] = useState<string[]>([]);

  const guild = state?.guilds.find((g) => g.id === chosen) ?? state?.guilds[0];
  useEffect(() => {
    if (state) onSections?.(id, !!guild, !!guild?.music);
  }, [id, !!state, !!guild, !!guild?.music, onSections]);
  const bot = state?.bot,
    servers = state?.servers ?? state?.guilds ?? [];
  const target = shortcuts.find(([key]) => key === requested);
  const route =
    !bot && requested === "settings"
      ? ""
      : target
        ? guild && (requested !== "music" || guild.music)
          ? requested
          : ""
        : ["vps", "settings", "health"].includes(requested)
          ? requested
          : "";
  const guideKey = "onboarding:" + id + ":" + bot?.id + ":return";
  const enabled =
    guild &&
    (
      {
        ranking: guild.modules.ranking.enabled,
        moderation: !!guild.policy?.enabled,
        statistics: !!guild.stats?.enabled,
        journal12: !!guild.journal?.enabled,
      } as Record<string, boolean>
    )[route];
  const title =
    route === "health"
      ? "Диагностика"
      : (target?.[1] ?? (route === "vps" ? "Личный VPS" : "Настройки бота"));
  useEffect(() => {
    function move(event: Event) {
      const key = (event as CustomEvent<string>).detail;
      const next = key === "invite" ? "settings" : key;
      localStorage.setItem("section:" + id, next);
      navigate(next);
      bumpVisit((n) => n + 1);
      document.querySelector(".workspace>main")?.scrollTo(0, 0);
    }
    window.addEventListener("workspace-route", move);
    return () => window.removeEventListener("workspace-route", move);
  }, [id]);
  useEffect(() => {
    if (!route || !state) return;
    remember((prev) => (prev.includes(route) ? prev : [...prev, route]));
  }, [route, guild?.id, !!state]);
  const active = state?.phase === "online" || state?.phase === "connecting";
  async function invite(copy: boolean) {
    if (!bot) return;
    try {
      await api.link(bot.id, permissions, copy);
      void inform(copy ? "copied" : "invite");
      notify(copy ? "Ссылка скопирована" : "Подтвердите установку в браузере");
    } catch {
      fail("Не удалось открыть приглашение");
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {!state && !error && <p>Загружаем профиль…</p>}
      {state && (
        <>
          {bot && (
            <Rail
              route={route}
              online={!!guild}
              music={!!guild?.music}
              settings={settingsMenu}
            />
          )}
          {route && (
            <div className="pageHeading">
              <div className="pagePath">
                <button onClick={() => jump("")}>
                  ← {target ? "Сервер" : project.name} /{" "}
                  {route === "music" || route === "statistics"
                    ? title
                    : "Настройки"}
                </button>
              </div>
              <div className="pageName">
                <h1>{route === "studio" ? "Редактор сообщений" : title}</h1>
                <div id="moduleControl" ref={setHeading} />
              </div>
              {enabled !== undefined &&
                !["moderation", "ranking"].includes(route) && (
                  <span className="moduleState" data-enabled={enabled}>
                    {enabled ? "Включено" : "Выключено"}
                  </span>
                )}
              <p className="pageSummary">
                {(
                  {
                    ranking:
                      "Участники получают опыт за сообщения и разговоры.",
                    moderation:
                      "Управляйте правилами чата и действиями модераторов.",
                    studio:
                      "Напишите сообщение и проверьте, как оно будет выглядеть в Discord.",
                    statistics: "Активность участников сервера",
                    music: "Управляйте воспроизведением музыки на сервере.",
                  } as Record<string, string>
                )[route] ?? destinations.find(([key]) => key === route)?.[3]}
              </p>
            </div>
          )}
          {bot && route && (
            <ContextBanner
              heading={guild?.name || project.name}
              server={
                guild && target
                  ? { id: guild.id, choices: servers, choose: switchGuild }
                  : undefined
              }
              sub={title + " / " + (view || target?.[3] || "Управление ботом")}
            />
          )}
          <CurrentView.Provider value={{ route, set: setView }}>
            <HeadingSlot.Provider value={heading}>
              <TabRequest.Provider
                value={path.includes("/") ? path + "/" + visit : path}
              >
                <div className="botWorkspace" data-view={route}>
                  {bot &&
                    route !== "settings" &&
                    sessionStorage.getItem(guideKey) && (
                      <div className="remoteHint guideReturn">
                        <span>Первоначальная настройка · {bot.name}</span>
                        <button onClick={() => jump("settings/guide")}>
                          Вернуться к мастеру
                        </button>
                        <button
                          onClick={() => {
                            sessionStorage.removeItem(guideKey);
                            bumpVisit((n) => n + 1);
                          }}
                        >
                          Скрыть
                        </button>
                      </div>
                    )}
                  {state.reserved && state.remoteError && route !== "vps" && (
                    <div className="remoteHint" role="status">
                      <span>{state.remoteError}</span>
                      <button onClick={() => jump("vps")}>Личный VPS</button>
                    </div>
                  )}
                  {route === "health" && (
                    <Diagnostics
                      api={api}
                      project={id}
                      state={state}
                      guild={guild}
                      key={guild?.id}
                    />
                  )}
                  <section className="botPanel">
                    <div className={!route ? "launchpad" : ""}>
                      {!route && (
                        <div className="serverHeading">
                          {guild ? (
                            <label className="guildSelect">
                              <select
                                aria-label="Сервер Discord"
                                value={guild.id}
                                onChange={(e) => switchGuild(e.target.value)}
                              >
                                {servers.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown size={25} />
                            </label>
                          ) : (
                            <h1>{project.name}</h1>
                          )}
                          {bot && (
                            <div className="statusLine">
                              <b>{bot.name}</b>
                              <span data-live={state.phase === "online"}>
                                {state.reserved
                                  ? state.remoteConnected
                                    ? "VPS · " + labels[state.phase]
                                    : "VPS · панель отключена"
                                  : state.phase === "online"
                                    ? "Бот в сети"
                                    : labels[state.phase]}
                              </span>
                              {!state.reserved && (
                                <>
                                  {" "}
                                  · Этот ПК{" "}
                                  {state.ping != null &&
                                    " · " + state.ping + " мс"}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      {bot && !route && (
                        <Detail
                          className="botControls"
                          caption="Управление ботом"
                        >
                          <summary>
                            <SlidersHorizontal size={18} />
                            Управление ботом
                          </summary>
                          {bot && (
                            <Connection
                              state={state}
                              label={labels[state.phase]}
                            />
                          )}
                          {bot && (
                            <div className="actions">
                              {!state.reserved && (
                                <button
                                  disabled={busy}
                                  className={
                                    active ? "stop20" : "primary start20"
                                  }
                                  onClick={async () =>
                                    (!active ||
                                      (await confirmAction("stopBot"))) &&
                                    run({
                                      type: active ? "stop" : "start",
                                      project: id,
                                    })
                                  }
                                >
                                  {active ? (
                                    <Square size={16} />
                                  ) : (
                                    <Play size={16} />
                                  )}
                                  {active ? "Остановить" : "Запустить"}
                                </button>
                              )}
                              <ProfileEditor
                                bot={bot}
                                busy={busy}
                                save={(changes) =>
                                  run({
                                    type: "profile",
                                    project: id,
                                    botId: bot.id,
                                    changes,
                                  })
                                }
                              />
                              {active && !state.reserved && (
                                <button
                                  className="start20"
                                  disabled={busy}
                                  onClick={() =>
                                    run({ type: "restart", project: id })
                                  }
                                >
                                  <RotateCw size={16} />
                                  Перезапустить
                                </button>
                              )}
                            </div>
                          )}
                          {bot && !route && (
                            <div className="deskLinks">
                              {tools.map(([key, title, Icon]) => (
                                <button key={key} onClick={() => jump(key)}>
                                  <Icon size={16} />
                                  {title}
                                </button>
                              ))}
                            </div>
                          )}
                        </Detail>
                      )}
                      {bot && !route && (
                        <Overview
                          key={guild?.id ?? "offline"}
                          guild={guild}
                          api={api}
                          project={id}
                        />
                      )}
                    </div>
                    <div id="module-settings">
                      {bot && route === "settings" && (
                        <Setup
                          invite={invite}
                          portal={() =>
                            void api
                              .portal()
                              .catch(() => fail("Не удалось открыть браузер"))
                          }
                          reopen={path === "settings/guide"}
                          selectGuild={switchGuild}
                          key={bot.id + ":" + guild?.id}
                          project={id}
                          state={state}
                          guild={guild}
                          busy={busy}
                          start={() => run({ type: "start", project: id })}
                        />
                      )}

                      {bot && route === "settings" && (
                        <section className="botProfile29">
                          <div className="actions">
                            {["Профиль бота", "Серверы Discord"].map(
                              (label) => (
                                <button
                                  key={label}
                                  data-bot-page
                                  aria-pressed={botPage === label}
                                  onClick={() => showBotPage(label)}
                                >
                                  {label}
                                </button>
                              ),
                            )}
                          </div>
                          {botPage === "Профиль бота" ? (
                            <div className="profilePreview">
                              {bot.avatar && <img src={bot.avatar} alt="" />}
                              <h2>{bot.name}</h2>
                              <ProfileEditor
                                bot={bot}
                                busy={busy}
                                save={(changes) =>
                                  run({
                                    type: "profile",
                                    project: id,
                                    botId: bot.id,
                                    changes,
                                  })
                                }
                              />
                            </div>
                          ) : (
                            <div>
                              <h2>Серверы Discord</h2>
                              {servers.map((s) => (
                                <p key={s.id}>{s.name}</p>
                              ))}
                              {!servers.length && (
                                <button onClick={() => inform("noGuilds")}>
                                  Серверы не найдены
                                </button>
                              )}
                            </div>
                          )}
                          {active && (
                            <p>
                              Для замены токена остановите бота. Имя и аватар
                              можно изменить в разделе «Профиль бота».
                            </p>
                          )}
                        </section>
                      )}
                      {!active && (
                        <TokenStep existing={!!bot} key={bot?.id || "new"}>
                          <summary>
                            {bot
                              ? "Заменить токен или отвязать"
                              : "Подключите своего бота"}
                          </summary>
                          <Detail>
                            <summary>Где взять токен</summary>
                            <p>
                              Откройте Discord Developer Portal, выберите
                              приложение или создайте его через New Application.
                              Перейдите в Bot и скопируйте токен. Не передавайте
                              его другим людям. Токен проверяется в Discord и
                              сохраняется зашифрованным в профиле Windows.
                            </p>
                          </Detail>
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              const token = input.current!.value.trim();
                              if (!token) {
                                fail("Введите токен бота.");
                                return;
                              }
                              input.current!.value = "";
                              void run({ type: "bind", project: id, token });
                            }}
                          >
                            <input
                              type="password"
                              aria-label="Токен бота"
                              placeholder="Вставьте токен бота"
                              autoComplete="off"
                              ref={input}
                              required
                              maxLength={256}
                            />
                            <div className="actions">
                              <button className="primary" disabled={busy}>
                                {busy ? "Подождите…" : "Проверить и сохранить"}
                              </button>
                              <button
                                type="button"
                                className="link"
                                onClick={() =>
                                  api
                                    .portal()
                                    .catch(() =>
                                      fail("Не удалось открыть браузер"),
                                    )
                                }
                              >
                                Developer Portal <ExternalLink size={16} />
                              </button>
                              {bot && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={async () => {
                                    if (await confirmAction("unlink"))
                                      void run({ type: "forget", project: id });
                                  }}
                                >
                                  Отвязать
                                </button>
                              )}
                            </div>
                          </form>
                        </TokenStep>
                      )}
                    </div>
                  </section>
                  <div id="module-vps">
                    <VpsPanel
                      visible={route === "vps"}
                      key={id}
                      project={id}
                      api={api.vps}
                      onOverview={() => jump("")}
                      connected={state.remoteConnected}
                      remoteError={state.remoteError}
                    />
                  </div>
                  {bot && (
                    <>
                      <section className="serverPages">
                        <div className="serverIntro">
                          <h2>Серверы Discord · {servers.length}</h2>
                          <p>
                            {active
                              ? "Введите /ping в канале и выберите «Проверить связь с ботом» у этого бота в подсказках Discord. Затем нажмите Enter. Обычный текст /ping бот не читает."
                              : "Запустите бота, чтобы получить список серверов."}
                          </p>
                        </div>
                        {state.guilds
                          .filter((g) => g.id === guild?.id)
                          .map((g) => (
                            <PickerScope
                              key={g.id}
                              guild={g.id}
                              project={id}
                              api={api}
                            >
                              <div className="guild">
                                <div className="serverIntro">
                                  <b>{g.name}</b> · {g.members} уч. ·{" "}
                                  {g.canSend
                                    ? "Основные права есть"
                                    : "Проверьте права на чтение и отправку"}
                                  <p>Без учёта исключений каналов</p>
                                </div>
                                {(route === "people" ||
                                  opened.includes("people")) && (
                                  <div
                                    hidden={route !== "people"}
                                    id="module-people"
                                  >
                                    <People
                                      key={"people" + id + ":" + g.id}
                                      bot={bot}
                                      g={g}
                                      request={(task) =>
                                        api.command({
                                          type: "people",
                                          project: id,
                                          guild: g.id,
                                          task,
                                        })
                                      }
                                      load={(template) =>
                                        api.command({
                                          type: "studio",
                                          project: id,
                                          guild: g.id,
                                          task: {
                                            op: "load",
                                            kind: "template",
                                            id: template,
                                          },
                                        })
                                      }
                                    />
                                    {g.modules.community &&
                                      (g.modules.community.welcome ||
                                        g.modules.community.farewell ||
                                        g.modules.community.initial ||
                                        g.modules.community.restore ||
                                        g.modules.community.restoreNick ||
                                        g.modules.community.roles.length ||
                                        g.modules.community.panel) && (
                                        <div id="module-community">
                                          <CommunityPanel
                                            server={g.name}
                                            data={g.modules}
                                            busy={busy}
                                            save={(settings) =>
                                              run({
                                                type: "community",
                                                project: id,
                                                guild: g.id,
                                                settings,
                                              })
                                            }
                                            publish={() =>
                                              run({
                                                type: "publish",
                                                project: id,
                                                guild: g.id,
                                              })
                                            }
                                          />
                                        </div>
                                      )}
                                  </div>
                                )}
                                {(route === "access" ||
                                  opened.includes("access")) && (
                                  <div
                                    hidden={route !== "access"}
                                    id="module-access"
                                  >
                                    <Access
                                      key={"access" + id + ":" + g.id}
                                      request={(task) =>
                                        api.command({
                                          type: "access",
                                          project: id,
                                          guild: g.id,
                                          task,
                                        })
                                      }
                                    />
                                  </div>
                                )}
                                {(route === "studio" ||
                                  opened.includes("studio")) && (
                                  <div
                                    hidden={route !== "studio"}
                                    id="module-studio"
                                  >
                                    <Studio
                                      key={"studio" + id + ":" + g.id}
                                      bot={bot}
                                      g={g}
                                      request={(task) =>
                                        api.command({
                                          type: "studio",
                                          project: id,
                                          guild: g.id,
                                          task,
                                        })
                                      }
                                    />
                                  </div>
                                )}
                                {g.music &&
                                  (route === "music" ||
                                    opened.includes("music")) && (
                                    <div
                                      hidden={route !== "music"}
                                      id="module-music"
                                    >
                                      <MusicPanel
                                        key={"music" + id + g.id}
                                        text={g.modules.channels}
                                        status={g.music}
                                        channels={
                                          g.musicChannels ??
                                          g.modules.voiceChannels
                                        }
                                        roles={g.modules.roles}
                                        busy={busy}
                                        run={(music) =>
                                          run({
                                            type: "music",
                                            project: id,
                                            guild: g.id,
                                            music,
                                          })
                                        }
                                      />
                                    </div>
                                  )}
                                {showPublications && g.sources && (
                                  <Sources
                                    status={g.sources}
                                    channels={g.modules.channels}
                                    roles={g.modules.roles}
                                    busy={busy}
                                    run={(command) =>
                                      run({
                                        type: "feed",
                                        project: id,
                                        guild: g.id,
                                        command,
                                      })
                                    }
                                  />
                                )}
                                {showPublications && (
                                  <PublicationsPanel
                                    channels={g.modules.channels}
                                    roles={g.modules.roles}
                                    items={g.publications ?? []}
                                    busy={busy}
                                    run={(plan) =>
                                      run({
                                        type: "schedule",
                                        project: id,
                                        guild: g.id,
                                        plan,
                                      })
                                    }
                                  />
                                )}
                                {(route === "ranking" ||
                                  opened.includes("ranking")) && (
                                  <div
                                    hidden={route !== "ranking"}
                                    id="module-ranking"
                                  >
                                    <RankingPanel
                                      data={g.modules}
                                      busy={busy}
                                      save={(ranking, photo) =>
                                        run({
                                          type: "ranking",
                                          project: id,
                                          guild: g.id,
                                          ranking,
                                          photo,
                                        })
                                      }
                                      setXP={(user, xp) =>
                                        run({
                                          type: "xp",
                                          project: id,
                                          guild: g.id,
                                          user,
                                          xp,
                                        })
                                      }
                                    />
                                  </div>
                                )}

                                {(route === "statistics" ||
                                  opened.includes("statistics")) && (
                                  <div
                                    hidden={route !== "statistics"}
                                    id="module-statistics"
                                  >
                                    <Statistics
                                      key={"stats" + id + g.id}
                                      g={g}
                                      request={async (task) => {
                                        const next = await api.command({
                                          type: "stats",
                                          project: id,
                                          guild: g.id,
                                          task,
                                        });
                                        if (task.op === "save") {
                                          ticket.current++;
                                          set(next);
                                        }
                                        return next;
                                      }}
                                    />
                                  </div>
                                )}
                                {(route === "journal12" ||
                                  opened.includes("journal12")) && (
                                  <div
                                    hidden={route !== "journal12"}
                                    id="module-journal12"
                                  >
                                    <Journal
                                      guild={g}
                                      request={async (task) => {
                                        const version = ticket.current;
                                        const next = await api.command({
                                          type: "journal",
                                          project: id,
                                          guild: g.id,
                                          task,
                                        });
                                        if (
                                          task.op === "save" &&
                                          ticket.current === version
                                        ) {
                                          ticket.current++;
                                          set(next);
                                        }
                                        return next;
                                      }}
                                    />
                                  </div>
                                )}
                                {(route === "moderation" ||
                                  opened.includes("moderation")) && (
                                  <div
                                    hidden={route !== "moderation"}
                                    id="module-moderation"
                                  >
                                    <Moderation
                                      act={(a, done) =>
                                        run(
                                          { ...a, project: id, guild: g.id },
                                          done,
                                        )
                                      }
                                      saveRules={(rules) =>
                                        run({
                                          type: "rules",
                                          project: id,
                                          guild: g.id,
                                          rules,
                                        })
                                      }
                                      load={() =>
                                        run({
                                          type: "importAudit",
                                          project: id,
                                          guild: g.id,
                                        })
                                      }
                                      guild={g}
                                      busy={busy}
                                      save={(policy) =>
                                        run({
                                          type: "moderation",
                                          project: id,
                                          guild: g.id,
                                          policy,
                                        })
                                      }
                                    />
                                  </div>
                                )}
                              </div>
                            </PickerScope>
                          ))}
                        <div id="module-invite">
                          <section className="inviteCard">
                            <Detail>
                              <summary>Добавить на сервер</summary>
                              <p>
                                Откройте приглашение сами или отправьте ссылку
                                владельцу сервера. Для установки другом включите
                                Public Bot в настройках Discord.
                              </p>
                              <p>
                                Для /mod clear нужны история и управление
                                сообщениями. На уже подключённом сервере
                                настройте права роли бота в Discord.
                              </p>
                              <Detail>
                                <summary>Права для приглашения</summary>
                                {inviteOptions.map(([bit, label]) => (
                                  <label
                                    className="check permissionRow"
                                    key={bit}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={!!(permissions & bit)}
                                      onChange={() => allow(permissions ^ bit)}
                                    />
                                    {label}
                                  </label>
                                ))}
                              </Detail>
                              <div className="actions">
                                <button
                                  className="primary"
                                  onClick={() => invite(false)}
                                >
                                  Добавить на сервер <ExternalLink size={16} />
                                </button>
                                <button onClick={() => invite(true)}>
                                  <Copy size={16} />
                                  Скопировать ссылку
                                </button>
                              </div>
                              <output>{notice}</output>
                            </Detail>
                          </section>
                        </div>
                      </section>
                    </>
                  )}
                  {state.logs.length > 0 && (
                    <Detail caption="Журнал сеанса" id="sessionLog">
                      <summary>Журнал сеанса · {state.logs.length}</summary>
                      {state.logs.map((x, i) => (
                        <p className="entry" key={i}>
                          {x}
                        </p>
                      ))}
                    </Detail>
                  )}{" "}
                </div>
              </TabRequest.Provider>
            </HeadingSlot.Provider>
          </CurrentView.Provider>
        </>
      )}
    </>
  );
}

function TokenStep({
  existing,
  children,
}: {
  existing: boolean;
  children: React.ReactNode;
}) {
  if (existing)
    return (
      <Detail caption="Подключить бота" className="tokenSetup">
        {children}
      </Detail>
    );
  return (
    <section className="guide29 tokenSetup">
      <div className="setupProgress">
        <span>Шаг 2 из 6</span>
        <progress max={6} value={2} aria-label="Настройка бота" />
      </div>
      <h2>Подключите бота Discord</h2>
      <p>
        Вставьте токен из раздела Bot. Он будет проверен перед сохранением.
        Пароль от Discord не нужен.
      </p>
      {React.Children.toArray(children).slice(1)}
    </section>
  );
}
