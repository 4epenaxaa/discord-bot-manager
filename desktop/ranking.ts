import { onCommandGuild } from "./commandGuild";
import { syncOptions } from "./syncOptions";
import { listen, outcome, publicResponse } from "./interaction";
import { channel as levelChannel } from "./community";
import { custom } from "./studioModules";
import { included } from "../shared/stats";
import { VoicePresence } from "./voiceTime";
import {
  Client,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type SlashCommandSubcommandBuilder,
  Events,
  Guild,
  GuildMember,
  MessageFlags,
  SlashCommandBuilder,
} from "discord.js";
import { randomUUID } from "node:crypto";
import { eligible } from "./community";
import { card, fetchAvatar } from "./card";
import { banner } from "./banner";
import {
  formatVoiceTime,
  adjustXP,
  maxXP,
  progress,
  points,
  validate,
  type Ranking,
} from "../shared/ranking";
import type { Scope, History } from "./history";

const manage = PermissionFlagsBits.ManageGuild;
function target(sub: SlashCommandSubcommandBuilder) {
  return sub.addUserOption((o) =>
    o
      .setName("участник")
      .setDescription("Кому изменить рейтинг")
      .setRequired(true),
  );
}
function levelOption(name: string, description: string) {
  return (sub: SlashCommandSubcommandBuilder) =>
    target(sub.setName(name).setDescription(description)).addIntegerOption(
      (o) =>
        o
          .setName("значение")
          .setDescription(
            name === "set" ? "Новый уровень" : "Количество уровней",
          )
          .setMinValue(name === "set" ? 0 : 1)
          .setMaxValue(100000)
          .setRequired(true),
    );
}
export const commands = [
  new SlashCommandBuilder()
    .setName("banner")
    .setDescription("Личный фон карточки рейтинга · DBM")
    .addSubcommand((s) =>
      s
        .setName("set")
        .setDescription("Установить свой баннер")
        .addAttachmentOption((o) =>
          o
            .setName("файл")
            .setDescription("PNG или JPEG до 4 МБ, лучше 900 × 300")
            .setRequired(true),
        ),
    )
    .addSubcommand((s) =>
      s.setName("reset").setDescription("Вернуть фон сервера"),
    ),
  new SlashCommandBuilder()
    .setName("level")
    .setDescription("Изменить уровень участника · DBM")
    .setDefaultMemberPermissions(manage)
    .addSubcommand(levelOption("add", "Прибавить уровни"))
    .addSubcommand(levelOption("remove", "Снять уровни"))
    .addSubcommand(levelOption("set", "Установить точный уровень")),
  new SlashCommandBuilder()
    .setName("xp")
    .setDescription("Управление опытом · DBM")
    .setDefaultMemberPermissions(manage)
    .addSubcommand((s) =>
      target(
        s.setName("give").setDescription("Выдать опыт участнику"),
      ).addIntegerOption((o) =>
        o
          .setName("количество")
          .setDescription("Сколько XP добавить")
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(maxXP),
      ),
    ),

  new SlashCommandBuilder()
    .setName("rank")
    .setDescription("Карточка участника · DBM")
    .addUserOption((o) =>
      o.setName("участник").setDescription("Чей рейтинг показать"),
    ),
  new SlashCommandBuilder()
    .setName("top")
    .setDescription("Лидеры сервера · DBM"),
];
export async function syncRanking(g: Guild, on: boolean) {
  const existing = await g.commands.fetch();
  const pairs = commands.map((command) => ({
    command,
    match: existing.find((c) => c.type === 1 && c.name === command.name),
  }));
  if (
    on &&
    pairs.some(
      ({ command, match }) =>
        match && match.description !== command.description,
    )
  )
    throw Error(
      "Имя одной из команд рейтинга уже занято. Чужие команды не изменены.",
    );
  for (const { command, match } of pairs) {
    if (on && !match) await g.commands.create(command);
    if (on && match) await syncOptions(match, command.toJSON().options);
    if (!on && match?.description === command.description) await match.delete();
  }
}
export async function configureRanking(
  g: Guild,
  scope: Scope,
  r: Ranking,
  photo?: string,
) {
  validate(r);
  if (
    photo !== undefined &&
    (!/^[A-Za-z0-9+/=]*$/.test(photo) || photo.length > 850000)
  )
    throw Error("Неверный формат фона.");
  if (r.enabled)
    for (const reward of r.rewards) {
      const role = g.roles.cache.get(reward.role);
      if (!role || !eligible(role))
        throw Error("Роль награды больше недоступна.");
    }
  const previous = scope.modules().ranking;
  if (r.enabled || previous.enabled) await syncRanking(g, r.enabled);
  if (photo !== undefined) scope.photo(photo);
  scope.saveModules(
    { ...scope.modules(), ranking: r },
    "Настройки рейтинга изменены",
  );
  if (!r.enabled) return;
  const changed = r.rewards.filter(
    (x) =>
      !previous.enabled ||
      !previous.rewards.some((y) => y.level === x.level && y.role === x.role),
  );
  if (!changed.length) return;
  const min = Math.min(...changed.map((x) => x.level));
  if (min > progress(maxXP, r).level) return;
  const threshold = adjustXP(0, r, "set", min);
  for (const { id } of scope.scores.atLeast(threshold)) {
    const member = await g.members.fetch(id).catch(() => null);
    if (!member) {
      scope.record({
        action: "xp",
        actor: "Рейтинг",
        event: randomUUID(),
        target: id,
        reason: "Не удалось найти участника для выдачи награды",
        created: Date.now(),
      });
      continue;
    }
    if (member.user.bot || member.pending) continue;
    const level = progress(scope.scores.get(id)?.xp ?? 0, r).level;
    await grantRewards(scope, member, changed, 0, level, Date.now());
  }
}

