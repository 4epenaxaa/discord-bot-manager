import { onCommandGuild } from "./commandGuild";
import { syncOptions } from "./syncOptions";
import {
  Events,
  type Client,
  type GuildMember,
  type Guild,
  GatewayIntentBits as Intent,
} from "discord.js";
import type { History, Scope } from "./history";
import { attachCommunity, channel, safeRole, setRole } from "./community";
import { attachRoles, roleCommand, lease, expire } from "./leases";
import { inviteCommand, attachInvites, prime, referral, left } from "./invites";
import { attachPanels, publishPanel, panelBody } from "./rolePanels";
import {
  attachCheck,
  expireChecks,
  approve,
  publishCheck,
  beginCheck,
} from "./verification";
import { resume, remember } from "./returning";
import { enqueue, deliverNotices, departure, extras } from "./notices";
import { applyAll, automate } from "./autoRoles";
import { settings, note } from "./peopleStore";
import {
  conditions,
  events,
  type Task,
  type Page,
  type Design,
  type Memory,
  type Settings,
  type Pending,
  type Referral,
  type Lease,
} from "../shared/people";
import { variables } from "./studioPayload";
import { checkDesign } from "../shared/banner";
import { renderBanner } from "./welcomeBanner";
import { example } from "../shared/studioText";
function range(v: number, min = 0, max = 31536000) {
  if (!Number.isSafeInteger(v) || v < min || v > max)
    throw Error("Допустимый диапазон · " + min + "–" + max);
}
function unique(a: string[]) {
  if (a.length !== new Set(a).size)
    throw Error("Найдены повторяющиеся названия, роли или эмодзи.");
}
export function validatePeople(g: Guild, s: Scope, c: Settings) {
  if (JSON.stringify(c).length > 16000000)
    throw Error("Уменьшите объём изображений.");
  const old = settings(s);
  const v = c.verify;
  if (
    v.pending !== old.verify.pending &&
    s.people.list("pending", Number.MAX_SAFE_INTEGER, 1).length
  )
    throw Error("Сначала завершите проверки с предыдущей временной ролью.");
  range(c.restore.days, 1, 3650);
  range(c.age);
  range(v.age);
  range(v.attempts, 1, 100);
  range(v.kick, 0, 525600);
  if (!["off", "reaction", "button", "manual", "captcha"].includes(v.mode))
    throw Error("Способ проверки недоступен.");
  if (v.mode !== "off") {
    if (v.kick && !g.members.me?.permissions.has("KickMembers"))
      throw Error("Для исключения требуется право Kick Members.");
    channel(g, v.channel);
    if (!v.text.trim() || v.text.length > 2000)
      throw Error("Введите правила проверки.");
    for (const r of [...v.roles, v.pending].filter(Boolean)) safeRole(g, r);
    unique([...v.roles, v.pending].filter(Boolean));
  }
  v.message =
    v.channel === old.verify.channel && v.mode === old.verify.mode
      ? old.verify.message
      : "";
  unique(c.designs.map((x) => x.name));
  c.designs.forEach(checkDesign);
  for (const n of c.notices) {
    if (n.channel !== "dm") channel(g, n.channel);
    range(n.delay);
    range(n.remove);
    if (
      !Object.hasOwn(events, n.event) ||
      (!n.template && !n.text.trim()) ||
      n.text.length > 2000 ||
      (n.banner && !c.designs.some((d) => d.name === n.banner))
    )
      throw Error("Проверьте текст события и баннер.");
    if (n.template) {
      const doc = s.studio.get("template", n.template)?.doc;
      if (!doc || doc.controls.some((x) => x.kind !== "link"))
        throw Error("Используйте шаблон без действий или со ссылками.");
    }
  }
  unique(c.rules.map((x) => x.role));
  unique(c.rules.map((x) => x.id));
  for (const r of c.rules) {
    safeRole(g, r.role);
    range(r.delay);
    if (!r.when.length || r.role === v.pending)
      throw Error("Укажите условие и отдельную роль.");
    for (const x of r.when) {
      if (!Object.hasOwn(conditions, x.kind))
        throw Error("Некорректное условие");
      if (x.kind === "role") {
        if (x.value === r.role || !g.roles.cache.has(x.value))
          throw Error("Проверьте зависимую роль.");
      } else if (x.kind === "invite") {
        if (!x.value.trim()) throw Error("Введите код приглашения.");
      } else if (!["boost", "verified", "join"].includes(x.kind))
        range(Number(x.value), 1, 1000000000);
    }
  }
  unique(c.panels.map((x) => x.id));
  for (const p of c.panels) {
    channel(g, p.channel);
    p.message =
      old.panels.find((z) => z.id === p.id && z.channel === p.channel)
        ?.message ?? "";
    if (
      !/^[a-z0-9-]{1,48}$/i.test(p.id) ||
      !["reaction", "menu", "buttons"].includes(p.mode)
    )
      throw Error("Проверьте панель.");
    range(p.items.length, 1, p.mode === "reaction" ? 20 : 25);
    range(p.max, 1, p.items.length);
    range(p.min, 0, p.mode === "menu" ? p.max : Math.min(1, p.max));
    range(p.level);
    unique(p.items.map((x) => x.role));
    if (p.mode === "reaction") unique(p.items.map((x) => x.emoji));
    for (const x of p.items) {
      safeRole(g, x.role);
      range(x.color, 1, 4);
      range(x.limit);
      if (
        !x.label.trim() ||
        x.label.length > 80 ||
        (p.mode === "reaction" && !x.emoji) ||
        x.role === v.pending ||
        v.roles.includes(x.role)
      )
        throw Error(
          "Проверьте подписи, эмодзи и роли панели. Роли проверки должны быть отдельными.",
        );
    }
    panelBody(g, s, p);
  }
}
async function sync(g: Guild, c?: Settings) {
  const commands = await g.commands.fetch();
  for (const b of [roleCommand, inviteCommand]) {
    if (b === inviteCommand && !c) continue;
    const existing = commands.find((x) => x.name === b.name && x.type === 1);
    if (existing && existing.description !== b.description)
      throw Error("Команда занята · /" + b.name);
    if (b === inviteCommand && !c?.track) {
      if (existing) await existing.delete();
    } else if (!existing) await g.commands.create(b);
    else await syncOptions(existing, b.toJSON().options);
  }
}
export function attachPeople(
  client: Client,
  h: History,
  project: number,
  log: (m: string) => void,
) {
  const scope = (g: Guild) => h.scope(project, g.client.user!.id, g.id);
  const passed = async (m: GuildMember, s: Scope) => {
    await resume(m, s);
    await legacy(m, s);
  };
  const legacy = attachCommunity(client, h, project, log, {
    async join(m, s) {
      const cfg = settings(s);

      const db = s.people,
        returning = !!db.get("number", m.id);
      const n = Number(s.state("joinNumber") ?? 0) + 1;
      s.state("joinNumber", String(n));
      db.put("number", m.id, n);
      db.put("joined", m.id, m.joinedTimestamp ?? Date.now());
      db.remove("verified", m.id);
      if (!cfg.track) db.remove("source", m.id);
      await referral(m, s);
      if (
        !m.guild.members.cache.has(m.id) ||
        db.get<number>("joined", m.id)?.value !== m.joinedTimestamp
      ) {
        left(s, m.id);
        return true;
      }
      enqueue(m, s, m.user.bot ? "bot" : returning ? "return" : "join");
      void deliverNotices(m.guild, s).catch(() =>
        log("Ошибка очереди приветствий"),
      );
      if (m.user.bot) return true;
      if (await beginCheck(m, s, cfg.verify)) return true;
      await resume(m, s);
      return false;
    },
    async leave(m, s) {
      if (!s.state("people17")) return;
      remember(m, s);
      left(s, m.id);
      const event = await departure(m, s);
      enqueue(m, s, event);
      await deliverNotices(m.guild, s);
    },
  });
  attachCheck(client, h, project, passed);
  attachRoles(client, h, project);
  attachInvites(client, h, project);
  attachPanels(client, h, project);
  let stopped = false,
    running = false;
  const scans = new Map<string, number>();
  async function tick() {
    if (stopped || running || !client.isReady()) return;
    running = true;
    try {
      for (const g of client.guilds.cache.values()) {
        if (stopped) break;
        const s = scope(g);
        if (
          !s.state("people17") &&
          !s.people.list("lease", Date.now(), 1).length
        )
          continue;
        const c = settings(s);
        await expire(g, s);
        await deliverNotices(g, s);
        await expireChecks(g, s, c.verify);
        for (const row of s.people.list("memory", Date.now()))
          s.people.remove("memory", row.id);
        if (c.rules.length && Date.now() > (scans.get(g.id) ?? 0)) {
          scans.set(g.id, Date.now() + 15000);
          for (const x of s.people.list("watch", Date.now(), 50)) {
            if (stopped) return;
            s.people.put("watch", x.id, true, Date.now() + 15000);
            const m =
              g.members.cache.get(x.id) ??
              (await g.members.fetch(x.id).catch(() => null));
            if (m) await automate(s, m, Date.now(), c.rules);
            else s.people.put("watch", x.id, true, Date.now() + 3600000);
          }
        }
      }
    } catch {
      log("Ошибка автоматизации участников");
    } finally {
      running = false;
    }
  }
  const timer = setInterval(() => void tick(), 5000);
  timer.unref();
  const unregister = onCommandGuild(
    client,
    async (g) => {
      const s = scope(g);
      const c = s.state("people17") ? settings(s) : undefined;
      if (c?.track) void prime(g);
      await sync(g, c);
    },
    log,
    "/role и /invites",
  );
  client.once(Events.ClientReady, () => void tick());
  return {
    stop() {
      stopped = true;
      unregister();
      clearInterval(timer);
    },
    async execute(g: Guild, t: Task): Promise<Page> {
      const s = scope(g),
        db = s.people;
      let result = "",
        preview: string | undefined;
      if (t.op === "save") {
        const c = t.config;
        validatePeople(g, s, c);
        const was = settings(s);
        await sync(g, c);
        if (c.track && !was.track) await prime(g);
        const enabled = !!(
          c.notices.length ||
          c.restore.roles ||
          c.restore.nick ||
          c.track ||
          c.rules.length ||
          c.verify.mode !== "off" ||
          c.panels.some((x) => x.items.some((y) => y.limit))
        );
        db.transaction(() => {
          db.clear("design");
          for (const [i, d] of c.designs.entries())
            db.put("design", d.name, d, i);
          s.saveModules(
            { ...s.modules(), peopleEnabled: enabled },
            "Настройки участников и ролей",
          );
          s.state("people17", JSON.stringify({ ...c, designs: [] }));
          if (!c.restore.roles && !c.restore.nick) db.clear("memory");
          else if (JSON.stringify(was.restore) !== JSON.stringify(c.restore))
            for (const x of db.list<Memory>("memory")) {
              const due = Math.min(
                x.due,
                x.value.left + c.restore.days * 86400000,
              );
              if (due <= Date.now()) db.remove("memory", x.id);
              else
                db.put(
                  "memory",
                  x.id,
                  {
                    ...x.value,
                    nick: c.restore.nick ? x.value.nick : "",
                    roles: c.restore.roles
                      ? x.value.roles.filter(
                          (r) => !c.restore.exclude.includes(r),
                        )
                      : [],
                  },
                  due,
                );
            }
          if (JSON.stringify(was.rules) !== JSON.stringify(c.rules)) {
            db.clear("delay");
            for (const x of db.list("managed"))
              if (
                !c.rules.some(
                  (r) => x.id.startsWith(r.id + ":") && r.role === x.value,
                )
              )
                db.remove("managed", x.id);
          }
        });
        for (const row of db.list<Pending>("pending")) {
          if (c.verify.mode === "off") {
            if (was.verify.pending) {
              const m = await g.members.fetch(row.id).catch(() => null);
              if (m)
                await setRole(s, m, was.verify.pending, false).catch(() =>
                  note(s, row.id, "Не удалось снять роль ожидания"),
                );
            }
            db.remove("pending", row.id);
            db.remove("challenge", row.id);
          } else if (
            c.verify.kick !== was.verify.kick ||
            c.verify.message !== was.verify.message
          ) {
            db.put(
              "pending",
              row.id,
              row.value,
              c.verify.kick && c.verify.message && !row.value.requested
                ? Date.now() + c.verify.kick * 60000
                : Number.MAX_SAFE_INTEGER,
            );
          }
        }

        result =
          enabled && !client.options.intents.has(Intent.GuildMembers)
            ? "Сохранено. Включите Server Members Intent в Discord и перезапустите бота."
            : "Сохранено";
        if (c.verify.mode !== "off" && !c.verify.message)
          result += " · Опубликуйте проверку новичков.";
        if (c.track && !g.members.me?.permissions.has("ManageGuild"))
          result += " · Для приглашений нужно управление сервером.";
      }
      if (t.op === "apply") result = await applyAll(g, s);
      if (t.op === "panel") {
        const p = settings(s).panels.find((x) => x.id === t.id);
        if (!p) throw Error("Сначала сохраните панель.");
        await publishPanel(g, s, p);
        result = "Панель опубликована";
      }
      if (t.op === "verifyPanel") {
        await publishCheck(g, s);
        result = "Проверка опубликована";
      }
      if (t.op === "preview") {
        const m = t.user ? await g.members.fetch(t.user) : undefined;
        const b = await renderBanner(
          t.design,
          m
            ? variables(g, s, "", m, extras(s, m))
            : example(g.name, g.memberCount, ""),
          m?.displayAvatarURL({ extension: "png", size: 256 }) ?? "",
        );
        preview = "data:image/png;base64," + b.toString("base64");
      }
      if (t.op === "approve") {
        await approve(
          await g.members.fetch({ user: t.user, force: true }),
          s,
          passed,
          true,
        );
        result = "Участник одобрен";
      }
      if (t.op === "reset") {
        const row = db.get<Pending>("pending", t.user);
        if (row) db.put("pending", t.user, { ...row.value, tries: 0 }, row.due);
        result = "Попытки сброшены";
      }
      if ("minutes" in t) {
        if (!/^\d{16,22}$/.test(t.user)) throw Error("Выберите участника.");
        if (t.op !== "temp" && !db.get("lease", t.user + ":" + t.role))
          throw Error("Срок уже завершён.");
        await lease(g, s, t.op, t.user, t.role, t.minutes, t.notify);
        result = "Временные роли обновлены";
      }
      return {
        config: {
          ...settings(s),
          designs: db.list<Design>("design").map((x) => x.value),
        },
        result,
        preview,
        templates: s.studio
          .list()
          .filter((x) => x.kind === "template")
          .map(({ id, name }) => ({ id, name })),
        leases: db
          .list<Lease>("lease")
          .map((x) => ({ ...x.value, due: x.due })),
        pending: db.list<Pending>("pending").map((x) => x.value),
        refs: db.list<Referral>("ref").map((x) => x.value),
        history: db
          .list<Page["history"][number]>("history")
          .map((x) => x.value)
          .reverse(),
      };
    },
  };
}
