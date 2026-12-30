import { messageAuthor } from "./journalMessage";
import { classify, Alerts } from "./journalAlerts";
import {
  AuditLogEvent as A,
  Events,
  PermissionFlagsBits as P,
  type GuildAuditLogsEntry,
  type Client,
  type Guild,
  type VoiceState,
  type GuildMember,
  type Message,
  type PartialMessage,
} from "discord.js";
import { randomUUID } from "node:crypto";
import type { History } from "./history";
import {
  initialJournal,
  type Category,
  type Entry,
  type JournalConfig,
} from "../shared/journal";

type Data = Omit<Entry, "event" | "created"> &
  Partial<Pick<Entry, "event" | "created">>;
const labels: Partial<Record<A, [Category, string]>> = {
  [A.GuildUpdate]: ["server", "Изменены настройки сервера"],
  [A.ChannelCreate]: ["channels", "Создан канал"],
  [A.ChannelDelete]: ["channels", "Удалён канал"],
  [A.ChannelUpdate]: ["channels", "Изменён канал"],
  [A.ChannelOverwriteCreate]: ["channels", "Добавлены разрешения"],
  [A.ChannelOverwriteUpdate]: ["channels", "Изменены разрешения"],
  [A.ChannelOverwriteDelete]: ["channels", "Удалены разрешения"],
  [A.ThreadCreate]: ["channels", "Создана ветка"],
  [A.ThreadDelete]: ["channels", "Удалена ветка"],
  [A.ThreadUpdate]: ["channels", "Изменена ветка"],
  [A.RoleCreate]: ["roles", "Создана роль"],
  [A.RoleDelete]: ["roles", "Удалена роль"],
  [A.RoleUpdate]: ["roles", "Изменена роль"],
  [A.MemberRoleUpdate]: ["roles", "Изменены роли участника"],
  [A.MemberKick]: ["moderation", "Исключение"],
  [A.MemberBanAdd]: ["moderation", "Бан"],
  [A.MemberBanRemove]: ["moderation", "Снятие бана"],
  [A.MemberUpdate]: ["members", "Изменение участника"],
  [A.MemberMove]: ["voice", "Принудительное перемещение"],
  [A.MemberDisconnect]: ["voice", "Принудительное отключение"],
  [A.MessagePin]: ["messages", "Закреплено сообщение"],
  [A.MessageUnpin]: ["messages", "Сообщение откреплено"],
  [A.BotAdd]: ["members", "Добавлен бот"],
  [A.InviteCreate]: ["server", "Создано приглашение"],
  [A.InviteDelete]: ["server", "Удалено приглашение"],
  [A.WebhookCreate]: ["server", "Создан вебхук"],
  [A.WebhookUpdate]: ["server", "Изменён вебхук"],
  [A.WebhookDelete]: ["server", "Удалён вебхук"],
  [A.EmojiCreate]: ["server", "Добавлен эмодзи"],
  [A.EmojiUpdate]: ["server", "Изменён эмодзи"],
  [A.EmojiDelete]: ["server", "Удалён эмодзи"],
  [A.StickerCreate]: ["server", "Добавлен стикер"],
  [A.StickerUpdate]: ["server", "Изменён стикер"],
  [A.StickerDelete]: ["server", "Удалён стикер"],
};
const names: Record<string, string> = {
  name: "Название",
  nick: "Ник",
  color: "Цвет",
  colors: "Цвета",
  permissions: "Права",
  position: "Положение",
  allow: "Разрешено",
  deny: "Запрещено",
  parent_id: "Категория",
  user_limit: "Лимит",
  rate_limit_per_user: "Медленный режим",
  verification_level: "Проверка",
  explicit_content_filter: "Фильтрация",
  mfa_level: "2FA",
  icon_hash: "Значок",
  banner_hash: "Баннер",
  communication_disabled_until: "Мут до",
  deaf: "Звук выключен",
  mute: "Микрофон выключен",
  channel_id: "Канал",
  permission_overwrites: "Права канала",
  type: "Тип",
  hoist: "Отдельно",
  mentionable: "Упоминаемая",
  nsfw: "18+",
  archived: "Архив",
  locked: "Блокировка",
  features: "Возможности",
  afk_channel_id: "AFK",
  afk_timeout: "Тайм-аут AFK",
};
function display(key: string, x: unknown) {
  if (x == null) return "—";
  if (
    ["allow", "deny", "permissions"].includes(key) &&
    /^\d+$/.test(String(x))
  ) {
    const bits = BigInt(String(x));
    return (
      Object.entries(P)
        .filter(([, v]) => (bits & v) !== 0n)
        .map(([k]) => k)
        .join(", ") || "Нет"
    );
  }
  return (typeof x === "object" ? JSON.stringify(x) : String(x)).slice(0, 1200);
}
export function adminEvents(e: GuildAuditLogsEntry): Entry[] {
  const mapping = labels[e.action];
  if (!mapping) return [];
  const [category, kind] = mapping;
  const changes = e.changes ?? [];
  const extra = e.extra as {
    channel?: { id?: string };
    messageId?: string;
    count?: number;
    id?: string;
    type?: string;
    permissions?: unknown;
  } | null;
  const channel =
    category === "channels" ? (e.targetId ?? undefined) : extra?.channel?.id;
  const base: Entry = {
    category,
    kind,
    event: "audit:" + e.id,
    created: e.createdTimestamp,
    actor: e.executorId ?? undefined,
    target: e.targetId ?? undefined,
    channel,
    role:
      category === "roles" && e.action !== A.MemberRoleUpdate
        ? (e.targetId ?? undefined)
        : extra &&
            (extra.type === "role" ||
              extra.type === "0" ||
              ("permissions" in extra && !("user" in extra)))
          ? extra.id
          : undefined,
  };
  if (e.action === A.InviteCreate || e.action === A.InviteDelete)
    base.target = undefined;
  if (e.action === A.MemberRoleUpdate)
    return changes.flatMap((x) => {
      if (!Array.isArray(x.new) || !["$add", "$remove"].includes(x.key))
        return [];
      return (x.new as { id: string; name: string }[]).map((r) => ({
        ...base,
        role: r.id,
        event: base.event + x.key + r.id,
        kind: x.key === "$add" ? "Выдана роль" : "Снята роль",
        detail: r.name,
      }));
    });
  const timeout = changes.find((x) => x.key === "communication_disabled_until");
  if (timeout) {
    base.category = "moderation";
    base.kind = timeout.new ? "Мут" : "Снятие мута";
  }
  base.detail = [
    extra?.messageId && "Сообщение " + extra.messageId,
    extra?.count && "Количество " + extra.count,
    ...changes
      .filter((x) => Object.hasOwn(names, x.key))
      .map(
        (x) =>
          names[x.key] +
          " · " +
          display(x.key, x.old) +
          " → " +
          display(x.key, x.new),
      ),
  ]
    .filter(Boolean)
    .join("\n");
  return [base];
}

