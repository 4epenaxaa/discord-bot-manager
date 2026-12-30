import { useEffect, useState } from "react";
import {
  Headphones,
  Users,
  Radio,
  ChevronRight,
  ShieldCheck,
  UserPlus,
  MessageCircle,
  Activity,
} from "lucide-react";
import { Metric, Panel, Tile } from "./Kit";
import type { BotAPI, Status } from "../../shared/bot";
import type { Dashboard } from "../../shared/stats";
import { categories, type RecentEvent } from "../../shared/journal";
import { jump } from "../navigation";

type Source = {
  guild?: Status["guilds"][number];
  project: number;
  api: BotAPI;
};
function Events({ guild, project, api }: Source) {
  const id = guild?.id,
    enabled = guild?.journal?.enabled;
  const [rows, set] = useState<RecentEvent[]>(),
    [failed, fail] = useState(false);
  useEffect(() => {
    set(undefined);
    fail(false);
    if (!enabled || !id) return;
    let live = true,
      pending = false;
    async function load() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const result = await api.command({
          type: "journal",
          guild: id!,
          project,
          task: { op: "recent" },
        });
        if (live) {
          const events = result.recentEvents ?? result.page?.rows.slice(0, 4);
          set(events);
          fail(!events);
        }
      } catch {
        if (live) fail(true);
      } finally {
        pending = false;
      }
    }
    void load();
    const timer = setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [id, enabled, project, api]);
  return (
    <Panel title="Последние события">
      <div className="events24">
        {!id
          ? "Выберите сервер"
          : !enabled
            ? "Аудит отключён"
            : failed
              ? "Не удалось обновить журнал"
              : !rows
                ? "Загрузка…"
                : !rows.length
                  ? "Событий пока нет"
                  : rows.map((r) => (
                      <div key={r.seq}>
                        {r.category === "members" ? (
                          <Tile icon={UserPlus} tone="green" />
                        ) : r.category === "messages" ? (
                          <Tile icon={MessageCircle} tone="orange" />
                        ) : r.category === "moderation" ? (
                          <Tile icon={ShieldCheck} tone="pink" />
                        ) : (
                          <Tile icon={Activity} tone="purple" />
                        )}
                        <div>
                          <b title={r.kind}>{r.kind}</b>
                          {r.authorName || categories[r.category]}
                        </div>
                        <time title={new Date(r.created).toLocaleString("ru")}>
                          {new Date(r.created).toLocaleTimeString("ru", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </time>
                      </div>
                    ))}
      </div>
      {id && (
        <button className="link24" onClick={() => jump("journal12")}>
          Открыть журнал <ChevronRight size={17} />
        </button>
      )}
    </Panel>
  );
}
function Curve({ series }: Pick<Dashboard, "series">) {
  if (!series.length) return <p>Пока нет данных</p>;
  const peak = Math.max(4, ...series.map((s) => s.values.messages)),
    step = 10 ** Math.floor(Math.log10(peak / 4)),
    max = 4 * step * Math.ceil(peak / (step * 4));
  const points = series.map(({ values, label }, i) => ({
    label,
    n: values.messages,
    x: 52 + (524 * i) / Math.max(1, series.length - 1),
    y: 204 - (186 * values.messages) / max,
  }));
  const path = points
    .map(({ x, y }, i) => {
      if (!i) return "M" + x + " " + y;
      const last = points[i - 1],
        mid = (x + last.x) / 2;
      return ["C", mid, last.y, mid, y, x, y].join(" ");
    })
    .join(" ");
  return (
    <svg
      className="curve24"
      viewBox="0 0 596 246"
      role="img"
      aria-label="Динамика числа сообщений"
    >
      <defs>
        <linearGradient id="activity24" x2="0" y2="1">
          <stop stopColor="#9686ff" stopOpacity=".4" />
          <stop offset="1" stopColor="#9686ff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i} transform={"translate(0 " + (204 - i * 46.5) + ")"}>
          <path d="M52 0 H576" stroke="#373843" />
          <text x="40" y="5" textAnchor="end">
            {Intl.NumberFormat("ru", { notation: "compact" }).format(
              (i * max) / 4,
            )}
          </text>
        </g>
      ))}
      <path
        d={path + " L" + points.at(-1)!.x + " 204 H52Z"}
        fill="url(#activity24)"
      />
      <path d={path} fill="none" stroke="#ab9dff" strokeWidth="3" />
      {points.map(({ x, y, label, n }, i) => (
        <g key={i}>
          <circle
            cx={x}
            cy={y}
            r={points.length > 14 ? 2 : 5}
            fill="#b9afff"
            stroke="#202129"
          >
            <title>
              {label} · {n}
            </title>
          </circle>
          {i % Math.ceil(points.length / 7) === 0 && (
            <text x={x} y="236" textAnchor="middle">
              {label.slice(0, 5)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
export function Home({
  days,
  range,
  data,
  error,
  ...source
}: Source & {
  days: number;
  range: (n: number) => void;
  data?: Dashboard;
  error: boolean;
}) {
  const { guild } = source;
  return (
    <div className="home24">
      <div className="metrics24">
        <Metric
          icon={Users}
          tone="purple"
          label="Всего участников"
          value={guild?.members}
        />
        <Metric
          icon={Radio}
          tone="green"
          label={"Активны за " + days + " дней"}
          value={data?.current.active}
        />
        <Metric
          icon={Headphones}
          tone="orange"
          label="В голосовых каналах"
          value={guild?.connectedVoice}
        />
      </div>
      <div className="panels24">
        <Panel
          title="Активность"
          action={
            <select
              aria-label="Период активности"
              disabled={!guild?.stats?.enabled}
              value={days}
              onChange={(e) => range(+e.target.value)}
            >
              {[7, 30, 90].map((n) => (
                <option key={n} value={n}>
                  {n} дней
                </option>
              ))}
            </select>
          }
        >
          {!guild ? (
            <p>Для просмотра активности подключите бота к серверу Discord.</p>
          ) : !guild.stats?.enabled ? (
            <button className="link24" onClick={() => jump("statistics/4")}>
              Настроить сбор статистики →
            </button>
          ) : error ? (
            <p>Не удалось обновить статистику</p>
          ) : !data ? (
            <p>Загрузка…</p>
          ) : (
            <>
              <div className="total24">
                <strong>{data.current.messages.toLocaleString("ru")}</strong>{" "}
                сообщений
              </div>
              <Curve series={data.series} />
            </>
          )}
        </Panel>
        <Events {...source} />
      </div>
    </div>
  );
}
