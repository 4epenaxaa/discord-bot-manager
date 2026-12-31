export const sanctions = {
  warn: "Предупреждение",
  timeout: "Тайм-аут",
  kick: "Исключение",
  ban: "Бан",
  unwarn: "Снять предупреждение",
  clearwarns: "Сбросить предупреждения",
  unmute: "Снять тайм-аут",
  unban: "Разбанить",
} as const;
export const caseLabels: Record<string, string> = {
  ...sanctions,
  unwarn: "Предупреждение снято",
  clearwarns: "Предупреждения сброшены",
  unmute: "Тайм-аут снят",
  textmute: "Текстовый мут",
  textunmute: "Текстовый мут снят",
  voicemute: "Голосовой мут",
  voiceunmute: "Голосовой мут снят",
  unban: "Бан снят",
  revoked: "Снятое предупреждение",
  auto: "Автоматический мут",
  filterWarn: "Автопредупреждение",
};
export type MemberAction = keyof typeof sanctions;
export type Request = {
  action: MemberAction;
  user: string;
  reason: string;
  minutes?: number;
  event?: string;
};
export type Step = {
  count: number;
  action: "warn" | "timeout" | "kick" | "ban";
  minutes: number;
};
export const rights = {
  warn: "Предупреждения",
  timeout: "Мут",
  kick: "Кик",
  ban: "Бан",
  undo: "Отмена наказаний",
  history: "История",
  clear: "Очистка",
  channel: "Настройки канала",
  settings: "Управление защитой",
};
export type Right = keyof typeof rights;
export type Raid = {
  enabled: boolean;
  count: number;
  seconds: number;
  minutes: number;
  age: number;
  pause: boolean;
  role: string;
  channel: string;
};
export const defaultRaid: Raid = {
  enabled: false,
  count: 8,
  seconds: 10,
  minutes: 15,
  age: 0,
  pause: false,
  role: "",
  channel: "",
};
export type Options = {
  raid?: Raid;
  ttl?: number;
  notify?: boolean;
  steps?: Step[];
  access?: Partial<Record<Right, string[]>>;
};
export function validIds(list: string[]) {
  return (
    Array.isArray(list) &&
    list.length <= 500 &&
    list.every((id) => /^\d{1,22}$/.test(id))
  );
}
export function validateOptions(p: Options, days: number) {
  const r = p.raid;
  if (
    r &&
    (typeof r.enabled !== "boolean" ||
      typeof r.pause !== "boolean" ||
      !validIds([r.channel, r.role].filter(Boolean)) ||
      ![
        [r.count, 2, 500],
        [r.seconds, 1, 600],
        [r.minutes, 1, 1440],
        [r.age, 0, 3650],
      ].every(([v, min, max]) => Number.isInteger(v) && v >= min && v <= max))
  )
    throw Error("Проверьте параметры антирейда.");
  const steps = p.steps ?? [];
  if (
    !Number.isInteger(p.ttl ?? 0) ||
    (p.ttl ?? 0) < 0 ||
    (p.ttl ?? 0) > days ||
    !Array.isArray(steps) ||
    steps.length > 30 ||
    new Set(steps.map((s) => s.count)).size !== steps.length ||
    steps.some(
      (s) =>
        !Number.isInteger(s.count) ||
        s.count < 1 ||
        s.count > 1000 ||
        !["timeout", "kick", "ban", "warn"].includes(s.action) ||
        !Number.isInteger(s.minutes) ||
        s.minutes < (s.action === "timeout" ? 1 : 0) ||
        s.minutes > 40320,
    ) ||
    Object.entries(p.access ?? {}).some(
      ([k, v]) => !Object.hasOwn(rights, k) || !validIds(v),
    )
  )
    throw Error(
      "Проверьте пороги, роли и срок предупреждений. Он не должен превышать срок хранения.",
    );
}