export class Sessions {
  private starts = new Map<string, number>();
  clear() {
    this.starts.clear();
  }
  update(a: VoiceState, b: VoiceState, now: number): Data[] {
    const id = b.id,
      key = b.guild.id + ":" + id,
      from = a.channelId,
      to = b.channelId;
    const base = {
      category: "voice" as const,
      target: id,
      origin: from ?? undefined,
      channel: to ?? from ?? undefined,
    };
    if (from !== to) {
      const start = this.starts.get(key);
      if (to) this.starts.set(key, now);
      else this.starts.delete(key);
      return [
        {
          ...base,
          kind: !from
            ? "Вход в голосовой канал"
            : !to
              ? "Выход из голосового канала"
              : "Переход между каналами",
          detail: [
            from && to ? from + " → " + to : "",
            from
              ? start === undefined
                ? "Начало неизвестно"
                : "Вход " +
                  new Date(start).toISOString() +
                  " · " +
                  Math.max(0, Math.floor((now - start) / 1000)) +
                  " с"
              : "",
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ];
    }
    if (!to) return [];
    const fields = {
      selfMute: "Микрофон выключен",
      selfDeaf: "Звук выключен",
      streaming: "Демонстрация экрана",
      selfVideo: "Камера",
      serverMute: "Серверный мут",
      serverDeaf: "Серверное отключение звука",
    };
    return (Object.keys(fields) as (keyof typeof fields)[])
      .filter((k) => !!a[k] !== !!b[k])
      .map((k) => ({ ...base, kind: fields[k], detail: b[k] ? "Да" : "Нет" }));
  }
}
export function inviter(
  before: Map<string, number>,
  after: Map<string, { uses: number; id?: string }>,
) {
  const changed = [...after].filter(
    ([k, v]) => before.has(k) && before.get(k) !== v.uses,
  );
  if (
    changed.length === 1 &&
    changed[0][1].uses === before.get(changed[0][0])! + 1
  )
    return changed[0][1].id;
}
type FileInfo = { url: string; name: string; size: number };
export function collect(
  client: Client,
  history: History,
  project: number,
  log: (s: string) => void,
  onSaved: (g: Guild, c: JournalConfig, e: Entry, file?: FileInfo) => void,
) {
  let closed = false;
  const alerts = new Alerts();
  const sessions = new Sessions();
  const config = (g: Guild) =>
    history.scope(project, g.client.user.id, g.id).modules().journal ??
    initialJournal;
  function emit(g: Guild, d: Data, file?: FileInfo) {
    if (closed || !client.user) return;
    try {
      const scope = history.scope(project, client.user.id, g.id),
        c = scope.modules().journal;
      if (!c?.enabled) return;
      const ids = [d.actor, d.participant, d.target].filter(
        (x): x is string => !!x,
      );
      const roles = ids.flatMap((id) => [
        ...(g.members.cache.get(id)?.roles.cache.keys() ?? []),
      ]);
      const e: Entry = {
        event: randomUUID(),
        created: Date.now(),
        ...d,
        roles: [...roles, ...(d.roles ?? [])],
        parent: d.channel
          ? (g.channels.cache.get(d.channel)?.parentId ?? undefined)
          : undefined,
      };
      if (scope.journal.add(c, e)) {
        for (const a of alerts.check(g.id, c, e))
          scope.journal.add(c, a.entry, a.dest);
        onSaved(g, c, e, file);
      }
    } catch {
      log("Не удалось записать событие аудита");
    }
  }
  client.on(Events.GuildAuditLogEntryCreate, (e, g) => {
    try {
      for (const row of adminEvents(e))
        emit(g, { ...row, risks: classify(e, g, row) });
    } catch {
      log("Не удалось разобрать событие Discord");
    }
  });
  client.on(Events.ShardDisconnect, () => {
    sessions.clear();
    invites.clear();
  });
  client.on(Events.VoiceStateUpdate, (a, b) => {
    if (!config(b.guild).enabled) return;
    for (const row of sessions.update(a, b, Date.now())) emit(b.guild, row);
  });
  const invites = new Map<string, Map<string, number>>(),
    loading = new Set<string>(),
    overlap = new Set<string>();
  async function refresh(g: Guild, member?: GuildMember) {
    if (!config(g).enabled) return;
    if (loading.has(g.id)) {
      overlap.add(g.id);
      return;
    }
    loading.add(g.id);
    try {
      const before = invites.get(g.id);
      const list = await g.invites.fetch();
      const after = new Map(
        list.map((x) => [
          x.code,
          { uses: x.uses ?? 0, id: x.inviterId ?? undefined },
        ]),
      );
      invites.set(g.id, new Map([...after].map(([k, v]) => [k, v.uses])));
      if (overlap.has(g.id)) invites.delete(g.id);
      else if (before && member) return inviter(before, after);
    } catch {
      invites.delete(g.id);
    } finally {
      loading.delete(g.id);
      overlap.delete(g.id);
    }
  }
  client.once(Events.ClientReady, (c) => {
    for (const g of c.guilds.cache.values()) void refresh(g);
  });
  client.on(Events.InviteCreate, (x) => {
    if (x.guild) invites.get(x.guild.id)?.set(x.code, x.uses ?? 0);
  });
  client.on(Events.GuildMemberAdd, (m) => {
    if (m.user.bot || !config(m.guild).enabled) return;
    const created = Date.now();
    void refresh(m.guild, m).then((id) =>
      emit(m.guild, {
        category: "members",
        kind: "Вход",
        target: m.id,
        created,
        participant: id,
        detail: id
          ? "Вероятный пригласивший · " + id
          : "Пригласивший неизвестен",
      }),
    );
  });
  client.on(Events.GuildMemberRemove, (m) =>
    emit(m.guild, {
      category: "members",
      kind: m.user.bot ? "Бот покинул сервер" : "Выход",
      target: m.id,
      roles: [...m.roles.cache.keys()],
    }),
  );
  client.on(Events.GuildMemberUpdate, (a, b) => {
    const change = (kind: string, detail: string) =>
      emit(b.guild, { category: "members", kind, target: b.id, detail });
    if (a.avatar !== b.avatar) change("Изменён аватар сервера", b.displayName);
    if (!!a.premiumSince !== !!b.premiumSince)
      change(b.premiumSince ? "Начало буста" : "Конец буста", b.displayName);
    if (
      a.nickname !== b.nickname &&
      !b.guild.members.me?.permissions.has(P.ViewAuditLog)
    )
      change("Никнейм", (a.nickname ?? "—") + " → " + (b.nickname ?? "—"));
  });
  client.on(Events.UserUpdate, (a, b) => {
    if (a.avatar !== b.avatar)
      for (const g of client.guilds.cache.values())
        if (g.members.cache.has(b.id))
          emit(g, {
            category: "members",
            kind: "Изменён аватар",
            target: b.id,
          });
  });
  function message(
    m: Message | PartialMessage,
    kind: string,
    extra: Partial<Entry> = {},
    file?: FileInfo,
  ) {
    if (!m.guild || m.author?.id === client.user?.id) return;
    emit(
      m.guild,
      {
        category: "messages",
        kind,
        channel: m.channelId,
        target: m.author?.id,
        authorName: messageAuthor(m),
        detail: "Сообщение " + m.id,
        ...extra,
      },
      file,
    );
  }
  client.on(Events.MessageCreate, (m) => {
    if (!m.guild || m.author.bot) return;
    const c = config(m.guild);
    if (!c.enabled) return;
    if (c.text)
      message(m, "Отправлено сообщение", {
        event: "msg:" + m.id,
        actor: m.author.id,
        after: m.content,
      });
    if (c.files)
      for (const f of m.attachments.values())
        message(
          m,
          "Вложение",
          {
            event: "file:" + f.id,
            detail:
              "Сообщение " + m.id + " · " + f.name + " · " + f.size + " Б",
          },
          f,
        );
  });
  function previous(m: Message | PartialMessage) {
    if (!m.guild || !client.user || (m.content != null && m.author)) return;
    const scope = history.scope(project, client.user.id, m.guild.id);
    const c = scope.modules().journal;
    if (c?.enabled && c.text) return scope.journal.previous(m.id);
  }
  client.on(Events.MessageDelete, (m) => {
    const saved = previous(m);
    message(m, "Удалено сообщение", {
      target: m.author?.id ?? saved?.target,
      authorName: messageAuthor(m) ?? saved?.authorName,
      event: "del:" + m.id,
      before: m.content ?? saved?.text,
    });
  });
  client.on(Events.MessageBulkDelete, (ms, c) =>
    emit(c.guild, {
      category: "messages",
      kind: "Массовое удаление",
      channel: c.id,
      event: "bulk:" + ms.firstKey(),
      detail: "Сообщений · " + ms.size,
    }),
  );
  client.on(Events.MessageUpdate, (a, b) => {
    if (a.content !== b.content && b.content != null) {
      const saved = previous(a);
      const actor = b.author?.id ?? a.author?.id ?? saved?.target;
      message(b, "Изменено сообщение", {
        event: "edit:" + b.id + ":" + (b.editedTimestamp ?? Date.now()),
        actor,
        target: actor,
        authorName: messageAuthor(b) ?? messageAuthor(a) ?? saved?.authorName,
        before: a.content ?? saved?.text,
        after: b.content,
      });
    }
    for (const f of a.attachments.values())
      if (!b.attachments.has(f.id))
        message(b, "Удалено вложение", {
          event: "removed:" + f.id,
          detail:
            "Сообщение " +
            b.id +
            (b.guild && config(b.guild).files ? " · " + f.name : ""),
        });
  });
  for (const event of [
    Events.MessageReactionAdd,
    Events.MessageReactionRemove,
  ] as const)
    client.on(event, (r, u, _details) =>
      message(
        r.message,
        event === Events.MessageReactionAdd
          ? "Добавлена реакция"
          : "Снята реакция",
        { actor: u.id, detail: r.emoji.toString() + " · " + r.message.id },
      ),
    );
  return () => {
    closed = true;
    sessions.clear();
    invites.clear();
  };
}