export async function award(
  scope: Scope,
  member: GuildMember,
  source: "text" | "voice" | "set",
  channel: string,
  time: number,
  manual?: number,
  actor = "Приложение",
) {
  const modules = scope.modules(),
    r = modules.ranking;
  if (!r.enabled || member.user.bot || member.pending) return;
  const value =
    source === "set"
      ? manual!
      : points(
          r,
          source,
          channel,
          member.id,
          [...member.roles.cache.keys()],
          time,
        );
  const result = scope.scores.change(
    member.id,
    member.displayName,
    value,
    source,
    time,
    source === "text" ? r.cooldown * 1000 : 60000,
  );
  if (!result) return;
  const config = modules.stats;
  if (
    config &&
    source !== "set" &&
    result.xp > result.before &&
    included(
      config,
      member.id,
      channel,
      [...member.roles.cache.keys()],
      member.guild.channels.cache.get(channel)?.parentId,
    )
  )
    scope.stats.add(
      time,
      member.id,
      channel,
      { xp: result.xp - result.before },
      undefined,
      member.displayName,
      member.joinedTimestamp,
    );
  if (source === "set")
    scope.record({
      action: "xp",
      actor,
      event: randomUUID(),
      target: member.id,
      reason: result.before + " → " + result.xp + " XP",
      created: time,
    });
  const old = progress(result.before, r).level;
  const level = progress(result.xp, r).level;
  if (old >= level) return;
  await grantRewards(scope, member, r.rewards, old, level, time);
  const dst = scope.studio?.get("binding", "level")?.channel;
  if (dst) {
    const body = custom(
      member.guild,
      scope,
      "level",
      dst,
      String(level),
      member,
    );
    if (body)
      try {
        await levelChannel(member.guild, dst).send(body);
      } catch {
        /* A failed announcement must not undo the reward. */
      }
  }
}
async function grantRewards(
  scope: Scope,
  member: GuildMember,
  rewards: Ranking["rewards"],
  old: number,
  level: number,
  time: number,
) {
  const granted = new Set<string>();
  for (const reward of rewards) {
    if (
      granted.has(reward.role) ||
      reward.level <= old ||
      reward.level > level ||
      member.roles.cache.has(reward.role)
    )
      continue;
    const role = member.guild.roles.cache.get(reward.role);
    if (!role || !eligible(role)) continue;
    try {
      await member.roles.add(role, "Награда за уровень " + reward.level);
      granted.add(reward.role);
      scope.record({
        action: "role",
        actor: "Рейтинг",
        event: randomUUID(),
        target: member.id,
        reason: role.name + " · уровень " + reward.level,
        created: time,
      });
    } catch {
      scope.record({
        action: "xp",
        actor: "Рейтинг",
        event: randomUUID(),
        target: member.id,
        reason: "Не удалось выдать роль " + role.name,
        created: time,
      });
    }
  }
}
export async function changeRating(
  i: ChatInputCommandInteraction<"cached">,
  scope: Scope,
) {
  if (!i.memberPermissions.has(manage))
    return "Нужно право «Управлять сервером».";
  const id = i.options.getUser("участник", true).id;
  const member = await i.guild.members.fetch(id).catch(() => null);
  if (!member || member.pending || member.user.bot)
    return "Выберите участника сервера, который прошёл проверку и не является ботом.";
  const curve = scope.modules().ranking;
  if (!curve.enabled) return "Рейтинг отключён.";
  const before = scope.scores.get(id)?.xp ?? 0;
  const action = i.options.getSubcommand(true);
  const amount = i.options.getInteger(
    action === "give" ? "количество" : "значение",
    true,
  );
  let xp: number;
  try {
    xp = adjustXP(before, curve, action, amount);
  } catch (e) {
    return (e as Error).message;
  }
  await award(scope, member, "set", "", Date.now(), xp, i.user.id);
  return (
    "<@" +
    id +
    "> · уровень " +
    progress(before, curve).level +
    " → " +
    progress(xp, curve).level +
    " · " +
    before +
    " → " +
    xp +
    " XP"
  );
}

