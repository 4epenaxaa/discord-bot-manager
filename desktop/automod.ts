import { creatorId } from "./creator";
import { Client, Events, PermissionFlagsBits as P } from "discord.js";
import { punish } from "./punishments";
import { validIds } from "../shared/moderation";
import {
  limits,
  responses,
  filters,
  type Rules,
  type Filter,
} from "../shared/modules";
import type { History } from "./history";

export function validateRules(r: Rules) {
  if (
    typeof r.enabled !== "boolean" ||
    !Array.isArray(r.checks) ||
    r.checks.some((c) => !Object.hasOwn(filters, c)) ||
    typeof r.words !== "string" ||
    r.words.length > 1000 ||
    ![r.channels, r.roles].every(
      (list) => Array.isArray(list) && list.every((x) => /^\d{1,22}$/.test(x)),
    ) ||
    !["log", "delete", "warn", "timeout"].includes(r.response)
  )
    throw Error("Проверьте параметры фильтров.");
  if (!validIds(r.users ?? [])) throw Error("Проверьте ID исключений.");
  for (const [key, o] of Object.entries(r.options ?? {})) {
    const nums = [
      [o.limit, 100],
      [o.minimum, 1000],
      [o.seconds, 120],
      [o.minutes, 40320],
    ];
    if (
      !Object.hasOwn(filters, key) ||
      (key === "invites" && !validIds(o.allow ?? [])) ||
      nums.some(
        ([n, max]) =>
          n !== undefined && (!Number.isInteger(n) || n < 1 || n > max!),
      ) ||
      (o.response && !Object.hasOwn(responses, o.response)) ||
      ![o.users, o.roles, o.channels].every((x) => validIds(x ?? [])) ||
      ![o.allow, o.deny].every(
        (xs) =>
          !xs ||
          (Array.isArray(xs) &&
            xs.length <= 200 &&
            xs.every((x) => typeof x === "string" && x.length <= 255)),
      )
    )
      throw Error("Проверьте ограничения и исключения фильтра.");
  }
  if (r.enabled && r.checks.includes("trap") && !r.options?.trap?.channel)
    throw Error("Выберите канал-ловушку.");
  if (r.enabled && !r.checks.length && !r.words.replace(/,/g, "").trim())
    throw Error("Выберите фильтр или укажите слова.");
}
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/[\u200b-\u200d\ufeff]/g, "");
type Context = {
  channel?: string;
  parent?: string;
  user?: string;
  roles?: string[];
  stickers?: number;
  files?: number;
  allowedInvites?: boolean;
};
export const inviteCodes = (text: string) =>
  [
    ...text.matchAll(
      /(?:discord\.gg|discord(?:app)?\.com\/invite)\/([\w-]+)/gi,
    ),
  ].map((m) => m[1]);
function domains(text: string) {
  return (text.match(/(?:https?:\/\/|www\.)[^\s<>]+/gi) ?? []).map((raw) => {
    try {
      return new URL(raw.startsWith("www.") ? "https://" + raw : raw).hostname
        .toLowerCase()
        .replace(/\.+$/, "");
    } catch {
      return "";
    }
  });
}
const matches = (host: string, list: string[] = []) =>
  list.some((raw) => {
    const d = raw.toLowerCase().trim();
    return !!d && (host === d || host.endsWith("." + d));
  });
