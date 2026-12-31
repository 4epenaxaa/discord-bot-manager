import { directoryFor } from "./directory";
import { listen, outcome } from "./interaction";
import { installGate } from "./gate";
import { attachPeople } from "./peopleService";
import { accessPage } from "./access";
import { styledPost } from "./studioModules";
import { publishLetter } from "./studioPublish";
import { studioCommand } from "./studioCommand";
import { attachStudio } from "./studioControls";
import { attachStatsCommands, syncStats } from "./statsCommands";
import { dashboard } from "./statsDashboard";
import { range, validateStats } from "../shared/stats";
import { collectStats } from "./statsCollector";
import { progress, formatVoiceTime } from "../shared/ranking";
import { punish } from "./punishments";
import { activate } from "./raid";
import { historyText } from "./memberInfo";
import { restoreMessage } from "./journalMessage";
import { validateJournal, destinations } from "../shared/journal";
import { archive } from "./journalArchive";
import { attachDelivery } from "./journalDelivery";
import { collect } from "./collector";
import { Music } from "./music";
import { feedAction } from "./feedAction";
import { post } from "./post";
import { attachRanking, award, configureRanking } from "./ranking";
import { channel, saveCommunity, publish } from "./community";
import { choices, makeClient } from "./client";
import { attachAutomod, validateRules } from "./automod";
import { attachAudit, importAudit, canAudit } from "./audit";
import { attachModeration, configure } from "./moderation";
import { ChannelType, Client, Events } from "discord.js";
import { discordProfile } from "./profile";
import { Credentials } from "./credentials";
import type { Command, Status } from "../shared/bot";
type Session = {
  people?: ReturnType<typeof attachPeople>;
  stats?: ReturnType<typeof collectStats>;
  music?: Music;
  dispose?: () => void;
  client?: Client;
  logs: string[];
  failed?: boolean;
  retry?: NodeJS.Timeout;
  attempts?: number;
};
export class Bots {
  private limit = 40;
  // Only the desktop owns retries. On a VPS systemd supervises the process.
  recovery?: {
    notify: (project: number, id?: string) => void;
    allowed: (project: number, id: string) => boolean;
    delays: number[];
  };
  private cancel(key: number, session: Session) {
    clearTimeout(session.retry);
    session.retry = undefined;
    session.attempts = 0;
    this.recovery?.notify(key);
  }
  async recover(key: number, id: string) {
    if (
      !this.recovery?.allowed(key, id) ||
      this.credentials.find(key)?.id !== id ||
      this.sessions.get(key)?.client ||
      this.busy.has(key)
    )
      return false;
    await this.execute({ type: "start", project: key });
    return true;
  }
  setLogLimit(limit: number) {
    if (![20, 40, 100, 250].includes(limit)) return;
    this.limit = limit;
    for (const s of this.sessions.values())
      s.logs.length = Math.min(limit, s.logs.length);
  }
  private sessions = new Map<number, Session>();
  private busy = new Set<number>();
  constructor(
    private credentials: Credentials,
    private vault: (op: "seal" | "open", value: string) => Promise<string>,
    private create: (
      token: string,
      configs: import("../shared/modules").Modules[],
    ) => Client | Promise<Client> = makeClient,
    private request = fetch,
  ) {}
  closeMusic() {
    for (const session of this.sessions.values()) session.music?.close();
  }
  assertStopped(id: number) {
    if (this.busy.has(id) || this.sessions.get(id)?.client)
      throw Error("Сначала остановите локального бота.");
  }
  releaseProject(id: number) {
    if (this.busy.has(id) || this.sessions.get(id)?.client)
      throw Error(
        "Перед удалением остановите бота и дождитесь завершения операций.",
      );
    const session = this.sessions.get(id);
    if (session) this.cancel(id, session);
    this.sessions.delete(id);
  }
  async execute(cmd: Command): Promise<Status> {
    const key = cmd.project;
    if (!Number.isSafeInteger(key)) throw Error("Не выбран проект");
    const session: Session = this.sessions.get(key) ?? { logs: [] };
    this.sessions.set(key, session);
    if (cmd.type === "status")
      return this.snapshot(key, session, cmd.selectedGuild);
    if (cmd.type === "directory") {
      const guild = session.client?.guilds.cache.get(cmd.guild);
      if (!guild) throw Error("Сервер недоступен");
      const directory =
        cmd.kind === "Предупреждения"
          ? this.credentials.history
              .scope(key, guild.client.user.id, guild.id)
              .warningsFor(cmd.query)
              .map((x) => ({
                id: x.event,
                name:
                  new Date(x.created).toLocaleString("ru") +
                  " · " +
                  (x.reason || "Без причины"),
              }))
          : await directoryFor(guild, cmd.kind, cmd.query);
      return { phase: this.phase(key), logs: [], guilds: [], directory };
    }
    if (this.busy.has(key)) throw Error("Дождитесь окончания операции");
    this.busy.add(key);
    const log = (text: string) => {
      session.logs.unshift(new Date().toLocaleTimeString("ru") + " · " + text);
      session.logs.length = Math.min(this.limit, session.logs.length);
    };
    try {
      switch (cmd.type) {
        case "music":
        case "ranking":
        case "xp":
        case "feed":
        case "schedule":
        case "community":
        case "publish":
        case "rules":
        case "importAudit":
        case "memberAction":
        case "people":
        case "access":
        case "studio":
        case "stats":
        case "journal":
        case "shield":
        case "memberInfo":
        case "moderation": {
          const client = session.client;
          const guild = client?.guilds.cache.get(cmd.guild);
          if (!client?.isReady() || !guild)
            throw Error("Сначала подключитесь к серверу");
          if (cmd.type === "music") {
            if (!session.music) throw Error("Запустите бота");
            const room = session.music.room(guild);
            if (cmd.music.action === "search")
              await room.browse(cmd.music.query, false, true);
            else if (cmd.music.action === "import")
              await room.importList(cmd.music.name, cmd.music.url);
            else room.act(cmd.music);
            break;
          }
          const auditScope = this.credentials.history.scope(
            key,
            client.user.id,
            cmd.guild,
          );
          if (cmd.type === "people") {
            if (!session.people) throw Error("Перезапустите бота");
            return {
              ...this.snapshot(key, session),
              people: await session.people.execute(guild, cmd.task),
            };
          }
          if (cmd.type === "access")
            return {
              ...this.snapshot(key, session),
              access: await accessPage(guild, auditScope, cmd.task, () =>
                session.music?.room(guild).status(),
              ),
            };
          if (cmd.type === "studio") {
            const result = await studioCommand(
              guild,
              auditScope,
              cmd.task,
              this.credentials.history.publications,
              key,
            );
            return { ...this.snapshot(key, session), ...result };
          }
          if (cmd.type === "stats") {
            const task = cmd.task;
            let result = "";
            if (task.op === "save") {
              validateStats(task.config);
              if (task.config.enabled && task.config.reports.length)
                channel(guild, task.config.channel);
              range(task.period, task.config.zone);
              if (task.config.enabled || auditScope.modules().stats?.enabled)
                await syncStats(guild, task.config.enabled);
              if (!task.config.enabled) session.stats?.stop(guild.id);
              auditScope.saveModules(
                { ...auditScope.modules(), stats: task.config },
                "Настройки статистики изменены",
              );
              auditScope.state("stats-since", String(Date.now()));
              result = "Настройки сохранены.";
            } else if (task.op === "reset") {
              range(task.period, auditScope.modules().stats?.zone ?? 0);
              if (task.confirm !== "СБРОСИТЬ")
                throw Error("Подтвердите сброс.");
              session.stats?.stop(guild.id);
              auditScope.stats.reset();
              result = "Статистика очищена.";
            }
            return {
              ...this.snapshot(key, session),
              result,
              stats: dashboard(guild, auditScope, task),
            };
          }
          if (cmd.type === "journal") {
            const task = cmd.task;
            let result = "";
            if (task.op === "recent")
              return {
                phase: "online",
                guilds: [],
                logs: [],
                recentEvents: auditScope.journal.recentEvents(),
              };
            if (task.op === "export")
              return {
                phase: "online",
                guilds: [],
                logs: [],
                batch: auditScope.journal.rows(task.filter, 200),
              };
            if (task.op === "file")
              return {
                phase: "online",
                guilds: [],
                logs: [],
                media: auditScope.journal.file(task.seq),
              };
            if (task.op === "clear") {
              result =
                "Удалено событий · " + auditScope.journal.clear(task.category);
            } else if (task.op === "save") {
              validateJournal(task.config);
              const prev = auditScope.modules();
              for (const dest of destinations(task.config))
                if (task.config.enabled) {
                  const ch = channel(guild, dest);
                  if (!ch.permissionsFor(guild.members.me!).has("EmbedLinks"))
                    throw Error(
                      "Для канала " +
                        ch.name +
                        " разрешите встраивание ссылок.",
                    );
                }
              auditScope.saveModules(
                { ...prev, journal: task.config },
                "Настройки аудита сервера изменены",
              );
              if (
                !task.config.enabled ||
                (
                  ["excludeUsers", "excludeRoles", "excludeChannels"] as const
                ).some(
                  (k) =>
                    JSON.stringify(prev.journal?.[k]) !==
                    JSON.stringify(task.config[k]),
                ) ||
                JSON.stringify(prev.journal?.routes) !==
                  JSON.stringify(task.config.routes) ||
                JSON.stringify(prev.journal?.alarms) !==
                  JSON.stringify(task.config.alarms)
              )
                auditScope.journal.cancelPending();
              auditScope.journal.cleanup(task.config);
              result = "Настройки сохранены.";
            } else if (task.op === "restore")
              result = await restoreMessage(guild, auditScope, task.seq);
            else if (task.op !== "list")
              throw Error("Неизвестная операция аудита.");
            return {
              ...this.snapshot(key, session),
              result,
              page: auditScope.journal.page(
                task.op === "list" || task.op === "restore"
                  ? task.filter
                  : task.op === "clear"
                    ? { category: task.category }
                    : {},
              ),
            };
          }
          if (cmd.type === "shield") {
            const result = await activate(
              guild,
              auditScope,
              cmd.enabled,
              "Приложение",
            );
            return { ...this.snapshot(key, session), result };
          }
          if (cmd.type === "memberAction" || cmd.type === "memberInfo") {
            const id = cmd.type === "memberInfo" ? cmd.user : cmd.request.user;
            if (!/^\d{16,22}$/.test(id)) throw Error("Выберите участника.");
            if (cmd.type === "memberInfo") {
              const m = await guild.members.fetch(id).catch(() => null);
              const xp = auditScope.scores.get(id)?.xp ?? 0;
              const counts = auditScope.counts(id);
              const result = [
                m?.displayName ?? "Нет имени",
                m
                  ? "Регистрация · " + m.user.createdAt.toLocaleDateString("ru")
                  : "Участник вне сервера или недоступен",
                m?.joinedAt
                  ? "На сервере с " + m.joinedAt.toLocaleDateString("ru")
                  : "",
                "Уровень " +
                  progress(xp, auditScope.modules().ranking).level +
                  " · " +
                  xp +
                  " XP",
                "Голос · " + formatVoiceTime(auditScope.voiceTime.total(id)),
                "Предупреждений · " +
                  auditScope.warnings(id) +
                  " · мутов · " +
                  counts.mutes +
                  " · банов · " +
                  counts.bans,
                historyText(auditScope, id, false),
              ]
                .filter(Boolean)
                .join("\n");
              return { ...this.snapshot(key, session), result };
            }
            if (!auditScope.policy().enabled)
              throw Error("Сначала включите модерацию.");
            const result = await punish(
              guild,
              auditScope,
              cmd.request,
              "Приложение",
            );
            return { ...this.snapshot(key, session), result };
          }
          if (cmd.type === "ranking") {
            await configureRanking(guild, auditScope, cmd.ranking, cmd.photo);
            break;
          }
          if (cmd.type === "xp") {
            if (
              !auditScope.modules().ranking.enabled ||
              !/^\d{16,22}$/.test(cmd.user)
            )
              throw Error("Включите рейтинг и выберите участника.");
            const member = await guild.members
              .fetch(cmd.user)
              .catch(() => null);
            if (!member || member.user.bot || member.pending)
              throw Error("Участник недоступен.");
            await award(auditScope, member, "set", "", Date.now(), cmd.xp);
            break;
          }
          if (cmd.type === "feed") {
            await feedAction(
              this.credentials.feeds,
              this.vault,
              key,
              guild,
              cmd.command,
              auditScope,
            );
            break;
          }
          if (cmd.type === "schedule") {
            const queue = this.credentials.history.publications;
            const plan = cmd.plan;
            if ("draft" in plan) {
              const dest = channel(guild, plan.draft.channel);
              // Validate the scheduled message and permissions before saving.
              post(
                guild,
                dest,
                plan.draft.content,
                plan.draft.layout,
                plan.action === "test",
              );
              if (plan.action === "test") {
                await dest.send(
                  styledPost(
                    guild,
                    auditScope,
                    dest,
                    plan.draft.content,
                    plan.draft.layout,
                    plan.draft.files,
                    true,
                  ),
                );
                break;
              }
              queue.add(key, client.user.id, guild.id, plan.draft);
            } else
              queue.change(key, client.user.id, guild.id, plan.id, plan.action);
            break;
          }
          if (cmd.type === "community") {
            saveCommunity(guild, auditScope, cmd.settings);
            break;
          }
          if (cmd.type === "publish") {
            await publish(guild, auditScope);
            break;
          }
          if (cmd.type === "rules") {
            validateRules(cmd.rules);
            auditScope.saveModules(
              { ...auditScope.modules(), rules: cmd.rules },
              "Автомодерация · " +
                (cmd.rules.enabled ? "включена" : "выключена"),
            );
            break;
          }
          if (cmd.type === "importAudit") {
            const count = await importAudit(guild, auditScope, client.user.id);
            log("Аудит · " + guild.name + " · новых записей: " + count);
            break;
          }
          if (
            cmd.policy.audit &&
            !auditScope.policy().audit &&
            !canAudit(guild)
          )
            throw Error("Боту нужно право «Просматривать журнал аудита».");
          await configure(
            guild,
            this.credentials.history.scope(key, client.user.id, cmd.guild),
            cmd.policy,
          ).catch((e) => {
            if (e.message?.startsWith("Имя команды занято")) throw e;
            throw Error(
              "Ошибка настройки модерации. Проверьте доступ к командам Discord.",
            );
          });
          log("Настройки модерации сохранены");
          break;
        }
        case "profile": {
          const secret = this.credentials.secret(key);
          if (!secret || this.credentials.find(key)?.id !== cmd.botId)
            throw Error(
              "Подключённый бот изменился. Откройте редактор заново.",
            );
          const token = await this.vault("open", secret);
          const updated = await discordProfile(
            token,
            this.request,
            cmd.changes,
          );
          this.credentials.save(key, updated, secret);
          log("Профиль обновлён в Discord");
          break;
        }
        case "bind": {
          if (session.client)
            throw Error("Остановите бота перед заменой токена");
          this.cancel(key, session);
          const token = cmd.token.trim();
          const identity = await discordProfile(token, this.request);
          this.credentials.save(key, identity, await this.vault("seal", token));
          session.failed = false;
          log("Токен проверен и сохранён");
          break;
        }
        case "forget":
        case "stop":
        case "restart":
          this.cancel(key, session);
          session.dispose?.();
          await session.client?.destroy();
          session.client = undefined;
          session.failed = false;
          log("Бот остановлен");
          if (cmd.type === "forget") {
            this.credentials.forget(key);
            session.logs = [];
          }
          if (cmd.type !== "restart") break;
        // Перезапуск продолжает работу тем же путём, что и обычный запуск.
        case "start": {
          if (session.client) break;
          clearTimeout(session.retry);
          session.retry = undefined;
          const secret = this.credentials.secret(key);
          if (!secret) throw Error("Сначала подключите бота");
          const token = await this.vault("open", secret);
          const client = await this.create(
            token,
            this.credentials.history.configs(
              key,
              this.credentials.find(key)!.id,
            ),
          );
          installGate(client, this.credentials.history, key, log, (g) =>
            session.music?.room(g).status(),
          );
          session.music = new Music(client, this.credentials.music, key, log);
          session.people = attachPeople(
            client,
            this.credentials.history,
            key,
            log,
          );
          attachAutomod(
            client,
            this.credentials.history,
            key,
            log,
            (member, channel, time) =>
              award(
                this.credentials.history.scope(
                  key,
                  member.guild.client.user.id,
                  member.guild.id,
                ),
                member,
                "text",
                channel,
                time,
              ),
          );
          attachStudio(client, this.credentials.history, key);
          attachStatsCommands(client, this.credentials.history, key, log);
          session.stats = collectStats(
            client,
            this.credentials.history,
            key,
            log,
          );
          const stopRanks = attachRanking(
            client,
            this.credentials.history,
            key,
            log,
          );
          session.client = client;
          const stopDelivery = attachDelivery(
            client,
            this.credentials.history,
            key,
            log,
          );
          const storage = archive(client, this.credentials.history, key, log);
          const stopAudit = collect(
            client,
            this.credentials.history,
            key,
            log,
            (g, c, e, f) => storage.store(g.id, c, e, f),
          );
          attachAudit(client, this.credentials.history, key, log);
          const stopModeration = attachModeration(
            client,
            this.credentials.history,
            key,
            log,
          );
          const history = this.credentials.history;
          const queue = history.publications;
          let working = false;
          const active = () => session.client === client && client.isReady();
          async function deliver() {
            if (working || !active()) return;
            working = true;
            try {
              await queue.tick(
                key,
                client.user!.id,
                (guildId, id) => {
                  const guild = client.guilds.cache.get(guildId);
                  if (!guild) throw Error("Сервер недоступен.");
                  const dest = channel(guild, id);
                  return (content, style, files) => {
                    const scope = history.scope(key, client.user!.id, guildId);
                    if (style.studioId) {
                      const saved = scope.studio.get(
                        "scheduled",
                        style.studioId,
                      );
                      if (!saved || saved.channel !== id)
                        throw Error("Нет снимка сообщения.");
                      return publishLetter(
                        guild,
                        scope,
                        saved.doc,
                        id,
                        saved.name,
                        saved.folder,
                      );
                    }
                    return dest.send(
                      styledPost(guild, scope, dest, content, style, files),
                    );
                  };
                },
                log,
                active,
              );
            } catch {
              log("Не удалось проверить очередь публикаций.");
            } finally {
              working = false;
            }
          }
          let polling = false;
          const poll = async () => {
            if (!active() || polling) return;
            polling = true;
            try {
              await this.credentials.feeds.tick(
                key,
                client.user!.id,
                this.vault,
                active,
              );
              if (active()) void deliver();
            } catch {
              log("Не удалось проверить подписки.");
            } finally {
              polling = false;
            }
          };
          const timer = setInterval(() => {
            void deliver();
            void poll();
          }, 15000);
          timer.unref();

          session.dispose = () => {
            session.people?.stop();
            session.music?.close();
            session.music = undefined;
            clearInterval(timer);
            this.credentials.feeds.clearSubscriptions(
              key + "/" + client.user?.id,
            );
            this.credentials.feeds.telegram.cancel(key + "/" + client.user?.id);
            this.credentials.feeds.twitch.cancel(key + "/" + client.user?.id);
            stopDelivery();
            storage.stop();
            stopAudit();
            session.stats?.close();
            stopRanks();
            stopModeration();
          };
          session.failed = false;
          log("Подключение к Discord");
          client.on(Events.Error, () => log("Ошибка соединения"));
          client.on(Events.ShardReconnecting, () =>
            log("Восстанавливаем соединение"),
          );
          client.on(Events.ShardResume, () => log("Соединение восстановлено"));
          client.on(Events.GuildCreate, (g) =>
            log("Добавлен сервер " + g.name),
          );
          client.on(Events.GuildDelete, (g) => log("Бот покинул " + g.name));
          client.once(Events.ClientReady, async (ready) => {
            if (!active()) return;
            session.attempts = 0;
            queue.recover(key, client.user!.id);
            void poll();
            void deliver();
            log("Бот в сети");
            try {
              const commands = await ready.application.commands.fetch();
              if (!commands.some((c) => c.name === "ping" && c.type === 1))
                await ready.application.commands.create({
                  name: "ping",
                  description: "Проверить связь с ботом",
                  contexts: [0],
                });
              log("Команда /ping готова");
            } catch {
              log("Не удалось зарегистрировать /ping");
            }
          });
          listen(client, "ping", async (event) => {
            if (
              !event.isChatInputCommand() ||
              event.commandName !== "ping" ||
              !event.inGuild()
            )
              return;
            try {
              await event.reply(
                "Pong! " +
                  (client.ws.ping < 0
                    ? "Бот на связи"
                    : client.ws.ping + " мс"),
              );
              log("Выполнена /ping");
            } catch {
              outcome(event, "Ошибка ответа");
              log("Ошибка ответа на /ping");
            }
          });
          const botId = this.credentials.find(key)!.id;
          this.recovery?.notify(key, botId);

          void client.login(token).catch(async (err) => {
            if (session.client !== client) return;
            session.client = undefined;
            session.dispose?.();
            session.failed = true;
            log("Не удалось подключиться. Проверьте сеть и токен.");
            const attempt = session.attempts ?? 0;
            const delay = this.recovery?.delays[attempt];
            if (
              delay !== undefined &&
              !["TokenInvalid", 4004, 4013, 4014, 401, 403].includes(
                err?.code,
              ) &&
              ![401, 403].includes(err?.status)
            ) {
              session.attempts = attempt + 1;
              log(
                "Повтор подключения через " + Math.ceil(delay / 1000) + " с.",
              );
              session.retry = setTimeout(async () => {
                session.retry = undefined;
                try {
                  if (await this.recover(key, botId)) return;
                } catch {
                  log("Не удалось восстановить подключение.");
                }
                if (this.sessions.get(key) === session && !session.client)
                  this.cancel(key, session);
              }, delay);
              session.retry.unref();
            } else this.cancel(key, session);
            await client.destroy().catch(() => {});
          });
          break;
        }
        default:
          throw Error("Неизвестная команда");
      }
      return this.snapshot(key, session);
    } finally {
      this.busy.delete(key);
    }
  }
  phase(key: number): Status["phase"] {
    const session = this.sessions.get(key);
    return session?.client?.isReady()
      ? "online"
      : session?.client || session?.retry
        ? "connecting"
        : session?.failed
          ? "failed"
          : "offline";
  }
  private snapshot(
    key: number,
    { client, logs, music }: Session,
    selectedGuild?: string,
  ): Status {
    const cache = client?.guilds.cache;
    const servers =
      selectedGuild === undefined
        ? undefined
        : cache?.map((g) => ({
            id: g.id,
            name: g.name,
            members: g.memberCount,
          }));
    const selected =
      servers?.find((g) => g.id === selectedGuild) ?? servers?.[0];
    const guilds = selected
      ? cache?.filter((g) => g.id === selected.id)
      : cache;
    return {
      ...(servers ? { servers } : {}),
      bot: this.credentials.find(key),
      logs,
      phase: this.phase(key),
      uptimeMs: client?.uptime ?? undefined,
      ping: client && client.ws.ping >= 0 ? client.ws.ping : undefined,
      guilds:
        guilds?.map((g) => {
          if (!client?.user) throw Error("Бот ещё не подключён.");
          const scope = this.credentials.history.scope(
            key,
            client.user!.id,
            g.id,
          );
          const leaders = scope.scores.top(),
            config = scope.modules();
          return {
            music: music?.room(g).status(),
            musicChannels: g.channels.cache
              .filter((c) => c.type === ChannelType.GuildVoice)
              .map((c) => ({ id: c.id, name: c.name })),
            ...(selectedGuild === undefined
              ? {
                  sources: this.credentials.feeds.list([
                    key,
                    client.user!.id,
                    g.id,
                  ]),
                  publications: this.credentials.history.publications.list(
                    key,
                    client.user!.id,
                    g.id,
                  ),
                }
              : {}),
            modules: {
              ...config,
              ...choices(g),
              leaders,
              voiceLeaders: config.ranking.enabled
                ? scope.voiceTime.top().map((row) => ({
                    ...row,
                    name:
                      g.members.cache.get(row.id)?.displayName ??
                      scope.scores.get(row.id)?.name ??
                      row.id,
                  }))
                : [],
              leaderAvatar: leaders.length
                ? g.members.cache.get(leaders[0].id)?.displayAvatarURL({
                    extension: "png",
                    size: 128,
                    forceStatic: true,
                  })
                : undefined,
              hasPhoto: scope.hasPhoto(),
            },
            raidUntil: Number(scope.state("raid") ?? 0),
            stats: config.stats,
            journal: config.journal,
            policy: scope.policy(),
            canAudit: canAudit(g),
            history: scope.recent(),
            id: g.id,
            name: g.name,
            members: g.memberCount,
            connectedVoice: g.voiceStates?.cache?.filter(
              (v) => !!v.channelId && !v.member?.user.bot,
            ).size,
            canSend: !!g.members.me?.permissions.has([
              "ViewChannel",
              "SendMessages",
            ]),
          };
        }) ?? [],
    };
  }
}
