import { inform, confirmAction } from "./ask";
import { Detail, Subpage } from "./next/Detail";
import { GripVertical, X } from "lucide-react";

import React, { useState } from "react";
import {
  clock,
  cover,
  defaultMusic,
  queueTime,
  type MusicAction,
  type MusicStatus,
  type Song,
} from "../shared/music";
import type { Choice } from "../shared/modules";
import "./player.css";
type Props = {
  s: MusicStatus;
  send: (action: MusicAction) => Promise<void>;
  channel: string;
};
function Art({ song }: { song?: Song }) {
  const url = cover(song?.id);
  return url ? (
    <img className="art14" alt="" referrerPolicy="no-referrer" src={url} />
  ) : (
    <span className="art14">♫</span>
  );
}
export function Playing({ s, send }: Pick<Props, "s" | "send">) {
  const length = s.song?.duration;
  const [pos, drag] = useState<number>();
  return (
    <section className="now14">
      <Art song={s.song} />
      <div
        className="trackName"
        title={"Добавил · " + (s.song?.by || "Приложение")}
      >
        <strong>
          {s.loading ? "Загрузка · " : s.paused ? "Пауза · " : ""}
          {s.current}
        </strong>
        <span>{s.song?.author || s.song?.by}</span>
      </div>
      <div className="timeline">
        <span>{clock(pos ?? s.seconds)}</span>
        {length ? (
          <input
            aria-label="Перемотка"
            type="range"
            min={0}
            max={Math.max(0, Math.floor(length) - 1)}
            disabled={s.loading}
            value={pos ?? s.seconds}
            onChange={(e) => drag(Number(e.target.value))}
            onPointerCancel={() => drag(undefined)}
            onBlur={() => drag(undefined)}
            onPointerUp={(e) => {
              drag(undefined);
              void send({
                action: "seek",
                value: Number(e.currentTarget.value),
              });
            }}
            onKeyUp={() => {
              if (pos !== undefined) {
                void send({ action: "seek", value: pos });
                drag(undefined);
              }
            }}
          />
        ) : (
          <span>Длительность неизвестна</span>
        )}
        {length && <span>{clock(length)}</span>}
      </div>
    </section>
  );
}
export function Matches({ s, send, channel }: Props) {
  if (!s.results?.length) return null;
  return (
    <section className="rows14">
      {s.results.map((r) => (
        <div key={r.id} className="song14">
          <Art song={r} />
          <div>
            <b>{r.title}</b>
            <br />
            <small>
              {r.author} · {r.duration ? clock(r.duration) : "—"}
            </small>
          </div>
          <Detail>
            <summary>Добавить трек</summary>
            <p>
              {r.title} · {r.author}
            </p>
            <button
              disabled={!channel}
              onClick={() =>
                send({
                  action: "play",
                  url: "https://youtu.be/" + r.id,
                  channel,
                })
              }
            >
              В очередь
            </button>
            <button
              disabled={!channel}
              onClick={() =>
                send({
                  action: "play",
                  next: true,
                  channel,
                  url: "https://youtu.be/" + r.id,
                })
              }
            >
              Играть следующим
            </button>
          </Detail>
        </div>
      ))}
    </section>
  );
}
export function Queue({ s, send }: Pick<Props, "s" | "send">) {
  const tracks = s.entries ?? [];
  const [page, go] = useState(0);
  const dragging = React.useRef<{
    index: number;
    revision: MusicStatus["revision"];
  } | null>(null);
  if (!tracks.length)
    return <button onClick={() => inform("noQueue")}>Очередь пуста</button>;
  const last = Math.ceil(tracks.length / 6) - 1,
    p = Math.min(page, last),
    start = p * 6;
  function edit(op: "move" | "delete" | "clear", index?: number, to?: number) {
    void send({ action: "edit", op, index, to, revision: s.revision });
  }
  return (
    <section className="rows14 upNext">
      <div className="song14">
        <div>
          <h3 title={queueTime(tracks)}>Очередь</h3>
        </div>
        <button
          onClick={async () => (await confirmAction("clear")) && edit("clear")}
        >
          Очистить
        </button>
      </div>
      {tracks.slice(start, start + 6).map((t, k) => {
        const i = start + k;
        return (
          <div
            className="song14 queueTrack"
            key={i}
            onDragOver={(e) => {
              if (dragging.current) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const from = dragging.current;
              dragging.current = null;
              if (from && from.index !== i && from.revision === s.revision)
                edit("move", from.index, i);
            }}
          >
            <span
              className="grab"
              draggable
              title="Перетащите для изменения порядка"
              onDragStart={(e) => {
                dragging.current = { index: i, revision: s.revision };
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(i + 1));
              }}
              onDragEnd={() => {
                dragging.current = null;
              }}
            >
              <GripVertical size={18} />
            </span>
            <span>{i + 1}</span>
            <div title={"Добавил · " + (t.by || "Приложение")}>
              <Detail caption="Управление очередью">
                <summary>{t.title}</summary>
                <p>
                  {t.title} · {t.author}
                </p>
                <button disabled={!i} onClick={() => edit("move", i, 0)}>
                  Играть следующим
                </button>
                <button disabled={!i} onClick={() => edit("move", i, i - 1)}>
                  Поднять выше
                </button>
                <button
                  disabled={i === tracks.length - 1}
                  onClick={() => edit("move", i, i + 1)}
                >
                  Опустить ниже
                </button>
                <button onClick={() => edit("delete", i)}>
                  Удалить из очереди
                </button>
              </Detail>
              {t.author && <span> — {t.author}</span>}
            </div>
            <span>{t.duration ? clock(t.duration) : "—"}</span>
            <button
              title="Играть следующим"
              disabled={!i}
              onClick={() => edit("move", i, 0)}
            >
              ⇈
            </button>
            <button
              title="Выше"
              disabled={!i}
              onClick={() => edit("move", i, i - 1)}
            >
              ↑
            </button>
            <button
              title="Ниже"
              disabled={i === tracks.length - 1}
              onClick={() => edit("move", i, i + 1)}
            >
              ↓
            </button>
            <button
              title="Удалить из очереди"
              onClick={() => edit("delete", i)}
            >
              <X size={17} />
            </button>
          </div>
        );
      })}
      {last > 0 && (
        <div className="providers">
          <button disabled={!p} onClick={() => go(p - 1)}>
            Назад
          </button>
          {p + 1} / {last + 1}
          <button disabled={p === last} onClick={() => go(p + 1)}>
            Далее
          </button>
        </div>
      )}
    </section>
  );
}
export function Listening({ s, channel, send }: Props) {
  const [top, change] = useState(false);
  const h = s.history;
  if (!h) return null;
  return (
    <section className="rows14 history14">
      <h3>История · {clock(h.total / 1000)} мин и сек</h3>
      <div className="providers">
        <button aria-pressed={!top} onClick={() => change(false)}>
          Последние
        </button>
        <button aria-pressed={top} onClick={() => change(true)}>
          Популярные
        </button>
      </div>
      {!h.recent.length && <p>Здесь появятся завершённые треки.</p>}
      {(top ? h.best : h.recent).map((r) => (
        <div className="song14" key={r.event}>
          <div>
            {r.title}
            <br />
            <small>
              {new Date(r.played).toLocaleString("ru")} · {r.count} раз ·{" "}
              {clock(r.ms / 1000)}
            </small>
          </div>
          {!!r.replay && (
            <button
              disabled={!channel}
              onClick={() =>
                send({ action: "replay", event: r.event, channel })
              }
            >
              Снова
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
export function Options({
  s,
  send,
  voice,
  text,
}: { voice: Choice[]; text: Choice[] } & Pick<Props, "s" | "send">) {
  const [rules, set] = useState(s.rules ?? defaultMusic);
  return (
    <section className="rows14 options14">
      <h3>Ограничения и звук</h3>
      {(["votes", "normalize"] as const).map((k, i) => (
        <label key={k}>
          <input
            type="checkbox"
            checked={rules[k]}
            onChange={(e) => set({ ...rules, [k]: e.target.checked })}
          />
          {
            [
              "Пропуск по большинству голосов, кроме DJ и управляющих",
              "Выравнивать громкость со следующего трека",
            ][i]
          }
        </label>
      ))}
      <Subpage title="Ограничения">
        {(["idle", "limit", "minutes"] as const).map((k, i) => (
          <label key={k}>
            {
              [
                "Выход при простое, секунд (10–3600)",
                "Треков от участника (1–50)",
                "Лимит трека, минут (1–60)",
              ][i]
            }
            <input
              type="number"
              value={rules[k]}
              onChange={(e) => set({ ...rules, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
      </Subpage>
      <Subpage title="Доступные каналы">
        <small>Без отметок разрешены все каналы соответствующего типа.</small>
        {(["voice", "text"] as const).map((k) => (
          <div key={k}>
            <h4>{k === "voice" ? "Голосовые каналы" : "Текстовые каналы"}</h4>
            {(k === "voice" ? voice : text).map((c) => (
              <label key={c.id}>
                <input
                  type="checkbox"
                  checked={rules[k].includes(c.id)}
                  onChange={(e) =>
                    set({
                      ...rules,
                      [k]: e.target.checked
                        ? [...rules[k], c.id]
                        : rules[k].filter((id) => id !== c.id),
                    })
                  }
                />
                {c.name}
              </label>
            ))}
            <button onClick={() => set({ ...rules, [k]: [] })}>
              Разрешить все
            </button>
          </div>
        ))}
      </Subpage>
      <button data-save="" onClick={() => send({ action: "rules", rules })}>
        Сохранить настройки музыки
      </button>
    </section>
  );
}