export function suspicious(host: string) {
  if (
    matches(host, [
      "discord.com",
      "discord.gg",
      "discordapp.com",
      "discord.gift",
      "steamcommunity.com",
      "steampowered.com",
    ])
  )
    return false;
  return /(^|\.)xn--|d[i1l]sc[o0]rd|steamcomm[uv]n[i1l]ty/.test(host);
}
const windowFilters = ["flood", "repeat", "stickers", "files"] as const;
export class Detector {
  private recent = new Map<
    string,
    {
      time: number;
      text: string;
      files: number;
      stickers: number;
      counted: number;
    }[]
  >();
  private sweep = 0;
  check(key: string, text: string, r: Rules, now = Date.now(), edit = false) {
    const hit = this.detect(key, text, r, now, edit, {});
    return hit && filters[hit];
  }
  detect(
    key: string,
    text: string,
    r: Rules,
    now: number,
    edit: boolean,
    ctx: Context,
  ): Filter | undefined {
    const clean = normalize(text);
    const opt = (k: Filter) => r.options?.[k] ?? {};
    const active = (k: Filter) => {
      const o = opt(k);
      return (
        (k === "words" ? !!r.words : r.checks.includes(k)) &&
        !o.users?.includes(ctx.user ?? "") &&
        !o.roles?.some((id) => ctx.roles?.includes(id)) &&
        !o.channels?.some((id) => id === ctx.channel || id === ctx.parent)
      );
    };
    const limit = (k: Filter) => opt(k).limit ?? limits[k] ?? 1;
    if (active("trap") && ctx.channel && opt("trap").channel === ctx.channel)
      return "trap";
    if (!edit) {
      if (now >= this.sweep) {
        this.sweep = now + 30000;
        for (const [id, list] of this.recent)
          if (list[list.length - 1].time <= now - 120000)
            this.recent.delete(id);
      }
      // An exemption must still apply to this event after a role or rule changes.
      const counted = windowFilters.reduce(
        (mask, k, i) => (active(k) ? mask | (1 << i) : mask),
        0,
      );
      const list = (this.recent.get(key) ?? [])
        .filter((x) => x.time > now - 120000)
        .slice(-99);
      list.push({
        time: now,
        counted,
        text: clean,
        files: ctx.files ?? 0,
        stickers: ctx.stickers ?? 0,
      });
      this.recent.set(key, list);
      for (const [i, k] of windowFilters.entries()) {
        const bit = 1 << i;
        if (
          !(counted & bit) ||
          ((k === "files" || k === "stickers") && !ctx[k])
        )
          continue;
        const recent = list.filter(
          (x) =>
            (x.counted & bit) !== 0 &&
            x.time > now - (opt(k).seconds ?? 8) * 1000,
        );
        const n =
          k === "flood"
            ? recent.length
            : k === "repeat"
              ? clean
                ? recent.filter((x) => x.text === clean).length
                : 0
              : recent.reduce((n, x) => n + x[k], 0);
        if (n >= limit(k)) return k;
      }
    }
    if (!clean) return;
    if (
      active("words") &&
      r.words
        .split(",")
        .map(normalize)
        .some((w) => w && clean.includes(w))
    )
      return "words";
    const hosts = domains(clean);
    if (
      active("phishing") &&
      hosts.some((h) => suspicious(h) && !matches(h, opt("phishing").allow))
    )
      return "phishing";
    if (active("invites") && inviteCodes(clean).length && !ctx.allowedInvites)
      return "invites";
    if (
      active("links") &&
      hosts.some(
        (h) =>
          matches(h, opt("links").deny) ||
          (!opt("links").denyOnly && !matches(h, opt("links").allow)),
      )
    )
      return "links";
    if (
      active("mentions") &&
      (text.match(/<@(?:!|&)?\d+>/g) ?? []).length >= limit("mentions")
    )
      return "mentions";
    if (
      active("emoji") &&
      (text.match(/<a?:\w+:\d+>|\p{Extended_Pictographic}/gu) ?? []).length >=
        limit("emoji")
    )
      return "emoji";
    if (
      active("zalgo") &&
      (text.match(/\p{M}+/gu) ?? []).some(
        (run) => Array.from(run).length >= limit("zalgo"),
      )
    )
      return "zalgo";
    if (active("caps")) {
      const n = text.match(/\p{L}/gu)?.length ?? 0;
      if (
        n >= (opt("caps").minimum ?? 10) &&
        (text.match(/\p{Lu}/gu)?.length ?? 0) * 100 >= n * limit("caps")
      )
        return "caps";
    }
  }
}
export function attachAutomod(
  client: Client,
  history: History,
  project: number,
  log: (s: string) => void,
  accepted: (
    member: import("discord.js").GuildMember,
    channel: string,
    time: number,
  ) => Promise<void>,
) {
  const detector = new Detector();
  async function inspect(m: import("discord.js").Message, edit = false) {
    if (!m.inGuild() || !client.user || m.author.bot || m.webhookId || m.system)
      return;
    const scope = history.scope(project, client.user.id, m.guildId);
    const r = scope.modules().rules;
    const pass = () => {
      if (!edit && m.member)
        return accepted(m.member, m.channelId, m.createdTimestamp);
    };

    if (
      !r.enabled ||
      !client.options.intents.has("MessageContent") ||
      r.channels.includes(m.channelId) ||
      r.channels.includes(m.channel.parentId ?? "")
    )
      return pass();
    const member = m.member;
    if (
      !member ||
      member.id === creatorId ||
      member.permissions.has(P.Administrator) ||
      r.users?.includes(member.id) ||
      r.roles.some((id) => member.roles.cache.has(id))
    )
      return pass();
    const codes = inviteCodes(m.content);
    const servers = r.options?.invites?.allow;
    let allowedInvites = false;
    if (
      r.checks.includes("invites") &&
      servers?.length &&
      codes.length &&
      codes.length <= 5
    ) {
      const invites = await Promise.all(
        [...new Set(codes)].map((code) =>
          client.fetchInvite(code).catch(() => null),
        ),
      );
      if (invites.some((x) => !x))
        log("Не удалось проверить приглашение. Неизвестный код пропущен.");
      allowedInvites = invites.every(
        (x) => !x || servers.includes(x.guild?.id ?? ""),
      );
    }
    const filter = detector.detect(
      [m.guildId, m.channelId, m.author.id].join(":"),
      m.content,
      r,
      Date.now(),
      edit,
      {
        channel: m.channelId,
        parent: m.channel.parentId ?? "",
        user: m.author.id,
        roles: [...member.roles.cache.keys()],
        files: m.attachments.size,
        stickers: m.stickers.size,
        allowedInvites,
      },
    );
    if (!filter) return pass();
    const hit = filters[filter],
      config = r.options?.[filter],
      response = config?.response ?? r.response;
    const record = {
      event: "filter:" + m.id,
      actor: "Автомодерация",
      target: m.author.id,
      created: Date.now(),
      reason: hit + " · канал " + m.channelId,
    };
    if (
      !scope.record(
        { ...record, action: "filter" },
        {
          channel: m.channelId,
          parent: m.channel.parentId ?? undefined,
          roles: [...member.roles.cache.keys()],
        },
      )
    )
      return;
    if (response === "log") return;
    if (!m.deletable) {
      log("Не удалось удалить сообщение. Проверьте права в канале.");
      return;
    }
    await m.delete();
    scope.record({
      ...record,
      event: record.event + "-delete",
      action: "filterDelete",
    });
    if (response !== "delete" && member.manageable)
      await punish(
        m.guild,
        scope,
        {
          action: response,
          user: member.id,
          reason: hit,
          minutes: response === "timeout" ? (config?.minutes ?? 10) : 0,
        },
        "Автомодерация",
        record.event + "-penalty",
        member,
        true,
        m.channelId,
      );
  }
  const report = () =>
    log("Ошибка автомодерации. Проверьте права и иерархию ролей.");
  client.on(Events.MessageCreate, (m) => void inspect(m).catch(report));
  client.on(Events.MessageUpdate, (old, m) => {
    if (!m.partial && m.content !== old.content)
      void inspect(m, true).catch(report);
  });
}
