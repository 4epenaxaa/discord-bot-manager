import { Home } from "./next/Home";
import { useEffect, useState } from "react";
import { Clock, Server, Signal, Monitor } from "lucide-react";
import type { BotAPI, Status } from "../shared/bot";
import type { Dashboard } from "../shared/stats";
type Guild = Status["guilds"][number];
import { jump } from "./navigation";
export { shortcuts, jump } from "./navigation";
export function Connection({ state, label }: { state: Status; label: string }) {
  const m = Math.floor((state.uptimeMs ?? 0) / 60000);
  return (
    <div className="connection">
      <b className={state.phase === "online" ? "online" : ""}>
        ● {state.reserved ? "Закреплён за VPS" : label}
      </b>
      {state.reserved ? (
        <button onClick={() => jump("vps")}>
          <Server size={17} />
          Управление службой
        </button>
      ) : (
        <>
          <span>
            <Monitor />
            Этот ПК
          </span>
          {state.uptimeMs != null && (
            <span>
              <Clock />
              Время работы{" "}
              <b>
                {m < 1
                  ? "< 1 мин"
                  : m >= 1440
                    ? Math.floor(m / 1440) +
                      " д " +
                      (Math.floor(m / 60) % 24) +
                      " ч"
                    : Math.floor(m / 60) + " ч " + (m % 60) + " мин"}
              </b>
            </span>
          )}
          {state.ping != null && (
            <span>
              <Signal />
              Пинг <b className="online">{state.ping} мс</b>
            </span>
          )}
        </>
      )}
    </div>
  );
}
export function Overview({
  api,
  project,
  guild,
}: {
  api: BotAPI;
  project: number;
  guild?: Guild;
}) {
  const [days, range] = useState(7),
    [data, set] = useState<Dashboard>(),
    [error, fail] = useState(false);
  const id = guild?.id,
    enabled = guild?.stats?.enabled;
  useEffect(() => {
    let live = true;
    set(undefined);
    fail(false);
    if (!id || !enabled) return;
    async function refresh() {
      try {
        const result = await api.command({
          type: "stats",
          project,
          guild: id!,
          task: { op: "read", period: { days } },
        });
        if (live) {
          set(result.stats);
          fail(!result.stats);
        }
      } catch {
        if (live) fail(true);
      }
    }
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id, enabled, days, project, api]);
  return <Home {...{ api, project, guild, days, range, data, error }} />;
}
