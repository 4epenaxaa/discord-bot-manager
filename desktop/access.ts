import { evaluate } from "./evaluate";
import type { MusicStatus } from "../shared/music";
import type { Guild } from "discord.js";
import type { Scope } from "./history";
import { registry } from "./commandRegistry";
import {
  defaults,
  validate,
  type AccessTask,
  type Config,
  type AccessPage,
} from "../shared/access";
export function config(s: Scope): Config {
  const value = s.state("commands16");
  const config: Config = value ? JSON.parse(value) : defaults();
  for (const id of ["music next", "stats me", "stats voice"])
    delete config.rules[id];
  return config;
}
export async function accessPage(
  g: Guild,
  s: Scope,
  t: AccessTask,
  music?: () => MusicStatus | undefined,
): Promise<AccessPage> {
  let probe: AccessPage["probe"];
  if (t.op === "probe") {
    validate(t.config, registry);
    if (
      !registry.some((x) => x.id === t.id) ||
      !/^\d{16,22}$/.test(t.user) ||
      !/^\d{16,22}$/.test(t.channel)
    )
      throw Error("Выберите команду, участника и канал.");
    const ch =
      g.channels.cache.get(t.channel) ?? (await g.channels.fetch(t.channel));
    if (!ch?.isTextBased()) throw Error("Выберите текстовый канал или ветку.");
    const member = await g.members.fetch({ user: t.user, force: true });
    probe = {
      user: t.user,
      channel: t.channel,
      snapshot: JSON.stringify(t.config),
      id: t.id,
      checks: evaluate(
        s,
        t.config,
        t.id,
        member,
        ch,
        Date.now(),
        t.id.startsWith("music ") ? music?.() : undefined,
      ).checks,
    };
  }
  if (t.op === "report") s.usage.prune(Date.now());
  if (t.op === "save") {
    validate(t.config, registry);
    s.state("commands16", JSON.stringify(t.config));
  }
  return {
    probe,
    report:
      t.op === "report"
        ? (s.usage.report(
            Date.now() -
              ([1, 7, 14, 30].includes(t.days) ? t.days : 7) * 86400000,
          ) as import("../shared/access").Report)
        : undefined,
    directory: [
      ...g.roles.cache.map((r) => ({ id: r.id, label: "@" + r.name })),
      ...g.channels.cache.map((ch) => ({ id: ch.id, label: "#" + ch.name })),
    ],
    items: registry,
    config: config(s),
  };
}
