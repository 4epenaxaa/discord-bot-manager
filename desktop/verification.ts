import { creatorId } from "./creator";
import {
  ActionRowBuilder,
  ButtonBuilder,
  StringSelectMenuBuilder,
  Events,
  type Client,
  type Guild,
  type GuildMember,
} from "discord.js";
import { randomInt, randomUUID } from "node:crypto";
import type { History, Scope } from "./history";
import type { Pending, Verify } from "../shared/people";
import { settings, note } from "./peopleStore";
import { channel, setRole } from "./community";
import { listen, outcome } from "./interaction";
type Passed = (m: GuildMember, s: Scope) => Promise<void>;
export async function publishCheck(g: Guild, s: Scope) {
  const cfg = settings(s),
    v = cfg.verify;
  if (v.mode === "off") throw Error("Сохраните способ проверки.");
  const dest = channel(g, v.channel),
    msg = await dest.send({
      content: v.text,
      components:
        v.mode === "reaction"
          ? []
          : [
              new ActionRowBuilder<ButtonBuilder>().addComponents(
                new ButtonBuilder()
                  .setStyle(3)
                  .setCustomId("check17:start")
                  .setLabel(
                    v.mode === "manual" ? "Подать заявку" : "Принять правила",
                  ),
              ),
            ],
      allowedMentions: { parse: [] },
    });
  v.message = msg.id;
  for (const row of s.people.list<Pending>("pending"))
    if (!row.value.requested)
      s.people.put(
        "pending",
        row.id,
        row.value,
        v.kick ? Date.now() + v.kick * 60000 : Number.MAX_SAFE_INTEGER,
      );
  s.state("people17", JSON.stringify(cfg));
  if (v.mode === "reaction") await msg.react("✅");
}
export async function beginCheck(m: GuildMember, s: Scope, v: Verify) {
  if (m.id === creatorId || v.mode === "off") return false;
  const entry: Pending = {
    user: m.id,
    joined: m.joinedTimestamp ?? Date.now(),
    tries: 0,
    requested: false,
  };
  s.people.put(
    "pending",
    m.id,
    entry,
    v.kick ? Date.now() + v.kick * 60000 : Number.MAX_SAFE_INTEGER,
  );
  if (v.pending) await setRole(s, m, v.pending, true);
  note(s, m.id, "Ожидание проверки");
  return true;
}
export function eligibleCheck(v: Verify, p: Pending, m: GuildMember) {
  return (
    !m.pending &&
    !m.user.bot &&
    p.joined === m.joinedTimestamp &&
    Date.now() - m.user.createdTimestamp >= v.age * 86400000 &&
    p.tries < v.attempts
  );
}
const approvals = new WeakMap<Guild, Set<string>>();
export async function approve(
  m: GuildMember,
  s: Scope,
  passed: Passed,
  manual = false,
) {
  const set = approvals.get(m.guild) ?? new Set<string>();
  approvals.set(m.guild, set);
  if (set.has(m.id)) throw Error("Проверка уже выполняется.");
  set.add(m.id);
  try {
    await finishCheck(m, s, passed, manual);
  } finally {
    set.delete(m.id);
  }
}
async function finishCheck(
  m: GuildMember,
  s: Scope,
  passed: Passed,
  manual = false,
) {
  const v = settings(s).verify,
    p = s.people.get<Pending>("pending", m.id);
  if (
    !p ||
    !eligibleCheck(v, p.value, m) ||
    (!manual && ["off", "manual"].includes(v.mode)) ||
    m.roles.cache.has(s.policy().raid?.role ?? "")
  )
    throw Error("Проверьте возраст аккаунта, попытки и карантин.");
  for (const id of v.roles) await setRole(s, m, id, true);
  if (v.pending) await setRole(s, m, v.pending, false);
  if (!s.people.remove("pending", m.id)) return;
  s.people.put("verified", m.id, true);
  s.people.remove("challenge", m.id);
  note(s, m.id, "Проверка пройдена");
  await passed(m, s);
}
export async function expireChecks(g: Guild, s: Scope, v: Verify) {
  if (v.mode === "off" || !v.message || !v.kick) return;
  for (const { value: p } of s.people.list<Pending>(
    "pending",
    Date.now(),
    20,
  )) {
    if (
      p.user === creatorId ||
      p.requested ||
      p.joined + v.kick * 60000 > Date.now() ||
      approvals.get(g)?.has(p.user)
    )
      continue;
    try {
      const m = await g.members.fetch({ user: p.user, force: true });
      const active = s.people.get<Pending>("pending", p.user);
      const cfg = settings(s).verify;
      if (
        !active ||
        active.value.requested ||
        active.value.joined !== p.joined ||
        cfg.mode === "off" ||
        cfg.message !== v.message ||
        approvals.get(g)?.has(p.user)
      )
        continue;
      if (m.joinedTimestamp !== p.joined) {
        s.people.remove("pending", p.user);
        continue;
      }
      const message = await channel(g, v.channel).messages.fetch(v.message);
      if (
        message.author.id !== g.client.user.id ||
        !m.permissionsIn(message.channelId).has("ViewChannel")
      )
        throw Error();
      if (
        m.kickable &&
        !m.pending &&
        m.joinedTimestamp === p.joined &&
        !approvals.get(g)?.has(p.user) &&
        s.people.get<Pending>("pending", p.user)?.value.requested === false &&
        settings(s).verify.message === v.message &&
        settings(s).verify.kick === v.kick
      ) {
        await m.kick("Истёк срок проверки");
        s.people.remove("pending", p.user);
        note(s, p.user, "Истёк срок проверки · исключение");
      }
    } catch (e) {
      if ((e as { code?: number }).code === 10007) {
        s.people.remove("pending", p.user);
        continue;
      }
      const row = s.people.get<Pending>("pending", p.user);
      if (!row || row.value.joined !== p.joined || row.value.requested)
        continue;
      note(s, p.user, "Ошибка проверки срока");
      s.people.put("pending", p.user, row.value, Date.now() + 3600000);
    }
  }
}
export function attachCheck(
  client: Client,
  h: History,
  project: number,
  passed: Passed,
) {
  listen(client, "check17", async (i) => {
    if (
      !i.inCachedGuild() ||
      !(i.isButton() || i.isStringSelectMenu()) ||
      !i.customId.startsWith("check17:")
    )
      return;
    await i.deferReply({ flags: 64 });
    const s = h.scope(project, i.applicationId, i.guildId),
      v = settings(s).verify,
      p = s.people.get<Pending>("pending", i.user.id);
    try {
      if (
        !p ||
        !eligibleCheck(v, p.value, i.member) ||
        i.channelId !== v.channel ||
        i.message.author.id !== i.applicationId ||
        (i.isButton() && i.message.id !== v.message) ||
        v.mode === "off" ||
        v.mode === "reaction"
      )
        throw Error();
      if (v.mode === "manual") {
        p.value.requested = true;
        s.people.put("pending", i.user.id, p.value, Number.MAX_SAFE_INTEGER);
        note(s, i.user.id, "Заявка на проверку");
        await i.editReply("Заявка передана модератору.");
        return;
      }
      if (v.mode === "captcha") {
        if (i.isButton()) {
          const a = randomInt(2, 25),
            b = randomInt(2, 25),
            nonce = randomUUID(),
            start = a + b - randomInt(5);
          s.people.put(
            "challenge",
            i.user.id,
            { nonce, answer: String(a + b) },
            Date.now() + 90000,
          );
          await i.editReply({
            content: "Сколько будет " + a + " + " + b + "?",
            components: [
              new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
                new StringSelectMenuBuilder()
                  .setCustomId("check17:" + nonce)
                  .addOptions(
                    Array.from({ length: 5 }, (_, k) => ({
                      label: String(start + k),
                      value: String(start + k),
                    })),
                  ),
              ),
            ],
          });
          return;
        }
        const challenge = s.people.get<{ nonce: string; answer: string }>(
          "challenge",
          i.user.id,
        );
        if (
          !challenge ||
          challenge.due < Date.now() ||
          i.customId !== "check17:" + challenge.value.nonce
        )
          throw Error();
        s.people.remove("challenge", i.user.id);
        if (challenge.value.answer !== i.values[0]) {
          p.value.tries++;
          s.people.put("pending", i.user.id, p.value, p.due);
          throw Error();
        }
      }
      await approve(i.member, s, passed);
      await i.editReply("Проверка пройдена.");
    } catch {
      note(s, i.user.id, "Проверка отклонена");
      outcome(i, "Проверка отклонена");
      await i.editReply(
        "Проверьте ответ, возраст аккаунта и число попыток. Обратитесь к модератору.",
      );
    }
  });
  client.on(Events.MessageReactionAdd, async (r, u) => {
    const g = r.message.guild;
    if (!g || u.bot || r.emoji.name !== "✅") return;
    const s = h.scope(project, g.client.user!.id, g.id),
      v = settings(s).verify;
    if (v.mode !== "reaction" || v.message !== r.message.id) return;
    try {
      await approve(await g.members.fetch(u.id), s, passed);
    } catch {
      note(s, u.id, "Проверка реакцией отклонена");
    }
  });
}
