import { inform } from "./ask";
import { Detail, ValueRow, Subpage } from "./next/Detail";
import { JumpList } from "./next/Section";
import { SetupHint } from "./SectionPanel";
import { tabs as moduleTabs, useModuleTab } from "./navigation";
import { Picker } from "./Picker";
import React, { useState } from "react";
import {
  metrics,
  initialStats,
  display,
  iso,
  localDay,
  sorted,
  leaders,
  frequencies,
  type Dashboard,
  type Metric,
  type StatsTask,
  type StatRow,
} from "../shared/stats";
import type { Status } from "../shared/bot";
import "./stats.css";
type Guild = Status["guilds"][number];
function toggle<T>(list: T[], value: T) {
  return list.includes(value)
    ? list.filter((x) => x !== value)
    : [...list, value];
}
const tabs = moduleTabs.statistics;
const overview: Metric[] = [
  "active",
  "messages",
  "voice",
  "sessions",
  "joins",
  "leaves",
  "growth",
  "punishments",
  "xp",
];
function Tiles({
  values,
  keys,
  previous,
}: {
  values: Dashboard["current"];
  keys: Metric[];
  previous?: Dashboard["current"];
}) {
  return (
    <div className="tiles13">
      {keys.map((k) => {
        const delta = previous ? values[k] - previous[k] : 0;
        return (
          <div
            key={k}
            data-trend={
              !previous || delta === 0 ? "steady" : delta > 0 ? "up" : "down"
            }
          >
            <small>{metrics[k]}</small>
            <strong>{display(k, values[k])}</strong>
            {previous && (
              <small>
                {delta < 0 ? "−" : delta > 0 ? "+" : ""}
                {display(k, Math.abs(delta))}
              </small>
            )}
          </div>
        );
      })}
    </div>
  );
}
function Charts({
  data: d,
  overviewOnly = false,
}: {
  data: Dashboard;
  overviewOnly?: boolean;
}) {
  const bars = d.series.length <= 31;
  const [metric, pick] = useState<Metric>("messages"),
    [hover, focus] = useState(-1);
  if (!d.series.length) return <p>Нет данных за выбранный период.</p>;
  const values = d.series.map((x) => x.values[metric]);
  const bottom = Math.min(0, ...values),
    top = Math.max(bottom + 1, 0, ...values);
  const x = (i: number) =>
    bars
      ? 64 + ((i + 0.5) * 824) / values.length
      : d.series.length === 1
        ? 476
        : 64 + (i * 824) / (values.length - 1);
  const y = (n: number) => 14 + (166 * (top - n)) / (top - bottom);
  const points = values.map((n, i) => x(i) + "," + y(n)).join(" ");

  const point = d.series[hover] ?? d.series.at(-1)!;
  return (
    <div className="statCharts">
      <div className="modbox">
        <h4>Динамика</h4>
        <div className="bar13">
          <ValueRow title="Показатель графика" value={metrics[metric]}>
            <select
              aria-label="График"
              value={metric}
              onChange={(e) => pick(e.target.value as Metric)}
            >
              {overview.map((k) => (
                <option key={k} value={k}>
                  {metrics[k]}
                </option>
              ))}
            </select>
          </ValueRow>
          <b>
            {point.label} · {display(metric, point.values[metric])}
          </b>
        </div>
        <svg
          className="activityLine"
          viewBox="0 -12 912 227"
          role="img"
          aria-label={metrics[metric]}
          onMouseLeave={() => focus(-1)}
        >
          {Array.from({ length: 5 }, (_, i) => {
            const v = bottom + ((top - bottom) * i) / 4;
            return (
              <g key={i}>
                <line
                  x1={60}
                  x2={890}
                  y1={y(v)}
                  y2={y(v)}
                  stroke="var(--line)"
                />
                <text x="54" y={y(v) + 5} textAnchor="end">
                  {v.toLocaleString("ru", {
                    notation: "compact",
                    maximumFractionDigits: 2,
                  })}
                </text>
              </g>
            );
          })}
          {!bars && (
            <>
              <polygon
                points={
                  x(0) +
                  "," +
                  y(0) +
                  " " +
                  points +
                  " " +
                  x(values.length - 1) +
                  "," +
                  y(0)
                }
                fill="var(--accent)"
                opacity=".12"
              />
              <polyline
                points={points}
                fill="none"
                stroke="var(--accent)"
                strokeWidth={3}
              />
            </>
          )}
          {d.series.map(({ label }, i) => (
            <g key={i} onMouseEnter={() => focus(i)} onClick={() => focus(i)}>
              <title>{label + " · " + display(metric, values[i])}</title>
              {bars && (
                <rect
                  x={x(i) - Math.min(32, 300 / values.length)}
                  y={Math.min(y(0), y(values[i]))}
                  width={Math.min(64, 600 / values.length)}
                  height={Math.abs(y(values[i]) - y(0))}
                  rx="5"
                  fill={hover === i ? "#b6aeff" : "#7061e6"}
                />
              )}
              {bars && values.length <= 7 && (
                <text
                  x={x(i)}
                  y={Math.min(y(0), y(values[i])) - 7}
                  textAnchor="middle"
                >
                  {values[i].toLocaleString("ru", { notation: "compact" })}
                </text>
              )}
              {!bars && (values.length < 35 || hover === i) && (
                <circle
                  cx={x(i)}
                  cy={y(values[i])}
                  r={hover === i ? 6 : 4}
                  fill="var(--accent)"
                />
              )}
              {i % Math.ceil(values.length / 7) === 0 && (
                <text
                  x={x(i)}
                  y="206"
                  textAnchor={
                    i === 0
                      ? "start"
                      : i === values.length - 1
                        ? "end"
                        : "middle"
                  }
                >
                  {label.slice(0, 10)}
                </text>
              )}
              <rect
                x={
                  x(i) -
                  412 / Math.max(1, bars ? values.length : values.length - 1)
                }
                width={
                  824 / Math.max(1, bars ? values.length : values.length - 1)
                }
                height={184}
                fill="transparent"
              />
            </g>
          ))}
        </svg>
      </div>
      {!overviewOnly && (
        <Detail className="rowDetails heatPanel">
          <summary>Активность по часам</summary>
          <Heat data={d} />
        </Detail>
      )}
    </div>
  );
}
function Insights({ d }: { d: Dashboard }) {
  const best = d.series.reduce<Dashboard["series"][number] | undefined>(
    (a, b) => (!a || a.values.messages < b.values.messages ? b : a),
    undefined,
  );
  const date =
    best && /^\d{4}-\d{2}-\d{2}$/.test(best.label)
      ? new Date(best.label).toLocaleDateString("ru-RU", {
          weekday: "long",
          month: "long",
          day: "numeric",
          timeZone: "UTC",
        })
      : best?.label;
  return (
    <>
      {best && best.values.messages > 0 && date && (
        <Detail>
          <summary>{date[0].toUpperCase() + date.slice(1)}</summary>
          <p>Больше всего сообщений за выбранный период</p>
          <Tiles values={best.values} keys={["messages", "active", "voice"]} />
        </Detail>
      )}
      <Detail>
        <summary>Движение участников</summary>
        <Tiles
          values={d.current}
          previous={d.previous}
          keys={["joins", "leaves", "growth"]}
        />
        <Detail>
          <summary>Вступления и выходы</summary>
          {d.series.map((x) => (
            <p key={x.label}>
              {x.label} · Вступили {x.values.joins} · Вышли {x.values.leaves}
            </p>
          ))}
        </Detail>
      </Detail>
      <Detail>
        <summary>Время в голосе</summary>
        <Tiles
          values={d.current}
          previous={d.previous}
          keys={["voice", "sessions", "average", "peak"]}
        />
        <Detail>
          <summary>Лидеры по времени в голосе</summary>
          {sorted(d.people, "voice")
            .filter((p) => p.voice > 0)
            .slice(0, 10)
            .map((p) => (
              <p key={p.id}>
                {p.name} · {display("voice", p.voice)}
              </p>
            ))}
          {!d.people.some((p) => p.voice > 0) && <p>Нет данных</p>}
        </Detail>
      </Detail>
      <Detail>
        <summary>Как читать изменения</summary>
        <p>Прирост равен числу вступлений за вычетом выходов.</p>
        <p>
          {d.previous
            ? "Разница рассчитана относительно предыдущего периода такой же длины."
            : "Для этого периода сравнение недоступно."}
        </p>
      </Detail>
    </>
  );
}
function Heat({ data: d }: { data: Dashboard }) {
  const hot = Math.max(1, ...d.heat);
  const index = d.heat.indexOf(hot),
    hour = index % 24,
    day = [
      "Понедельник",
      "Вторник",
      "Среда",
      "Четверг",
      "Пятница",
      "Суббота",
      "Воскресенье",
    ][Math.floor(index / 24)];
  const clock = (h: number) => String(h % 24).padStart(2, "0") + ":00";
  return (
    <>
      {index >= 0 && (
        <Detail>
          <summary>{day + " · " + clock(hour) + "–" + clock(hour + 1)}</summary>
          <p>Пик активности за период · {hot}</p>
          <p>Время указано в часовом поясе отчёта.</p>
        </Detail>
      )}
      <div className="heat13">
        <span />
        {Array.from({ length: 24 }, (_, i) => (
          <small key={i}>{i % 3 ? "" : i}</small>
        ))}
        {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((day, i) => (
          <React.Fragment key={day}>
            <small>{day}</small>
            {d.heat.slice(i * 24, i * 24 + 24).map((v, h) => (
              <i
                key={h}
                style={{ opacity: 0.09 + (0.91 * v) / hot }}
                title={day + " " + h + ":00 · " + v.toFixed(1)}
              />
            ))}
          </React.Fragment>
        ))}
      </div>
      <small>
        Одна единица — сообщение или минута в голосе. Время UTC
        {d.zone >= 0 ? "+" : ""}
        {d.zone}.
      </small>
    </>
  );
}
function Directory({
  moreTitle,
  rows,
  open,
  metric,
  busy,
}: {
  moreTitle?: string;
  rows: StatRow[];
  open: (id: string) => void;
  metric?: Metric;
  busy: boolean;
}) {
  const [search, filter] = useState(""),
    [count, more] = useState(40);
  const filtered = (
    metric ? sorted(rows, metric) : [...rows].sort((a, b) => b.last - a.last)
  )
    .map((r, i) => ({ r, i }))
    .filter(({ r }) =>
      (r.name + " " + r.id).toLowerCase().includes(search.toLowerCase()),
    );
  return (
    <>
      <ValueRow title="Поиск по имени" value={search || "Все"}>
        <input
          placeholder="Поиск по имени"
          value={search}
          onChange={(e) => {
            filter(e.target.value);
            more(40);
          }}
        />
      </ValueRow>
      {moreTitle && filtered.length > 5 && (
        <Detail>
          <summary>{moreTitle}</summary>
          {filtered.slice(5, count).map(({ r }) => (
            <button
              type="button"
              disabled={busy}
              key={r.id}
              onClick={(e) => {
                e.currentTarget.closest("dialog")?.close();
                open(r.id);
              }}
            >
              {r.name} · {r.messages} сообщ. · {display("voice", r.voice)}
            </button>
          ))}
          {filtered.length > count && (
            <button onClick={() => more(count + 40)}>Ещё</button>
          )}
        </Detail>
      )}
      <div className="list13">
        {!filtered.length && <p>За этот период данных нет.</p>}
        {filtered.slice(0, moreTitle ? 5 : count).map(({ r, i }) => (
          <div key={r.id} className="item13">
            {metric && <b>{i + 1}</b>}
            {r.avatar && <img alt="" src={r.avatar} />}
            <span>
              <button
                data-inspect={!metric && i === 0 ? "Карточка" : undefined}
                disabled={busy}
                onClick={() => open(r.id)}
              >
                {r.name}
              </button>
              <br />
            </span>
            <Detail caption={r.name}>
              <summary>
                {metric
                  ? display(metric, r[metric])
                  : r.messages + " сообщ. · " + display("voice", r.voice)}
              </summary>
              <p>За выбранный период</p>
              <p>Сообщения · {r.messages}</p>
              <p>Время в голосе · {display("voice", r.voice)}</p>
              <button
                disabled={busy}
                onClick={(e) => {
                  e.currentTarget.closest("dialog")?.close();
                  open(r.id);
                }}
              >
                Открыть статистику
              </button>
            </Detail>
          </div>
        ))}
        {!moreTitle && filtered.length > count && (
          <button onClick={() => more(count + 40)}>Ещё</button>
        )}
      </div>
    </>
  );
}
function Person({ data: d }: { data: Dashboard }) {
  const r = d.people[0];
  if (!r) return null;
  return (
    <>
      <div className="item13">
        {r.avatar ? (
          <img src={r.avatar} alt="" />
        ) : (
          <b aria-label="Инициалы">{Array.from(r.name).slice(0, 2).join("")}</b>
        )}
        <span>
          <b>{r.name}</b> · уровень {r.level}
          <br />
        </span>
      </div>
      <Tiles
        values={r}
        keys={["messages", "voice", "sessions", "average", "xp", "days"]}
      />
      <p>
        Чаще всего пишет · {sorted(d.channels, "messages")[0]?.name ?? "—"}
        <br />
        Больше всего времени в голосе ·{" "}
        {sorted(d.channels, "voice")[0]?.name ?? "—"}
        <br />
        Последняя активность за период ·{" "}
        {r.last ? new Date(r.last).toLocaleString("ru") : "—"}
        <br />
        На сервере с ·{" "}
        {r.joined ? new Date(r.joined).toLocaleDateString("ru") : "—"}
      </p>
      <Charts data={d} />
    </>
  );
}
export function Statistics({
  g,
  request,
}: {
  g: Guild;
  request: (task: StatsTask) => Promise<Status>;
}) {
  const [confirmation, confirmText] = useState("");
  const [detail, inspect] = useState("");
  const [tab, select] = useModuleTab("statistics", detail),
    [data, set] = useState<Dashboard>(),
    [busy, lock] = useState(false),
    [notice, notify] = useState(""),
    [draft, edit] = useState(g.stats ?? initialStats);
  const today = iso(localDay(Date.now(), g.stats?.zone ?? 0));
  const [days, period] = useState(7),
    [from, start] = useState(today),
    [to, end] = useState(today);
  const [custom, setCustom] = useState({ from: today, to: today });
  const [user, person] = useState(""),
    [channel, room] = useState(""),
    [metric, rank] = useState<Metric>("messages");
  function showPerson(id: string) {
    select(1);
    person(id);
    room("");
    set(undefined);
    void load({ op: "read", user: id, period: query().period });
  }
  function showRoom(id: string) {
    room(id);
    set(undefined);
    void load({ op: "read", channel: id, period: query().period });
  }
  function query() {
    return {
      period: days < 0 ? custom : { days },
      user: tab === 1 ? user : undefined,
      channel: tab === 2 ? channel : undefined,
    };
  }
  async function load(task: StatsTask = { ...query(), op: "read" }) {
    if (busy) return;
    lock(true);
    notify("");
    try {
      const response = await request(task);
      if (response.stats) set(response.stats);
      if (task.op === "save") void inform("statsSaved");
      if (task.op === "export" && response.result === "Статистика сохранена.")
        void inform("exported");
      notify(response.result ?? "");
    } catch (e) {
      if (task.op === "read") void inform("statsFailed");
      notify(
        e instanceof Error ? e.message : "Не удалось загрузить статистику.",
      );
    } finally {
      lock(false);
    }
  }
  React.useEffect(() => {
    void load();
  }, []);
  React.useEffect(() => inspect(""), [tab]);
  function switchTab(i: number) {
    inspect("");
    select(i);
    person("");
    room("");
    set(undefined);
    void load({ op: "read", period: query().period });
  }
  return (
    <section className="mod mod11 stats13 modulePage chapter">
      <nav className="modtabs">
        {tabs.map((name, i) => (
          <button
            key={i}
            disabled={busy}
            aria-pressed={tab === i}
            onClick={() => {
              switchTab(i);
            }}
          >
            {name}
          </button>
        ))}
      </nav>
      <JumpList
        links={[
          ["Участники", () => switchTab(1)],
          ["Каналы", () => switchTab(2)],
          ["Лидеры", () => switchTab(3)],
          ["Сбор и отчёты", () => switchTab(4)],
        ]}
        title="Активность"
        tip="Выберите период для сравнения активности участников и каналов."
      />
      <div className="chapterBody">
        {tab !== 0 && <h2 className="chapterTitle">{tabs[tab]}</h2>}
        {!g.stats?.enabled && tab !== 4 && (
          <SetupHint disabled={busy} open={() => select(4)}>
            Сбор статистики выключен. Сохранённые данные доступны.
            <button onClick={() => inform("statsOff")}>Подробнее</button>
          </SetupHint>
        )}
        {g.stats?.enabled && !g.modules.membersReady && (
          <p>
            Для учёта вступлений и выходов включите Server Members Intent и
            перезапустите бота.
          </p>
        )}
        {tab !== 4 && (
          <div className="bar13 reportActions">
            <Detail>
              <summary>Период</summary>
              <select
                aria-label="Период"
                value={days}
                disabled={busy}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  period(n);
                  if (n >= 0)
                    void load({ ...query(), op: "read", period: { days: n } });
                }}
              >
                {[1, 7, 30, 90, 365, 0, ...(days < 0 ? [-1] : [])].map(
                  (n, i) => (
                    <option value={n} key={n}>
                      {
                        [
                          "Сегодня",
                          "7 дней",
                          "30 дней",
                          "90 дней",
                          "365 дней",
                          "Всё время",
                          "Свои даты",
                        ][i]
                      }
                    </option>
                  ),
                )}
              </select>
              <Detail>
                <summary>Свои даты</summary>
                <input
                  aria-label="С"
                  type="date"
                  max={today}
                  value={from}
                  onChange={(e) => start(e.target.value)}
                />
                <input
                  aria-label="По"
                  type="date"
                  max={today}
                  value={to}
                  onChange={(e) => end(e.target.value)}
                />
                <button
                  disabled={busy || !from || !to || from > to || to > today}
                  onClick={() => {
                    setCustom({ from, to });
                    period(-1);
                    void load({ ...query(), op: "read", period: { from, to } });
                  }}
                >
                  Применить
                </button>
              </Detail>
            </Detail>
            <Detail caption="Обновление данных">
              <summary>Обновить</summary>
              <p>Статистика за выбранные даты.</p>
              <button disabled={busy} onClick={() => load()}>
                {busy ? "Загрузка…" : "Обновить данные"}
              </button>
            </Detail>
            <Detail>
              <summary>Экспорт статистики</summary>
              <p>Выберите формат файла для текущего периода.</p>
              {(["csv", "json"] as const).map((format) => (
                <Detail
                  key={format}
                  className="exportStats24"
                  primaryAction={
                    <button
                      data-save=""
                      className="primary"
                      type="button"
                      disabled={busy}
                      onClick={() => load({ ...query(), op: "export", format })}
                    >
                      <span className="buttonLabel24">Сохранить</span>
                    </button>
                  }
                >
                  <summary>{"Экспорт " + format.toUpperCase()}</summary>
                  <p>
                    {format === "csv"
                      ? "Пример файла для электронных таблиц."
                      : "Структурированные данные для обработки"}
                  </p>
                  <p>{data && iso(data.start) + " — " + iso(data.end)}</p>
                </Detail>
              ))}
            </Detail>
          </div>
        )}
        {data && tab === 0 && !overview.some((k) => data.current[k]) && (
          <button onClick={() => inform("statsEmpty")}>Нет данных</button>
        )}
        {notice && tab !== 4 && <p role="status">{notice}</p>}
        {data && tab === 0 && (
          <>
            {!detail ? (
              <>
                {" "}
                <h3>Активность сервера</h3>
                <p>
                  {data.members.toLocaleString("ru")} участников ·{" "}
                  {iso(data.start)} — {iso(data.end)}
                </p>
                <Tiles
                  values={data.current}
                  keys={overview.slice(0, 3)}
                  previous={data.previous}
                />
                <Charts data={data} overviewOnly />
                {["Все показатели", "Активность по часам"].map((label) => (
                  <button
                    type="button"
                    key={label}
                    className="settingRow drill"
                    data-inspect={label}
                    onClick={() => inspect(label)}
                  >
                    {label}
                  </button>
                ))}
              </>
            ) : (
              <>
                <button
                  className="back24"
                  data-return
                  onClick={() => inspect("")}
                >
                  ← Обзор
                </button>
                <h3>{detail}</h3>
                {detail === "Активность по часам" ? (
                  <Heat data={data} />
                ) : (
                  <>
                    <p>Участников на сервере · {data.members}</p>
                    {data.previous && (
                      <small>Изменения относительно предыдущего периода</small>
                    )}
                    <Tiles
                      values={data.current}
                      keys={overview}
                      previous={data.previous}
                    />
                    <Insights d={data} />
                  </>
                )}
              </>
            )}
          </>
        )}
        {data &&
          tab === 1 &&
          (user ? (
            <>
              <button
                data-return
                disabled={busy}
                onClick={() => showPerson("")}
              >
                ← Все участники
              </button>
              <Person data={data} />
            </>
          ) : (
            <Directory
              moreTitle="Другие участники"
              rows={data.people}
              open={showPerson}
              busy={busy}
            />
          ))}
        {data &&
          tab === 2 &&
          (channel ? (
            <>
              <button data-return disabled={busy} onClick={() => showRoom("")}>
                ← Все каналы
              </button>
              <h3>{data.channels[0]?.name}</h3>
              <Tiles
                values={data.current}
                keys={[
                  "messages",
                  "authors",
                  "voice",
                  "sessions",
                  "average",
                  "peak",
                ]}
              />
              <Charts data={data} />
              <h4>Активные участники канала</h4>
              <Directory
                rows={data.people}
                open={showPerson}
                busy={busy}
                metric={data.current.voice ? "voice" : "messages"}
              />
            </>
          ) : (
            <Directory
              moreTitle="Другие каналы"
              rows={data.channels}
              open={showRoom}
              busy={busy}
            />
          ))}
        {data && tab === 3 && (
          <>
            <ValueRow title="Сортировка лидеров" value={metrics[metric]}>
              <nav className="modtabs">
                {leaders.map((k) => (
                  <button
                    key={k}
                    aria-pressed={metric === k}
                    onClick={() => rank(k)}
                  >
                    {metrics[k]}
                  </button>
                ))}
              </nav>
            </ValueRow>
            <Directory
              rows={data.people}
              open={showPerson}
              busy={busy}
              metric={metric}
            />
          </>
        )}
        {tab === 4 && (
          <>
            {!detail ? (
              <>
                <div className="modbox">
                  <h3>Сбор активности</h3>
                  <p>
                    Время идёт, пока в канале хотя бы два участника с включённым
                    микрофоном и звуком. Учитываются только эти участники.
                  </p>
                  {(
                    [
                      ["enabled", "Включить статистику и /stats"],

                      ["afk", "Учитывать AFK-канал"],
                    ] as const
                  ).map(([k, label]) => (
                    <label key={k} className="check">
                      <input
                        type="checkbox"
                        checked={draft[k]}
                        onChange={(e) =>
                          edit({ ...draft, [k]: e.target.checked })
                        }
                      />
                      {label}
                    </label>
                  ))}
                  <p>
                    Боты не учитываются. Текст сообщений и звук не сохраняются.
                    Настройки действуют на новые события.
                  </p>
                  <ValueRow
                    title="Часовой пояс"
                    value={"UTC" + (draft.zone >= 0 ? "+" : "") + draft.zone}
                  >
                    <label>
                      Часовой пояс
                      <select
                        value={draft.zone}
                        onChange={(e) =>
                          edit({ ...draft, zone: Number(e.target.value) })
                        }
                      >
                        {Array.from({ length: 27 }, (_, i) => i - 12).map(
                          (z) => (
                            <option key={z} value={z}>
                              UTC{z >= 0 ? "+" : ""}
                              {z}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                  </ValueRow>
                  <Subpage title="Исключения">
                    <h4>Исключения</h4>
                    {(["users", "roles", "channels"] as const).map((key, i) => (
                      <ValueRow
                        key={key}
                        title={
                          [
                            "Исключить участников",
                            "Исключить роли",
                            "Исключить каналы",
                          ][i]
                        }
                        value={String(draft[key].length)}
                      >
                        <Picker
                          key={key}
                          kind={
                            key === "roles"
                              ? "Роли"
                              : key === "users"
                                ? "Участники"
                                : "Каналы"
                          }
                          label={["Участники", "Роли", "Каналы"][i]}
                          values={draft[key]}
                          change={(ids) => edit({ ...draft, [key]: ids })}
                        />
                      </ValueRow>
                    ))}
                  </Subpage>
                </div>
                <button
                  data-inspect="Автоматические отчёты"
                  className="settingRow drill"
                  onClick={() => inspect("Автоматические отчёты")}
                >
                  Автоматические отчёты
                </button>
              </>
            ) : (
              <>
                <button
                  className="back24"
                  data-return
                  onClick={() => inspect("")}
                >
                  ← Настройки
                </button>
                <div className="modbox">
                  <h3>Автоматические отчёты</h3>
                  <p>
                    За предыдущие сутки, неделю или месяц. Бот должен быть в
                    сети в день публикации.
                  </p>
                  <Detail>
                    <summary>Расписание публикаций</summary>
                    <nav className="modtabs">
                      {(
                        Object.keys(frequencies) as (keyof typeof frequencies)[]
                      ).map((k) => (
                        <button
                          key={k}
                          aria-pressed={draft.reports.includes(k)}
                          onClick={() =>
                            edit({
                              ...draft,
                              reports: toggle(draft.reports, k),
                            })
                          }
                        >
                          {frequencies[k]}
                        </button>
                      ))}
                    </nav>
                  </Detail>
                  <div className="modgrid">
                    <ValueRow title="Канал отчётов" value={"Выбрать"}>
                      <label>
                        Канал
                        <select
                          value={draft.channel}
                          onChange={(e) =>
                            edit({ ...draft, channel: e.target.value })
                          }
                        >
                          <option value="">Выберите канал</option>
                          {g.modules.channels.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </ValueRow>
                    <label>
                      Время
                      <input
                        type="time"
                        value={draft.time}
                        onChange={(e) =>
                          edit({ ...draft, time: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  <Detail>
                    <summary>Состав отчёта</summary>
                    {[
                      "Основные показатели",
                      "Каналы и голос",
                      "Другие показатели",
                    ].map((label, i) => (
                      <Detail key={label}>
                        <summary>{label}</summary>
                        <nav className="modtabs">
                          {(Object.keys(metrics) as Metric[])
                            .filter(
                              (k) =>
                                ([
                                  "voice",
                                  "sessions",
                                  "average",
                                  "peak",
                                ].includes(k)
                                  ? 1
                                  : ["active", "messages", "authors"].includes(
                                        k,
                                      )
                                    ? 0
                                    : 2) === i,
                            )
                            .map((k) => (
                              <button
                                key={k}
                                aria-pressed={draft.fields.includes(k)}
                                onClick={() =>
                                  edit({
                                    ...draft,
                                    fields: toggle(draft.fields, k),
                                  })
                                }
                              >
                                {metrics[k]}
                              </button>
                            ))}
                        </nav>
                      </Detail>
                    ))}
                    {data && (
                      <Detail>
                        <summary>Пример отчёта</summary>
                        <p>
                          {iso(data.start)} — {iso(data.end)}
                        </p>
                        <Tiles values={data.current} keys={draft.fields} />
                      </Detail>
                    )}
                  </Detail>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={draft.top}
                      onChange={(e) =>
                        edit({ ...draft, top: e.target.checked })
                      }
                    />
                    Топ-5 по сообщениям и голосу
                  </label>
                </div>
              </>
            )}
            <button
              data-save=""
              disabled={busy}
              className="primary"
              onClick={() =>
                load({
                  op: "save",
                  period: { days: 7 },
                  config: {
                    ...draft,
                    roles: draft.roles.filter(Boolean),
                    users: draft.users.filter(Boolean),
                    channels: draft.channels.filter(Boolean),
                  },
                })
              }
            >
              Сохранить настройки
            </button>
            {notice && <p role="status">{notice}</p>}
            <Detail className="modbox">
              <summary>Сбросить статистику?</summary>
              <p>
                Все показатели этого сервера будут удалены безвозвратно. Рейтинг
                и аудит сохранятся. Введите СБРОСИТЬ для подтверждения.
              </p>
              <Detail>
                <summary>Подтверждение сброса</summary>
                <input
                  placeholder="Введите СБРОСИТЬ"
                  value={confirmation}
                  onChange={(e) => confirmText(e.target.value)}
                />
                <button
                  disabled={busy || confirmation !== "СБРОСИТЬ"}
                  onClick={() => {
                    void load({
                      op: "reset",
                      confirm: confirmation,
                      period: { days: 7 },
                    });
                    confirmText("");
                  }}
                >
                  Удалить статистику
                </button>
              </Detail>
            </Detail>
          </>
        )}
      </div>
    </section>
  );
}
