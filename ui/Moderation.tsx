import { Detail } from "./next/Detail";
import { JumpList } from "./next/Section";
import { HeadingControl } from "./navigation";
import { limits, type Filter } from "../shared/modules";

import { tabs as moduleTabs, useModuleTab } from "./navigation";
import { WarningSelect, Single, Entity, useName } from "./Picker";
import { ModuleTabs } from "./ModuleTabs";
import { ask } from "./ask";
import { useState } from "react";
import { Choices, NumberField, RulePanel } from "./Rules";
import type { Policy, Status } from "../shared/bot";
import type { Rules } from "../shared/modules";
import {
  caseLabels,
  rights,
  sanctions,
  defaultRaid,
  validateOptions,
  type Request,
  type Step,
  type Raid,
  type Right,
  type MemberAction,
} from "../shared/moderation";
type Action =
  | { type: "memberInfo"; user: string }
  | { type: "memberAction"; request: Request }
  | { type: "shield"; enabled: boolean };
const tabs = moduleTabs.moderation;
const labels: Record<string, string> = {
  ...caseLabels,
  raid: "Антирейд",
  lock: "Закрытие",
  unlock: "Открытие",
  slowmode: "Медленный режим",
  failed: "Ошибка",
  xp: "Опыт",
  role: "Роли",
  filter: "Фильтр",
  filterDelete: "Автоудаление",

  discord: "Журнал Discord",
  pending: "Бан без подтверждения",
  settings: "Настройки",

  clear: "Очистка",
};
export function Moderation({
  guild: g,
  busy,
  load,
  save,
  saveRules,
  act,
}: {
  guild: Status["guilds"][number];
  busy: boolean;
  load: () => Promise<void>;
  save: (p: Policy) => Promise<void>;
  saveRules: (r: Rules) => Promise<void>;
  act: (a: Action, done: (text: string) => void) => Promise<void>;
}) {
  const [stages, showStages] = useState(false);
  const [tab, page] = useModuleTab(
      "moderation",
      stages ? "Этапы наказаний" : undefined,
      1,
    ),
    [draft, set] = useState<Policy>(),
    [msg, report] = useState(""),
    [query, search] = useState(""),
    [kind, choose] = useState(""),
    [user, select] = useState(""),
    [reason, explain] = useState(""),
    [action, pick] = useState<MemberAction>("warn"),
    [minutes, time] = useState(10),
    [event, number] = useState("");
  const userName = useName(user);
  const [historyUser, filterUser] = useState("");
  const [filterRequest, requestFilter] = useState<{ key: Filter }>();
  const p = draft ?? g.policy;
  if (!p) return null;

  const rules = g.modules.rules;
  function filterLink(key: Filter, name: string, detail: string) {
    return (
      <button
        className="settingRow drill"
        onClick={() => {
          requestFilter({ key });
          open(2);
        }}
      >
        {name}
        <span>{!rules.enabled ? "Проверка выключена" : detail}</span>
      </button>
    );
  }
  const steps = p.steps ?? [],
    r = p.raid ?? defaultRaid;
  function change(fields: Partial<Policy>) {
    set({ ...p!, ...fields });
    report("");
  }
  function raid(fields: Partial<Raid>) {
    change({ raid: { ...r, ...fields } });
  }
  function step(i: number, fields: Partial<Step>) {
    change({ steps: steps.map((s, n) => (n === i ? { ...s, ...fields } : s)) });
  }
  function open(n: number) {
    showStages(false);
    page(n);
    report("");
  }
  async function run(a: Action) {
    report("");
    try {
      await act(a, (text) => {
        if (a.type === "memberInfo") void ask(text, "Карточка участника", "");
        else report(text);
      });
    } catch (e) {
      report(String(e));
    }
  }
  const rows =
    g.history?.filter(
      (x) =>
        (!historyUser || x.target === historyUser || x.actor === historyUser) &&
        (!kind || x.action === kind) &&
        [x.actor, x.target, x.event, x.reason]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    ) ?? [];
  const active = (g.raidUntil ?? 0) > Date.now();

  return (
    <section className="mod mod11 modulePage chapter">
      <ModuleTabs
        labels={tabs.map((v, i) =>
          i === 2 ? "Фильтры" : i === 6 ? "Журнал" : v,
        )}
        active={tab}
        onSelect={open}
      />
      <JumpList
        links={[
          ["Автомодерация", () => open(2)],
          [
            "Этапы наказаний",
            () => {
              open(1);
              showStages(true);
            },
          ],
          ["Действия с участником", () => open(5)],
          ["Журнал модерации", () => open(6)],
        ]}
        title="Защита сервера"
        tip="Бот может управлять только ролями ниже своей. Проверьте права перед настройкой наказаний."
      />
      <div className="chapterBody">
        {tab !== 0 && <h2 className="chapterTitle">{tabs[tab]}</h2>}
        {tab === 0 && (
          <div>
            <HeadingControl section="moderation">
              <label className="check master">
                <input
                  type="checkbox"
                  aria-label="Включить команды модерации"
                  title="Команды модерации и /userinfo"
                  checked={p.enabled}
                  onChange={(e) => change({ enabled: e.target.checked })}
                />
              </label>
            </HeadingControl>
            <h2>Защита чата</h2>
            <p>Проверяйте сообщения и управляйте доступом к командам.</p>
            {filterLink(
              "flood",
              "Спам и флуд",
              rules.checks.includes("flood")
                ? (rules.options?.flood?.limit ?? limits.flood) +
                    " за " +
                    (rules.options?.flood?.seconds ?? 8) +
                    " сек"
                : "Выкл.",
            )}
            {filterLink(
              "words",
              "Запрещённые фразы",
              rules.words ? "Список настроен" : "Не заданы",
            )}
            {filterLink(
              "links",
              "Проверка ссылок",
              rules.checks.includes("links")
                ? "Вкл."
                : rules.checks.includes("invites")
                  ? "Только приглашения"
                  : "Выкл.",
            )}
            <h2>Наказания</h2>
            <label className="check settingRow">
              <input
                type="checkbox"
                checked={!!p.notify}
                onChange={(e) => change({ notify: e.target.checked })}
              />
              Уведомлять участника в личных сообщениях
            </label>
            <label className="check settingRow">
              <input
                type="checkbox"
                checked={!!p.audit}
                disabled={!p.audit && !g.canAudit}
                onChange={(e) => change({ audit: e.target.checked })}
              />
              События аудита Discord
            </label>
            {!g.canAudit && (
              <small>Боту нужно право просмотра журнала аудита.</small>
            )}
            <label className="settingRow">
              Хранить историю наказаний
              <select
                value={p.days}
                onChange={(e) => change({ days: Number(e.target.value) })}
              >
                {[7, 30, 90, 365].map((d) => (
                  <option key={d} value={d}>
                    {d} дн.
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {tab === 1 && (
          <>
            {!stages ? (
              <>
                <NumberField
                  label="Срок предупреждений в днях · 0 до удаления из журнала"
                  min={0}
                  max={p.days}
                  value={p.ttl ?? 0}
                  set={(ttl) => change({ ttl })}
                />
                <button
                  type="button"
                  className="settingRow drill"
                  data-inspect="Этапы наказаний"
                  onClick={() => showStages(true)}
                >
                  Этапы наказаний
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  data-return
                  className="back24"
                  onClick={() => showStages(false)}
                >
                  ← Наказания
                </button>
                <h3>Этапы наказаний</h3>
                <p>
                  При достижении порога бот применяет одно действие. Этап
                  «Предупреждение» оставляет только запись о нарушении.
                  Автомодерация использует эти же пороги.
                </p>
                {!steps.length && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={p.auto}
                      onChange={(e) => change({ auto: e.target.checked })}
                    />
                    Мут на 10 минут за каждое третье предупреждение
                  </label>
                )}
                {steps.map((s, i) => (
                  <Detail key={i} caption="Этап наказания">
                    <summary>
                      Этап {i + 1}
                      <span className="rowValue24">
                        {s.count} · {sanctions[s.action]}
                      </span>
                    </summary>
                    <div className="modbox">
                      <NumberField
                        label="Предупреждений"
                        max={1000}
                        value={s.count}
                        set={(count) => step(i, { count })}
                      />
                      <label>
                        Действие
                        <select
                          value={s.action}
                          onChange={(e) =>
                            step(i, {
                              action: e.target.value as Step["action"],
                              minutes: e.target.value === "timeout" ? 10 : 0,
                            })
                          }
                        >
                          {(["warn", "timeout", "kick", "ban"] as const).map(
                            (x) => (
                              <option key={x} value={x}>
                                {sanctions[x]}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      {(s.action === "timeout" || s.action === "ban") && (
                        <NumberField
                          label={
                            s.action === "ban"
                              ? "Минуты · 0 навсегда"
                              : "Минуты"
                          }
                          min={s.action === "ban" ? 0 : 1}
                          max={40320}
                          value={s.minutes}
                          set={(minutes) => step(i, { minutes })}
                        />
                      )}
                      <button
                        onClick={(e) => {
                          e.currentTarget.closest("dialog")?.close();
                          change({ steps: steps.filter((_, n) => n !== i) });
                        }}
                      >
                        Удалить этап
                      </button>
                    </div>
                  </Detail>
                ))}
                <button
                  disabled={steps.length >= 30}
                  onClick={() =>
                    change({
                      auto: false,
                      steps: [
                        ...steps,
                        {
                          count: Math.max(0, ...steps.map((s) => s.count)) + 1,
                          action: "warn",
                          minutes: 0,
                        },
                      ],
                    })
                  }
                >
                  + Добавить этап
                </button>
              </>
            )}
          </>
        )}
        <RulePanel
          request={filterRequest}
          data={g.modules}
          busy={busy}
          save={saveRules}
          visible={tab === 2 || tab === 4}
          exceptions={tab === 4}
        />
        {tab === 3 && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={r.enabled}
                onChange={(e) => raid({ enabled: e.target.checked })}
              />
              Отслеживать массовый вход
            </label>
            {!g.modules.membersReady && (
              <p>
                Для автоматической защиты включите Server Members Intent в
                Developer Portal и перезапустите бота после сохранения.
              </p>
            )}
            <Detail>
              <summary>Условия антирейда</summary>
              <div className="raidConditions">
                <NumberField
                  label="Участников"
                  value={r.count}
                  min={2}
                  max={500}
                  set={(count) => raid({ count })}
                />
                <NumberField
                  label="Интервал, сек"
                  value={r.seconds}
                  max={600}
                  set={(seconds) => raid({ seconds })}
                />
                <NumberField
                  label="Время защиты, мин"
                  value={r.minutes}
                  max={1440}
                  set={(minutes) => raid({ minutes })}
                />
                <NumberField
                  label="Минимальный возраст аккаунта, дней"
                  value={r.age}
                  min={0}
                  max={3650}
                  set={(age) => raid({ age })}
                />
                <label>
                  Канал оповещений
                  <select
                    value={r.channel}
                    onChange={(e) => raid({ channel: e.target.value })}
                  >
                    <option value="">Только журнал</option>
                    {g.modules.channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Роль карантина
                  <select
                    value={r.role}
                    onChange={(e) => raid({ role: e.target.value })}
                  >
                    <option value="">Без роли</option>
                    {g.modules.assignable.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </Detail>
            <p>
              Настройте запреты роли в Discord. Роль получают новые участники во
              время защиты и слишком молодые аккаунты даже вне рейда. Снимается
              вручную после проверки.
            </p>
            <label className="check">
              <input
                type="checkbox"
                checked={r.pause}
                onChange={(e) => raid({ pause: e.target.checked })}
              />
              Приостанавливать приглашения · требуется управление сервером
            </label>
            <button
              disabled={busy || !!draft || !r.enabled}
              onClick={async () => {
                if (
                  await ask(
                    active ? "Остановить защиту?" : "Включить защиту сейчас?",
                  )
                )
                  void run({ type: "shield", enabled: !active });
              }}
            >
              {active
                ? "Выключить защиту до " +
                  new Date(g.raidUntil!).toLocaleTimeString()
                : "Включить защиту сейчас"}
            </button>
          </>
        )}
        {tab === 7 && (
          <>
            <p>
              Ограничения дополняют права Discord. Пустой список оставляет
              штатные права. Администраторы и владелец приложения сохраняют
              доступ. Управление защитой относится к /raid.
            </p>
            {(Object.keys(rights) as Right[]).map((k) => (
              <Choices
                key={k}
                label={rights[k]}
                items={g.modules.roles}
                ids={p.access?.[k] ?? []}
                change={(roles) =>
                  change({ access: { ...p.access, [k]: roles } })
                }
              />
            ))}
          </>
        )}
        {draft && [0, 1, 3, 7].includes(tab) && (
          <div className={draft ? "actions saveDock" : "actions"}>
            <button
              data-save=""
              className="primary"
              disabled={!draft || busy}
              onClick={async () => {
                try {
                  validateOptions(p, p.days);
                  if (
                    p.days < (g.policy?.days ?? 0) &&
                    !(await ask(
                      "Удалить завершённые записи старше выбранного срока?",
                    ))
                  )
                    return;
                  if (
                    steps.some(
                      (s) => s.action === "ban" || s.action === "kick",
                    ) &&
                    !(await ask(
                      "Подтвердите автоматические исключения или баны по указанным порогам.",
                    ))
                  )
                    return;
                  await save(p);
                  set(undefined);
                  report("Настройки сохранены");
                } catch (e) {
                  report(String(e));
                }
              }}
            >
              Сохранить настройки
            </button>
            <button
              disabled={busy || !draft}
              onClick={() => {
                set(undefined);
                report("");
              }}
            >
              Отменить
            </button>
          </div>
        )}
        {tab === 5 && (
          <>
            <Single
              kind={action === "unban" ? "Заблокированные" : "Участники"}
              label={
                action === "unban" ? "Заблокированный пользователь" : "Участник"
              }
              value={user}
              change={(id) => {
                select(id);
                report("");
                number("");
              }}
            />
            <button
              disabled={busy || !user}
              onClick={() => run({ type: "memberInfo", user })}
            >
              Показать карточку
            </button>
            <div className="modgrid">
              <Detail caption="Действия с участником">
                <summary>{sanctions[action]}</summary>
                <label>
                  Действие
                  <select
                    data-sanction
                    value={action}
                    onChange={(e) => {
                      if ((action === "unban") !== (e.target.value === "unban"))
                        select("");
                      number("");
                      pick(e.target.value as MemberAction);
                    }}
                  >
                    {Object.entries(sanctions).map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              </Detail>
              {action === "unwarn" && (
                <WarningSelect user={user} value={event} change={number} />
              )}
              {(action === "ban" || action === "timeout") && (
                <Detail caption="Изменить значение">
                  <summary>Длительность · {minutes} мин.</summary>
                  <NumberField
                    label={action === "ban" ? "Минуты · 0 навсегда" : "Минуты"}
                    min={action === "ban" ? 0 : 1}
                    max={40320}
                    value={minutes}
                    set={time}
                  />
                </Detail>
              )}
            </div>
            <Detail caption="Причина наказания">
              <summary>{reason || "Причина наказания"}</summary>
              <label>
                Причина · необязательно
                <input
                  type="text"
                  value={reason}
                  maxLength={200}
                  onChange={(e) => explain(e.target.value)}
                />
              </label>
            </Detail>
            <button
              className="primary applyPenalty"
              disabled={
                busy ||
                !user ||
                !g.policy?.enabled ||
                (action === "unwarn" && !event)
              }
              onClick={async () => {
                if (
                  await ask(
                    g.name +
                      " · " +
                      sanctions[action] +
                      " · " +
                      userName +
                      (action === "ban" || action === "timeout"
                        ? minutes
                          ? " · " + minutes + " мин"
                          : " · навсегда"
                        : "") +
                      "?",
                  )
                )
                  void run({
                    type: "memberAction",
                    request: {
                      user,
                      action,
                      reason,
                      minutes:
                        action === "timeout" || action === "ban" ? minutes : 0,
                      event: action === "unwarn" ? event : undefined,
                    },
                  });
              }}
            >
              Применить
            </button>
          </>
        )}
        {tab === 6 && (
          <>
            {g.policy?.audit && (
              <button
                disabled={busy || !!draft || !g.canAudit}
                onClick={async () => {
                  try {
                    await load();
                    report("Проверены последние 50 событий Discord");
                  } catch (e) {
                    report(String(e));
                  }
                }}
              >
                Загрузить аудит Discord
              </button>
            )}
            <h3>Общий журнал · последние 100 записей</h3>
            <select
              aria-label="Тип действия"
              value={kind}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Все действия</option>
              {Object.entries(labels).map(([id, l]) => (
                <option key={id} value={id}>
                  {l}
                </option>
              ))}
            </select>
            <Single
              kind="Участники"
              label="Участник или модератор"
              value={historyUser}
              change={filterUser}
            />
            <input
              type="search"
              placeholder="Поиск по причине"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {!rows.length && (
              <p role="status">
                {query || kind || historyUser
                  ? "По этим фильтрам записей нет."
                  : "В журнале пока нет записей."}
              </p>
            )}
            {rows.map((x) => (
              <div key={x.event} className="audit">
                <b>{labels[x.action] ?? x.action}</b> ·{" "}
                {new Date(x.created).toLocaleString("ru")}
                <p>
                  <Entity id={x.actor} /> → <Entity id={x.target} />
                  <br />
                  {x.reason}
                  {x.expires
                    ? " · до " + new Date(x.expires).toLocaleString("ru")
                    : ""}
                </p>
                {/^\d{16,22}$/.test(x.target) &&
                  [
                    "warn",
                    "ban",
                    "timeout",
                    "auto",
                    "kick",
                    "revoked",
                  ].includes(x.action) && (
                    <button
                      onClick={() => {
                        select(x.target);
                        number(x.event);
                        explain("");
                        pick(
                          x.action === "warn"
                            ? "unwarn"
                            : x.action === "ban"
                              ? "unban"
                              : x.action === "timeout" || x.action === "auto"
                                ? "unmute"
                                : "warn",
                        );
                        open(5);
                      }}
                    >
                      К участнику
                    </button>
                  )}
              </div>
            ))}
          </>
        )}
        <output>{msg}</output>
      </div>
    </section>
  );
}
