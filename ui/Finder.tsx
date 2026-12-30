import { useEffect, useRef, useState } from "react";
import { Search, ChevronRight, X } from "lucide-react";
import {
  destinations,
  tabs,
  pages,
  ratingTabs,
  type TabKey,
} from "./navigation";
import { aliases } from "./navigation";
type Entry = { name: string; group: string; key: string };
export function Finder({
  go,
  project,
  online,
  music,
}: {
  go: (key: string) => void;
  project: boolean;
  online: boolean;
  music: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, list] = useState<Entry[]>([]),
    [query, type] = useState(""),
    [index, select] = useState(0);
  function open() {
    const rows: Entry[] = pages.map(([name], i) => ({
      name,
      key: "app" + i,
      group: "Приложение",
    }));
    for (const [key, name, , description] of destinations) {
      if (
        !project ||
        (key === "music" && !music) ||
        (!online && !["vps", "health", "settings"].includes(key))
      )
        continue;
      rows.push({ key, name, group: description });
      (key === "ranking" ? ratingTabs : tabs[key as TabKey])?.forEach(
        (label, i) =>
          rows.push({ name: label, group: name, key: key + "/" + i }),
      );
    }
    list(rows);
    type("");
    select(0);
    ref.current?.showModal();
    ref.current?.querySelector("input")?.focus();
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (
        e.ctrlKey &&
        e.code === "KeyK" &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [project, online, music]);
  const q = query.trim().toLowerCase();
  const score = (x: Entry) =>
    x.name.toLowerCase().startsWith(q)
      ? 0
      : x.name.toLowerCase().includes(q)
        ? 1
        : 2;
  const results = items
    .filter((x) =>
      (x.name + " " + x.group + " " + (aliases[x.key] ?? ""))
        .toLowerCase()
        .includes(q),
    )
    .sort((a, b) => score(a) - score(b));
  function choose(x?: Entry) {
    if (x) {
      ref.current?.close();
      go(x.key);
    }
  }
  return (
    <>
      <button
        className="findButton"
        title="Поиск разделов · Ctrl+K"
        onClick={open}
      >
        <Search size={17} />
        <span>Поиск</span>
        <kbd>Ctrl K</kbd>
      </button>
      <dialog className="finder20" ref={ref} aria-label="Поиск настроек">
        <h2>Поиск настроек</h2>
        <div className="searchRow">
          <Search size={20} />
          <input
            autoFocus
            placeholder="Например, автороли или награды"
            value={query}
            onChange={(e) => {
              type(e.target.value);
              select(0);
              ref.current!.scrollTop = 0;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") choose(results[index]);
              if (["ArrowUp", "ArrowDown"].includes(e.key) && results.length) {
                e.preventDefault();
                const n =
                  (index + (e.key === "ArrowUp" ? -1 : 1) + results.length) %
                  results.length;
                select(n);
                ref.current
                  ?.querySelectorAll(".result")
                  [n]?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <button aria-label="Закрыть" onClick={() => ref.current?.close()}>
            <X size={18} />
          </button>
        </div>
        {results.map((x, i) => (
          <button
            className="result"
            key={x.key}
            aria-pressed={index === i}
            onClick={() => choose(x)}
          >
            <span>
              {x.name}
              <small>{x.group}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
        {!results.length && (
          <p>
            Ничего не найдено. Для настроек сервера запустите бота и выберите
            сервер.
          </p>
        )}
      </dialog>
    </>
  );
}
