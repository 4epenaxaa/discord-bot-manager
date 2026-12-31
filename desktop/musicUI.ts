import { shortcutGroup } from "./shortcuts";
import { creatorId } from "./creator";
import { listen, outcome } from "./interaction";
import {
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  Events,
  PermissionFlagsBits as P,
  escapeMarkdown,
  type Client,
  type Guild,
  type Message,
  type GuildTextBasedChannel,
  type ChatInputCommandInteraction,
  type ButtonInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import {
  allowedMusic,
  defaultMusic,
  clock,
  controls,
  cover,
  queueTime,
  type MusicStatus,
} from "../shared/music";
import { maxAudioBytes } from "./audio";
import type { Room } from "./music";
type Event =
  | ChatInputCommandInteraction<"cached">
  | ButtonInteraction<"cached">
  | StringSelectMenuInteraction<"cached">;
export function buttons(items: string[][]) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...items.map(([id, label]) =>
      new ButtonBuilder()
        .setCustomId("dbmusic:" + id)
        .setLabel(label)
        .setStyle(
          id === "stop"
            ? ButtonStyle.Danger
            : ["pause", "resume"].includes(id)
              ? ButtonStyle.Primary
              : ButtonStyle.Secondary,
        ),
    ),
  );
}
export function playerView(s: MusicStatus) {
  const t = s.song,
    art = cover(t?.id),
    total = t?.duration;
  const elapsed = total
    ? Math.min(18, Math.floor((s.seconds / total) * 18))
    : 0;
  const progress = total
    ? "━".repeat(elapsed) + "●" + "─".repeat(18 - elapsed) + "  " + clock(total)
    : "";
  const embed = new EmbedBuilder()
    .setColor(0x887aff)
    .setAuthor({
      name: s.loading
        ? "Загрузка"
        : s.paused
          ? "Пауза"
          : s.current
            ? "Сейчас играет"
            : "Музыка остановлена",
    })
    .setTitle(escapeMarkdown(s.current || "Очередь пуста").slice(0, 250))
    .setDescription(
      s.current
        ? [
            escapeMarkdown(t?.author || ""),
            clock(s.seconds) + "  " + progress,
            "Добавил · " + escapeMarkdown(t?.by || "Приложение"),
            "Громкость · " +
              s.volume +
              "%   |   В очереди · " +
              s.queue.length +
              (s.repeat
                ? "   |   Повтор трека"
                : s.loop
                  ? "   |   Повтор очереди"
                  : ""),
          ]
            .filter(Boolean)
            .join("\n")
        : "Добавьте трек через /music play",
    );
  if (art)
    embed.setImage(art).setURL("https://www.youtube.com/watch?v=" + t!.id);
  return {
    embeds: [embed],
    allowedMentions: { parse: [] },
    components: s.current
      ? [
          buttons([
            ["previous", "⏮"],
            [s.paused ? "resume" : "pause", s.paused ? "▶" : "Ⅱ"],
            ["skip", "⏭"],
            ["stop", "Стоп"],
            ["cycle", "Повтор"],
          ]),
          buttons([
            ["down", "−10%"],
            ["up", "+10%"],
            ["shuffle", "Перемешать"],
            ["queue", "Очередь"],
            ["favorite", "♥"],
          ]),
        ]
      : [],
  };
}
export function libraryView(lists: ReturnType<Room["lists"]>, notice = "") {
  const components: (
    | ActionRowBuilder<ButtonBuilder>
    | ActionRowBuilder<StringSelectMenuBuilder>
  )[] = [];
  for (const kind of ["personal", "shared"] as const) {
    const names = lists[kind];
    if (names.length)
      components.push(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId("dbmusic:library:" + kind)
            .setPlaceholder(
              kind === "personal"
                ? "Включить личный плейлист"
                : "Включить общий плейлист",
            )
            .addOptions(names.map((name) => ({ label: name, value: name }))),
        ),
      );
  }
  components.push(
    buttons([
      ["library:favorite", "♥ Текущий трек"],
      ["library:save", "Сохранить очередь"],
      ["library:refresh", "Обновить"],
    ]),
  );
  return {
    content: [
      notice,
      "**Музыкальная библиотека** · личных " +
        lists.personal.length +
        " · общих " +
        lists.shared.length,
      "Выберите список для запуска или добавления в очередь. ♥ добавляет трек в избранное или убирает его.",
      "Для импорта, удаления или сохранения под своим названием выберите действие в /music library.",
    ]
      .filter(Boolean)
      .join("\n"),
    components,
    allowedMentions: { parse: [] },
  };
}
class Panel {
  message?: Message;
  busy = false;
  last = "";
  constructor(
    private room: Room,
    private log: (s: string) => void,
  ) {}
  async refresh(dest?: GuildTextBasedChannel, force = false) {
    if (this.busy || (!this.message && !dest)) return;
    const s = this.room.status();
    const key = JSON.stringify([
      s.current,
      s.song?.id,
      s.song?.by,
      s.channel,
      s.rules?.text,
      s.loading,
      s.paused,
      s.queue.length,
      s.volume,
      s.repeat,
      s.loop,
      Math.floor(s.seconds / 10),
    ]);
    if (!force && key === this.last && this.message) return;
    this.busy = true;
    try {
      const view = playerView(s);
      if (
        this.message &&
        s.rules?.text.length &&
        !s.rules.text.includes(this.message.channelId)
      )
        this.message = undefined;
      if (force && dest && s.current) {
        const old = this.message;
        this.message = await dest.send(view);
        await old?.edit({ components: [] }).catch(() => {});
      } else if (this.message) await this.message.edit(view);
      else if (dest && s.current) this.message = await dest.send(view);
      this.last = key;
      if (!s.current && !s.channel) this.message = undefined;
    } catch {
      this.message = undefined;
      this.log(
        "Не удалось обновить музыкальную панель. Проверьте права на сообщения и ссылки.",
      );
    } finally {
      this.busy = false;
    }
  }
}
export class MusicUI {
  private panels = new Map<string, Panel>();
  private timer: NodeJS.Timeout;
  constructor(
    client: Client,
    private room: (g: Guild) => Room,
    private log: (s: string) => void,
  ) {
    this.timer = setInterval(() => {
      for (const panel of this.panels.values()) void panel.refresh();
    }, 5000).unref();
    client.on(Events.GuildDelete, (g) => this.panels.delete(g.id));
    listen(client, "music", async (e) => {
      if (!e.inCachedGuild()) return;
      if (
        e.isChatInputCommand()
          ? e.commandName !== "music" &&
            shortcutGroup(e.commandName) !== "music"
          : !(e.isButton() || e.isStringSelectMenu()) ||
            !e.customId.startsWith("dbmusic:")
      )
        return;
      await this.handle(e as Event).catch(() => {
        outcome(e, "Ошибка ответа");
        this.log("Не удалось ответить на управление музыкой.");
      });
    });
  }
  close() {
    clearInterval(this.timer);
    this.panels.clear();
  }
  private async handle(e: Event) {
    const room = this.room(e.guild);
    const panel = this.panels.get(e.guildId) ?? new Panel(room, this.log);
    this.panels.set(e.guildId, panel);
    const status = room.status(),
      channel = e.member.voice.channelId;
    const owner = { id: e.user.id, name: e.member.displayName };
    const slash = e.isChatInputCommand() ? e : undefined;
    const [action, arg] = e.isChatInputCommand()
      ? [
          shortcutGroup(e.commandName) === "music"
            ? e.commandName
            : e.options.getSubcommand(),
        ]
      : e.customId.split(":").slice(1);
    const reply = async (content: string) => {
      const body = {
        content: content.slice(0, 1900),
        allowedMentions: { parse: [] },
      };
      if (e.deferred || e.replied) await e.editReply(body);
      else await e.reply({ ...body, flags: 64 });
    };
    try {
      if (!channel || (status.channel && channel !== status.channel))
        throw Error("Войдите в голосовой канал с ботом.");
      if (
        e.isButton() &&
        action !== "library" &&
        action !== "page" &&
        e.message.id !== panel.message?.id
      )
        throw Error("Панель устарела. Используйте /music panel.");
      const rules = status.rules ?? defaultMusic;
      allowedMusic(rules, channel, e.channelId);
      const privileged =
        e.member.id === creatorId ||
        e.member.permissions.has(P.ManageGuild) ||
        (!!status.dj && e.member.roles.cache.has(status.dj));
      if (action === "skip" && rules.votes && !privileged) {
        const members = e.member.voice
          .channel!.members.filter((m) => !m.user.bot)
          .map((m) => m.id);
        await reply(room.vote(owner.id, members));
        await panel.refresh();
        return;
      }
      const dj =
        e.member.id === creatorId ||
        !status.dj ||
        e.member.roles.cache.has(status.dj) ||
        e.member.permissions.has(P.ManageGuild);
      const mode = slash?.options.getString("mode") ?? "";
      if (
        action === "library" &&
        !e.isStringSelectMenu() &&
        (!mode || mode === "list")
      ) {
        let notice = "";
        if (e.isButton()) {
          if (arg === "favorite")
            notice = room.personal(owner.id, "favorite", "");
          if (arg === "save")
            notice = room.personal(owner.id, "save", "Очередь " + e.id);
          await e.update(libraryView(room.lists(owner.id), notice));
        } else
          await e.reply({ ...libraryView(room.lists(owner.id)), flags: 64 });
        return;
      }
      if (
        action === "favorite" ||
        (action === "library" && mode === "favorite")
      ) {
        await reply(room.personal(owner.id, "favorite", ""));
        return;
      }
      if (action === "library" && slash && mode !== "play") {
        const shared = slash.options.getBoolean("shared");
        const name = slash.options.getString("name")?.trim() ?? "";
        if (
          shared &&
          mode !== "list" &&
          e.member.id !== creatorId &&
          !e.member.permissions.has(P.ManageGuild) &&
          (!status.dj || !dj)
        )
          throw Error("Общие списки меняют DJ и управляющие сервером.");
        if (mode === "import") {
          if (!name || !slash.options.getString("url"))
            throw Error("Укажите название и ссылку на плейлист YouTube.");
          await slash.deferReply({ flags: 64 });
          const count = await room.importList(
            name,
            slash.options.getString("url", true),
            shared ? undefined : owner.id,
          );
          await reply("Сохранено треков · " + count + " из первых 50 позиций.");
          return;
        }
        if (shared && (mode === "save" || mode === "remove")) {
          room.act({ action: mode, channel, name });
          await reply("Общий список обновлён.");
          return;
        }
        await reply(room.personal(owner.id, mode, name));
        return;
      }
      if (action === "history" && slash) {
        const h = status.history!,
          rows = slash.options.getBoolean("top") ? h.best : h.recent;
        const options = rows
          .filter((r) => r.replay)
          .map((r) => ({ label: r.title.slice(0, 100), value: r.event }));
        const content = [
          "Общее время · " + clock(h.total / 1000),
          ...rows.map(
            (r, i) =>
              i +
              1 +
              ". " +
              r.title.slice(0, 55) +
              " · " +
              r.count +
              " раз · " +
              clock(r.ms / 1000),
          ),
        ].join("\n");
        await e.reply({
          content,
          flags: 64,
          allowedMentions: { parse: [] },
          components: options.length
            ? [
                new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                  new StringSelectMenuBuilder()
                    .setCustomId("dbmusic:replay")
                    .setPlaceholder("Воспроизвести снова")
                    .addOptions(options),
                ),
              ]
            : [],
        });
        return;
      }
      if (!dj && !["queue", "page"].includes(action))
        throw Error("Нужна роль DJ.");
      if (action === "search" && slash) {
        await slash.deferReply({ flags: 64 });
        const items = await room.browse(slash.options.getString("query", true));
        const menu = new StringSelectMenuBuilder()
          .setCustomId("dbmusic:choose")
          .setPlaceholder("Выберите трек")
          .addOptions(
            items.map((t, i) => ({
              label: (i + 1 + ". " + t.title).slice(0, 100),
              value: t.id!,
              description: (
                t.author +
                " · " +
                (t.duration ? clock(t.duration) : "—")
              ).slice(0, 100),
            })),
          );
        await slash.editReply({
          components: [
            new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
          ],
          embeds: items.map((t, i) =>
            new EmbedBuilder()
              .setTitle(i + 1 + ". " + escapeMarkdown(t.title))
              .setDescription(
                escapeMarkdown(t.author || "YouTube") +
                  " · " +
                  (t.duration ? clock(t.duration) : "—"),
              )
              .setThumbnail(cover(t.id)!),
          ),
        });
        return;
      }
      if (action === "queue" || action === "page") {
        const entries = status.entries ?? [],
          count = Math.max(1, Math.ceil(entries.length / 8)),
          page = Math.min(count - 1, Math.max(0, Number(arg) || 0)),
          start = page * 8;
        const body = {
          content: [
            status.current ? "▶ " + status.current : "Очередь пуста",
            ...entries
              .slice(start, start + 8)
              .map((t, i) =>
                [
                  start + i + 1 + ". " + t.title,
                  t.by,
                  t.duration ? clock(t.duration) : "—",
                ].join(" · "),
              ),
            queueTime(entries) + " · Страница " + (page + 1) + "/" + count,
          ].join("\n"),
          components:
            count > 1
              ? [
                  buttons([
                    ["page:" + (page - 1), "Назад"],
                    ["page:" + (page + 1), "Далее"],
                  ]),
                ]
              : [],
          allowedMentions: { parse: [] },
        };
        if (action === "page" && e.isButton()) await e.update(body);
        else await e.reply({ ...body, flags: 64 });
        return;
      }
      if (action === "replay" && e.isStringSelectMenu())
        room.act({ action, event: e.values[0], channel }, owner);
      else if (
        action === "choose" &&
        e.isStringSelectMenu() &&
        /^[\w-]{11}$/.test(e.values[0])
      )
        room.act(
          { action: "play", url: "https://youtu.be/" + e.values[0], channel },
          owner,
        );
      else if (action === "file" && slash) {
        const file = slash.options.getAttachment("audio", true);
        if (file.size > maxAudioBytes) throw Error("Максимум 32 МБ.");
        room.act({ action: "play", url: file.url, channel }, owner);
      } else if (action === "edit" && slash)
        room.act({
          action,
          op: slash.options.getString("mode", true) as
            | "move"
            | "delete"
            | "clear",
          index: (slash.options.getInteger("number") ?? 0) - 1,
          to: (slash.options.getInteger("to") ?? 0) - 1,
        });
      else if (action === "play" && slash)
        room.act(
          {
            action: "play",
            next: !!slash.options.getBoolean("next"),
            channel,
            url: slash.options.getString("query", true),
          },
          owner,
        );
      else if (
        action === "library" &&
        e.isStringSelectMenu() &&
        (arg === "personal" || arg === "shared")
      ) {
        room.act(
          {
            action: "playlist",
            personal: arg === "personal",
            channel,
            name: e.values[0],
          },
          owner,
        );
      } else if (action === "library" && slash)
        room.act(
          {
            action: "playlist",
            personal: !slash.options.getBoolean("shared"),
            channel,
            name: slash.options.getString("name")?.trim() || "Избранное",
          },
          owner,
        );
      else if (action === "playlist" && slash)
        room.act(
          { action, channel, name: slash.options.getString("name", true) },
          owner,
        );
      else if ((action === "volume" || action === "seek") && slash)
        room.act({ action, value: slash.options.getInteger("value", true) });
      else if (action === "up" || action === "down")
        room.act({
          action: "volume",
          value: Math.max(
            0,
            Math.min(100, status.volume + (action === "up" ? 10 : -10)),
          ),
        });
      else if (action === "cycle")
        room.act({ action: status.repeat || status.loop ? "loop" : "repeat" });
      else if (action === "restore") room.act({ action, channel });
      else if (action === "panel") {
        if (!status.current) throw Error("Очередь пуста.");
      } else if (Object.hasOwn(controls, action))
        room.act({ action: action as keyof typeof controls });
      else throw Error("Команда недоступна.");
      const next = room.status();
      const follow =
        !status.current && next.loading ? room.watchStart() : undefined;
      const added =
        status.current &&
        next.queue.length > status.queue.length &&
        ["play", "choose", "file", "replay"].includes(action)
          ? next.queue[
              action === "play" && slash?.options.getBoolean("next")
                ? 0
                : next.queue.length - 1
            ]
          : undefined;
      if (action === "panel" && slash) {
        await slash.deferReply({ flags: 64 });
        await panel.refresh(e.channel ?? undefined, true);
        await reply(
          panel.message?.channelId === e.channelId && panel.message
            ? "Панель управления · " + panel.message.url
            : "Не удалось открыть панель. Проверьте права бота на отправку сообщений и встраивание ссылок.",
        );
        return;
      }
      if (e.isButton()) await e.deferUpdate();
      else if (action === "library" && status.current)
        await reply(
          "Добавлено в очередь треков · " +
            (next.queue.length - status.queue.length),
        );
      else if (added) await reply("Добавлено в очередь · " + added);
      else
        await reply(
          next.current
            ? (next.loading ? "Загрузка · " : "Плеер · ") +
                next.current +
                " · " +
                next.volume +
                "%"
            : "Воспроизведение остановлено.",
        );
      await panel.refresh(e.channel ?? undefined, action === "panel");
      if (follow) await reply(await follow());
    } catch (err) {
      outcome(e, "Ошибка проигрывателя");
      await reply(
        err instanceof Error ? err.message : "Ошибка управления музыкой.",
      );
    }
  }
}