export class VoiceMinutes {
  private started = new Map<string, number>();
  clear() {
    this.started.clear();
  }
  sample(guild: string, groups: Map<string, GuildMember[]>, now: number) {
    const active = new Set<string>();
    const due: GuildMember[] = [];
    for (const [channel, users] of groups) {
      if (users.length < 2) continue;
      for (const member of users) {
        const key = guild + ":" + channel + ":" + member.id;
        active.add(key);
        const start = this.started.get(key);
        if (start === undefined) this.started.set(key, now);
        else if (now - start >= 60000) {
          due.push(member);
          this.started.set(key, now);
        }
      }
    }
    for (const key of this.started.keys())
      if (key.startsWith(guild + ":") && !active.has(key))
        this.started.delete(key);
    return due;
  }
}
export function attachRanking(
  client: Client,
  history: History,
  project: number,
  log: (s: string) => void,
) {
  const clock = new VoiceMinutes();
  const scopeOf = (g: Guild) => history.scope(project, g.client.user.id, g.id);
  const presence = new Map<string, VoicePresence>();
  function stopGuild(id: string) {
    presence.get(id)?.stop(Date.now());
    presence.delete(id);
  }
  function stopAll() {
    clock.clear();
    for (const id of presence.keys()) stopGuild(id);
  }
  let stopped = false;
  function sample(g: Guild, flush = false) {
    if (stopped) return;
    if (!g.available) {
      stopGuild(g.id);
      return;
    }
    if (!client.isReady()) return;
    const scope = scopeOf(g),
      r = scope.modules().ranking;
    const groups = new Map<string, GuildMember[]>();
    const present = new Map<string, string>();
    if (r.enabled)
      for (const state of g.voiceStates.cache.values()) {
        const member = state.member,
          channel = state.channelId;
        if (
          !channel ||
          channel === g.afkChannelId ||
          !member ||
          member.user.bot ||
          member.pending
        )
          continue;
        if (state.mute || state.deaf || state.suppress) continue;
        if (!groups.has(channel)) groups.set(channel, []);
        groups.get(channel)!.push(member);
      }
    for (const [channel, members] of groups)
      if (members.length >= 2)
        for (const m of members) present.set(m.id, channel);
    if (!r.voice) groups.clear();
    const now = Date.now();
    if (!present.size) stopGuild(g.id);
    else {
      let tracker = presence.get(g.id);
      if (!tracker) {
        const store = scope.voiceTime;
        tracker = new VoicePresence((rows) => {
          try {
            store.add(rows);
          } catch {
            log("Не удалось сохранить время в голосовых каналах");
          }
        });
        presence.set(g.id, tracker);
      }
      tracker.sample(present, now, flush);
    }
    for (const m of clock.sample(g.id, groups, now))
      void award(scope, m, "voice", m.voice.channelId!, now).catch(() =>
        log("Ошибка голосового опыта"),
      );
  }
  client.on(Events.VoiceStateUpdate, (_, state) => sample(state.guild));
  client.on(Events.ShardDisconnect, stopAll);
  client.on(Events.GuildDelete, (g) => stopGuild(g.id));
  client.on(Events.GuildUnavailable, (g) => stopGuild(g.id));
  const unregister = onCommandGuild(
    client,
    async (g) => {
      sample(g);
      if (scopeOf(g).modules().ranking.enabled) await syncRanking(g, true);
    },
    log,
    "команды рейтинга",
  );
  const timer = setInterval(() => {
    if (client.isReady())
      for (const g of client.guilds.cache.values()) sample(g);
  }, 5000);
  timer.unref();
  listen(client, "rank", async (i) => {
    if (
      !i.isChatInputCommand() ||
      !commands.some((c) => c.name === i.commandName) ||
      !i.inCachedGuild()
    )
      return;
    const scope = scopeOf(i.guild),
      r = scope.modules().ranking;
    if (!r.enabled) return;
    try {
      await i.deferReply(
        publicResponse(i) ? {} : { flags: MessageFlags.Ephemeral },
      );
      if (i.commandName === "banner") {
        const reset = i.options.getSubcommand() === "reset";
        let image: string | undefined;
        if (!reset) {
          try {
            image = await banner(i.options.getAttachment("файл", true));
          } catch {
            outcome(i, "Ошибка баннера");
            await i.editReply(
              "Не удалось загрузить баннер. Прикрепите PNG или JPEG до 4 МБ и 16 мегапикселей.",
            );
            return;
          }
        }
        if (!scope.modules().ranking.enabled) {
          await i.editReply("Рейтинг отключён.");
          return;
        }
        scope.scores.setBanner(i.user.id, image);
        await i.editReply(
          reset
            ? "Восстановлен фон сервера."
            : "Баннер сохранён. Проверьте карточку через /rank.",
        );
        return;
      }
      if (i.commandName === "level" || i.commandName === "xp") {
        const text = await changeRating(i, scope);
        if (!text.startsWith("<@")) outcome(i, "Не удалось изменить рейтинг");
        await i.editReply({ content: text, allowedMentions: { parse: [] } });
        return;
      }
      if (i.commandName === "top") {
        const rows = scope.scores
          .top()
          .map(
            (x, n) =>
              n +
              1 +
              ". " +
              x.name +
              " · ур. " +
              progress(x.xp, r).level +
              " · " +
              x.xp +
              " XP",
          );
        await i.editReply({
          content: rows.join("\n") || "Пока никто не заработал опыт.",
          allowedMentions: { parse: [] },
        });
        return;
      }
      const u = i.options.getUser("участник") ?? i.user;
      const member =
        i.options.getMember("участник") ??
        (u.id === i.user.id ? i.member : i.guild.members.cache.get(u.id));
      sample(i.guild, true);
      const duration =
        "В голосовых каналах · " + formatVoiceTime(scope.voiceTime.total(u.id));
      const saved = scope.scores.get(u.id);
      const score = {
        id: u.id,
        name: member?.displayName ?? saved?.name ?? u.displayName,
        xp: saved?.xp ?? 0,
      };
      const avatar = await fetchAvatar(
        (member ?? u).displayAvatarURL({
          extension: "png",
          size: 128,
          forceStatic: true,
        }),
      );
      const place = scope.scores.place(score.id, score.xp);
      try {
        await i.editReply({
          content: duration,
          files: [
            {
              attachment: await card(
                score,
                place,
                r,
                scope.scores.banner(u.id) ?? scope.photo(),
                avatar,
              ),
              name: "rank.png",
            },
          ],
        });
      } catch {
        await i.editReply(
          "Уровень " +
            progress(score.xp, r).level +
            " · " +
            score.xp +
            " XP · " +
            duration,
        );
      }
    } catch {
      outcome(i, "Ошибка рейтинга");
      log("Ошибка ответа на команду рейтинга");
    }
  });
  return () => {
    unregister();
    stopped = true;
    clearInterval(timer);
    stopAll();
  };
}
