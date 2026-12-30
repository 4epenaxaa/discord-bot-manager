export type Ranking = {
  enabled: boolean;
  text: number;
  voice: number;
  cooldown: number;
  base: number;
  ratio: number;
  multipliers: {
    kind: "role" | "channel" | "user" | "all";
    id: string;
    factor: number;
    until: number;
  }[];
  rewards: { role: string; level: number }[];
  accent: string;
  background: string;
};
export const initialRank: Ranking = {
  enabled: false,
  text: 20,
  voice: 10,
  cooldown: 60,
  base: 100,
  ratio: 1.2,
  multipliers: [],
  rewards: [],
  accent: "#a893ff",
  background: "#252343",
};
export type Score = { id: string; name: string; xp: number };
export const maxXP = 1_000_000_000;
type Curve = Pick<Ranking, "base" | "ratio">;
export function cost(level: number, curve: Curve) {
  return Math.round(curve.base * curve.ratio ** level);
}
export function progress(xp: number, curve: Curve) {
  let level = 0,
    current = xp,
    needed = cost(0, curve);
  while (needed > 0 && current >= needed) {
    current -= needed;
    needed = cost(++level, curve);
  }
  return { level, current, needed };
}
export function adjustXP(
  xp: number,
  curve: Curve,
  action: string,
  amount: number,
) {
  if (!Number.isSafeInteger(amount) || amount < (action === "set" ? 0 : 1))
    throw Error("Проверьте значение.");
  if (action === "give") {
    if (xp + amount > maxXP) throw Error("Превышен лимит XP.");
    return xp + amount;
  }
  const old = progress(xp, curve);
  const target =
    action === "set"
      ? amount
      : action === "add"
        ? old.level + amount
        : action === "remove"
          ? old.level - amount
          : -1;
  if (target < 0) throw Error("Уровень не может быть ниже нуля.");
  let total = 0;
  for (let n = 0; n < target; n++) {
    total += cost(n, curve);
    if (total > maxXP)
      throw Error("Этот уровень недоступен при текущей формуле.");
  }
  const extra =
    action === "set"
      ? 0
      : Math.floor((old.current * cost(target, curve)) / old.needed);
  return Math.min(maxXP, total + extra);
}
export function points(
  config: Ranking,
  source: "text" | "voice",
  channel: string,
  user: string,
  roles: string[],
  now: number,
) {
  const matches = config.multipliers.filter(
    (m) =>
      (!m.until || m.until > now) &&
      (m.kind === "all" ||
        (m.kind === "role"
          ? roles.includes(m.id)
          : m.id === (m.kind === "user" ? user : channel))),
  );
  const factor = matches.length ? Math.max(...matches.map((x) => x.factor)) : 1;
  return Math.round(config[source] * factor);
}
export function validate(config: Ranking) {
  const int = (x: number, min: number, max: number) =>
    Number.isInteger(x) && x >= min && x <= max;
  if (
    typeof config.enabled !== "boolean" ||
    !int(config.base, 1, 100000) ||
    !Number.isFinite(config.ratio) ||
    config.ratio < 1.01 ||
    config.ratio > 3 ||
    !int(config.cooldown, 5, 3600) ||
    ![config.text, config.voice].every((x) => int(x, 0, 1000)) ||
    ![config.accent, config.background].every((x) => /^#[\da-f]{6}$/i.test(x))
  )
    throw Error("Проверьте значения опыта, интервала и цветов.");
  if (
    !Array.isArray(config.rewards) ||
    config.rewards.length > 20 ||
    config.rewards.some(
      (r) => !int(r.level, 1, 100000) || !/^\d{16,22}$/.test(r.role),
    )
  )
    throw Error("Укажите уровень и роль для каждой награды.");
  if (
    !Array.isArray(config.multipliers) ||
    config.multipliers.length > 20 ||
    config.multipliers.some(
      (m) =>
        !["channel", "role", "user", "all"].includes(m.kind) ||
        (m.kind !== "all" && !/^\d{16,22}$/.test(m.id)) ||
        !Number.isFinite(m.factor) ||
        m.factor < 0 ||
        m.factor > 10 ||
        !int(m.until, 0, 8640000000000000),
    )
  )
    throw Error("Проверьте множители и их цели.");
}

export function formatVoiceTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return (
    Math.floor(seconds / 3600) +
    " ч " +
    (Math.floor(seconds / 60) % 60) +
    " мин " +
    (seconds % 60) +
    " с"
  );
}
