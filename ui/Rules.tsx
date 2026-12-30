import { Detail } from "./next/Detail";
import { Picker } from "./Picker";
import { ask } from "./ask";
import React, { useState } from "react";
import {
  filters,
  limits,
  responses,
  type Filter,
  type FilterConfig,
  type Rules,
  type ModuleStatus,
  type Choice,
} from "../shared/modules";

export function Choices({
  label,
  items,
  ids,
  change,
}: {
  label: string;
  items: Choice[];
  ids: string[];
  change: (ids: string[]) => void;
}) {
  return (
    <Picker
      label={label}
      kind={label === "Каналы" ? "Каналы" : "Роли"}
      options={items}
      values={ids}
      change={change}
    />
  );
}
export function NumberField({
  label,
  value,
  set,
  max,
  min = 1,
}: {
  label: string;
  value: number;
  set: (n: number) => void;
  max: number;
  min?: number;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
      />
    </label>
  );
}
function List({
  label,
  values = [],
  change,
}: {
  label: string;
  values?: string[];
  change: (v: string[]) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="text"
        placeholder="Через запятую"
        value={values.join(",")}
        onChange={(e) =>
          change(
            e.target.value
              ? e.target.value.split(",").map((x) => x.trim())
              : [],
          )
        }
      />
    </label>
  );
}
export function RulePanel({
  request,
  data,
  busy,
  save,
  exceptions,
  visible,
}: {
  request?: { key: Filter };
  data: ModuleStatus;
  busy: boolean;
  save: (r: Rules) => Promise<void>;
  exceptions: boolean;
  visible: boolean;
}) {
  const [draft, set] = useState<Rules>(),
    [message, notify] = useState(""),
    [key, choose] = useState<Filter>("flood");
  React.useEffect(() => {
    if (request) choose(request.key);
  }, [request]);
  const r = draft ?? data.rules,
    o = r.options?.[key] ?? {};
  function change(fields: Partial<Rules>) {
    set({ ...r, ...fields });
    notify("");
  }
  function edit(fields: Partial<FilterConfig>) {
    change({ options: { ...r.options, [key]: { ...o, ...fields } } });
  }
  const enabled = key === "words" ? !!r.words : r.checks.includes(key);
  const reaction = o.response ?? r.response;
  return (
    <section hidden={!visible} className="rules11">
      {!exceptions ? (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={r.enabled}
              onChange={(e) => change({ enabled: e.target.checked })}
            />
            Проверять сообщения и правки
          </label>
          {!data.contentReady && (
            <p>
              Включите Message Content Intent в Discord Developer Portal,
              сохраните настройки и перезапустите бота.
            </p>
          )}
          <label>
            Общее действие
            <select
              value={r.response}
              onChange={(e) =>
                change({ response: e.target.value as Rules["response"] })
              }
            >
              {(["log", "delete", "warn", "timeout"] as const).map((x) => (
                <option key={x} value={x}>
                  {responses[x]}
                </option>
              ))}
            </select>
          </label>
          <h3>Фильтры</h3>
        </>
      ) : (
        <>
          <h3>Общие исключения автомодерации</h3>
          <p>Боты и администраторы всегда исключены.</p>
          <Picker
            kind="Участники"
            label="Участники"
            values={r.users ?? []}
            change={(users) => change({ users })}
          />
          <Choices
            label="Роли"
            items={data.roles}
            ids={r.roles}
            change={(roles) => change({ roles })}
          />
          <Choices
            label="Каналы"
            items={data.channels}
            ids={r.channels}
            change={(channels) => change({ channels })}
          />
          <h3>Исключения отдельного фильтра</h3>
        </>
      )}
      <div className="filterGrid">
        {(Object.keys(filters) as Filter[]).map((k) => (
          <button
            key={k}
            data-filter-kind={k}
            aria-pressed={key === k}
            onClick={() => choose(k)}
          >
            {(k === "words" ? !!r.words : r.checks.includes(k)) ? "✓ " : ""}
            {filters[k]}
          </button>
        ))}
      </div>
      <div className="modbox">
        <h3>{filters[key]}</h3>
        {exceptions ? (
          <>
            <Picker
              kind="Участники"
              label="Участники"
              values={o.users ?? []}
              change={(users) => edit({ users })}
            />
            <Choices
              label="Роли"
              items={data.roles}
              ids={o.roles ?? []}
              change={(roles) => edit({ roles })}
            />
            <Choices
              label="Каналы"
              items={data.channels}
              ids={o.channels ?? []}
              change={(channels) => edit({ channels })}
            />
          </>
        ) : (
          <>
            {key === "words" ? (
              <Detail>
                <summary>Запрещённые фразы</summary>
                <label>
                  Слова и фразы через запятую · очистите для отключения
                  <textarea
                    maxLength={1000}
                    value={r.words}
                    onChange={(e) => change({ words: e.target.value })}
                  />
                </label>
              </Detail>
            ) : (
              <label className="check">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) =>
                    change({
                      checks: e.target.checked
                        ? [...r.checks, key]
                        : r.checks.filter((k) => k !== key),
                    })
                  }
                />
                Включить фильтр
              </label>
            )}
            {(limits[key] || key === "trap" || key === "invites") && (
              <Detail>
                <summary>
                  {["files", "stickers", "emoji", "trap"].includes(key)
                    ? "Медиа и каналы"
                    : "Условия фильтра"}
                </summary>
                {limits[key] && (
                  <NumberField
                    label={
                      key === "caps"
                        ? "Доля заглавных, %"
                        : "Порог срабатывания"
                    }
                    max={100}
                    value={o.limit ?? limits[key]!}
                    set={(limit) => edit({ limit })}
                  />
                )}
                {key === "caps" && (
                  <NumberField
                    label="Минимум букв"
                    max={1000}
                    value={o.minimum ?? 10}
                    set={(minimum) => edit({ minimum })}
                  />
                )}
                {["flood", "repeat", "stickers", "files"].includes(key) && (
                  <NumberField
                    label="Интервал, сек"
                    max={120}
                    value={o.seconds ?? 8}
                    set={(seconds) => edit({ seconds })}
                  />
                )}
                {key === "trap" && (
                  <label>
                    Канал-ловушка
                    <select
                      value={o.channel ?? ""}
                      onChange={(e) => edit({ channel: e.target.value })}
                    >
                      <option value="">Выберите канал</option>
                      {data.channels.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {key === "invites" && (
                  <Picker
                    kind="Серверы"
                    label="Разрешённые серверы"
                    values={o.allow ?? []}
                    change={(allow) => edit({ allow })}
                  />
                )}
              </Detail>
            )}
            <div className="modgrid">
              {key === "links" && (
                <>
                  <Detail>
                    <summary>Ссылки и приглашения</summary>
                    <List
                      label="Запрещённые домены"
                      values={o.deny}
                      change={(deny) => edit({ deny })}
                    />
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={!!o.denyOnly}
                        onChange={(e) => edit({ denyOnly: e.target.checked })}
                      />
                      Блокировать только перечисленные
                    </label>
                  </Detail>
                </>
              )}
              {["links", "phishing"].includes(key) && (
                <List
                  label="Разрешённые домены"
                  values={o.allow}
                  change={(allow) => edit({ allow })}
                />
              )}
              <Detail>
                <summary>Реакция на нарушение</summary>
                <label>
                  Действие
                  <select
                    value={o.response ?? ""}
                    onChange={(e) =>
                      edit({
                        response: (e.target.value ||
                          undefined) as FilterConfig["response"],
                      })
                    }
                  >
                    <option value="">Общее · {responses[r.response]}</option>
                    {Object.entries(responses).map(([v, label]) => (
                      <option key={v} value={v}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </Detail>
              {reaction === "timeout" && (
                <NumberField
                  label="Мут, мин"
                  max={40320}
                  value={o.minutes ?? 10}
                  set={(minutes) => edit({ minutes })}
                />
              )}
            </div>
            {key === "phishing" && (
              <p>
                Проверка по признакам подмены домена и Punycode. Возможны ложные
                совпадения. Начните с журнала.
              </p>
            )}
            {key === "trap" && (
              <p>Правило срабатывает на любое сообщение в выбранном канале.</p>
            )}
            {key === "invites" && (
              <p>
                Фильтр ссылок действует отдельно. Разрешите нужные домены и там.
              </p>
            )}
            {reaction === "warn" && (
              <p>Предупреждения участвуют в общей лестнице наказаний.</p>
            )}
            {reaction === "ban" && <p>Бан бессрочный.</p>}
          </>
        )}
      </div>
      <div className="actions">
        <button
          data-save=""
          className="primary"
          disabled={!draft || busy}
          onClick={async () => {
            if (
              r.enabled &&
              (r.response !== "log" ||
                Object.values(r.options ?? {}).some(
                  (v) => v.response && v.response !== "log",
                )) &&
              !(await ask(
                "Фильтры смогут удалять сообщения и применять выбранные наказания. Сохранить?",
              ))
            )
              return;
            try {
              await save(r);
              set(undefined);
              notify("Правила сохранены");
            } catch (e) {
              notify(String(e));
            }
          }}
        >
          Сохранить правила
        </button>
        <button
          disabled={busy || !draft}
          onClick={() => {
            set(undefined);
            notify("");
          }}
        >
          Отменить
        </button>
      </div>
      <output>{message}</output>
    </section>
  );
}
