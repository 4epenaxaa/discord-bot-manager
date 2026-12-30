import { renderBanner } from "./welcomeBanner";
import {
  AuditLogEvent,
  type Guild,
  type GuildMember,
  type PartialGuildMember,
} from "discord.js";
import { randomUUID } from "node:crypto";
import type { Scope } from "./history";
import { channel } from "./community";
import { settings, note } from "./peopleStore";
import { variables, payload } from "./studioPayload";
import { blank, type Letter } from "../shared/studio";
import type { Vars } from "../shared/studioText";
import type { Notice, Referral } from "../shared/people";
type Member = GuildMember | PartialGuildMember;
export function extras(s: Scope, m: Member, now = Date.now()): Vars {
  const ref = s.people.get<Referral>("source", m.id)?.value,
    joined = m.joinedTimestamp ?? s.people.get<number>("joined", m.id)?.value;
  const duration = (t?: number) =>
    t
      ? Math.max(0, Math.floor((now - t) / 86400000)) +
        " д. " +
        Math.max(0, Math.floor((now - t) / 3600000) % 24) +
        " ч."
      : "—";
  return {
    member_number: String(s.people.get<number>("number", m.id)?.value ?? "—"),
    account_age: duration(m.user.createdTimestamp),
    joined_at: joined ? new Date(joined).toLocaleDateString("ru") : "—",
    server_time: duration(joined),
    inviter: ref?.by ? "<@" + ref.by + ">" : "Неизвестно",
    invite_code: ref?.code || "—",
    invite_uses: ref?.code ? String(ref.uses) : "—",
    messages: String(s.people.messages(m.id)),
    boost_count: String(m.guild.premiumSubscriptionCount ?? 0),
  };
}
export function selectNotices(
  all: Notice[],
  event: Notice["event"],
  roles: string[],
) {
  const matches = all.filter((n) => !n.exclude.some((x) => roles.includes(x)));
  let rows = matches.filter((n) => n.event === event);
  if (!rows.length && event === "return")
    rows = matches.filter((n) => n.event === "join");
  if (!rows.length && (event === "kick" || event === "ban"))
    rows = matches.filter((n) => n.event === "leave");
  const pool = rows.filter((n) => n.random);
  return [
    ...rows.filter((n) => !n.random),
    ...(pool.length ? [pool[Math.floor(Math.random() * pool.length)]] : []),
  ];
}
export async function departure(m: Member, s: Scope): Promise<Notice["event"]> {
  const at = Date.now();
  if (
    !settings(s).notices.some((x) => ["ban", "kick"].includes(x.event)) ||
    !m.guild.members.me?.permissions.has("ViewAuditLog")
  )
    return "leave";
  await new Promise((r) => setTimeout(r, 1800));
  try {
    const logs = await m.guild.fetchAuditLogs({ limit: 15 });
    const row = logs.entries.find(
      (x) =>
        x.targetId === m.id &&
        Math.abs(at - x.createdTimestamp) < 6000 &&
        [AuditLogEvent.MemberBanAdd, AuditLogEvent.MemberKick].includes(
          x.action,
        ),
    );
    if (row) return row.action === AuditLogEvent.MemberBanAdd ? "ban" : "kick";
  } catch {}
  return "leave";
}
type Post = {
  user: string;
  channel: string;
  doc: Letter;
  vars: Vars;
  banner: string;
  remove: number;
  avatar: string;
  joining: boolean;
  joined: number;
};
export function enqueue(m: Member, s: Scope, event: Notice["event"]) {
  const config = settings(s);
  for (const n of selectNotices(config.notices, event, [
    ...m.roles.cache.keys(),
  ])) {
    const doc = n.template
      ? s.studio.get("template", n.template)?.doc
      : { ...blank(), content: n.text };
    if (!doc || doc.controls.some((x) => x.kind !== "link")) {
      note(s, m.id, "Недоступный шаблон приветствия");
      continue;
    }
    const vars = variables(m.guild, s, n.channel === "dm" ? "" : n.channel, m, {
      ...extras(s, m),
      content: n.text,
    });
    const job: Post = {
      user: m.id,
      channel: n.channel,
      doc,
      vars,
      banner: n.banner,
      remove: n.remove,
      avatar: m.displayAvatarURL({ extension: "png", size: 256 }),
      joining: ["join", "return", "bot"].includes(event),
      joined: m.joinedTimestamp ?? 0,
    };
    s.people.put("notice", randomUUID(), job, Date.now() + 1000 * n.delay);
  }
}
export async function deliverNotices(g: Guild, s: Scope) {
  for (const { id, value: x } of s.people.list<Post>(
    "notice",
    Date.now(),
    20,
  )) {
    if (!s.people.remove("notice", id)) continue;
    try {
      if (
        x.joining &&
        x.joined &&
        (await g.members.fetch(x.user)).joinedTimestamp !== x.joined
      )
        continue;
      const dest =
        x.channel === "dm"
          ? await g.client.users.createDM(x.user)
          : channel(g, x.channel);
      const body = payload(g, x.doc, x.vars, "");
      const d =
        x.banner &&
        s.people.get<import("../shared/people").Design>("design", x.banner)
          ?.value;
      if (d)
        body.files.push({
          attachment: await renderBanner(d, x.vars, x.avatar),
          name: "banner.png",
        });
      const msg = await dest.send(body);
      if (x.remove)
        s.people.put(
          "delete",
          msg.id,
          { channel: x.channel, user: x.user },
          Date.now() + 1000 * x.remove,
        );
      note(s, x.user, "Сообщение отправлено · " + x.channel);
    } catch {
      note(s, x.user, "Ошибка отправки · " + x.channel);
    }
  }
  for (const { id, value: x } of s.people.list<{
    channel: string;
    user: string;
  }>("delete", Date.now(), 20)) {
    if (!s.people.remove("delete", id)) continue;
    try {
      const dest =
        x.channel === "dm"
          ? await g.client.users.createDM(x.user)
          : channel(g, x.channel);
      const msg = await dest.messages.fetch(id);
      if (msg.author.id === g.client.user.id) await msg.delete();
    } catch {
      note(s, x.user, "Не удалось удалить сообщение");
    }
  }
}
