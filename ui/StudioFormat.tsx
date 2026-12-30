import { Detail } from "./next/Detail";
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  EyeOff,
  Heading1,
  Heading2,
  Quote,
  List,
  ListOrdered,
  Code,
  CodeXml,
  Link2,
} from "lucide-react";
import React from "react";
type Input = HTMLInputElement | HTMLTextAreaElement;
export function insert(el: Input | null, before: string, after = "") {
  if (!el || !el.isConnected) return;
  const start = el.selectionStart ?? el.value.length,
    end = el.selectionEnd ?? start;
  const middle = el.value.slice(start, end);
  const next =
    el.value.slice(0, start) + before + middle + after + el.value.slice(end);
  if (el.maxLength > 0 && next.length > el.maxLength) return;
  Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(el),
    "value",
  )!.set!.call(el, next);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.focus();
  el.setSelectionRange(start + before.length, end + before.length);
}
const symbols = [
  Bold,
  Italic,
  Underline,
  Strikethrough,
  EyeOff,
  Heading1,
  Heading2,
  Quote,
  List,
  ListOrdered,
  Code,
  CodeXml,
  Link2,
];
const marks = [
  ["Жирный", "**", "**"],
  ["Курсив", "*", "*"],
  ["Подчёркнутый", "__", "__"],
  ["Зачеркнуть", "~~", "~~"],
  ["Спойлер", "||", "||"],
  ["H1", "# "],
  ["H2", "## "],
  ["Цитата", "> "],
  ["Список", "- "],
  ["Нумерованный список", "1. "],
  ["Код", "\x60", "\x60"],
  ["Блок", "\x60\x60\x60\n", "\n\x60\x60\x60"],
  ["Ссылка", "[", "](https://)"],
];
export function Toolbar({
  write,
  emojis,
  vars,
}: {
  write: (a: string, b?: string) => void;
  emojis: string[];
  vars: string[];
}) {
  const [url, link] = React.useState("");
  const pick = (e: React.MouseEvent, a: string, b?: string) => {
    e.currentTarget.closest("dialog")?.close();
    write(a, b);
  };
  return (
    <>
      <div className="tools15 format15">
        {marks.map(([name, a, b], i) => (
          <button
            key={name}
            title={name}
            aria-label={name}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => write(a, b)}
          >
            {React.createElement(symbols[i], { size: 16 })}
          </button>
        ))}
      </div>
      <div className="formatPick24">
        <Detail>
          <summary>Оформление текста</summary>
          <p>Выберите формат выделенного фрагмента.</p>
          {marks.map(([name, a, b], i) => (
            <button type="button" key={name} onClick={(e) => pick(e, a, b)}>
              {React.createElement(symbols[i], { size: 16 })} {name}
            </button>
          ))}
        </Detail>
        <Detail>
          <summary>Вставить ссылку</summary>
          <label>
            Адрес HTTPS
            <input
              type="url"
              value={url}
              placeholder="https://"
              onChange={(e) => link(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={!/^https:\/\/[^\s()]+$/i.test(url) || !URL.canParse(url)}
            onClick={(e) => {
              pick(e, "[", "](" + url + ")");
              link("");
            }}
          >
            Добавить ссылку к выделенному тексту
          </button>
        </Detail>
        {[
          ["Эмодзи", "😀", "🔥", "✅", "🎉", "❤️", "🚀", "🎮", "⭐", ...emojis],
          ["Переменные", ...vars],
        ].map(([label, ...items]) => (
          <Detail key={label}>
            <summary>{label}</summary>
            {items.map((x, i) => (
              <button key={i} type="button" onClick={(e) => pick(e, x)}>
                {x}
              </button>
            ))}
          </Detail>
        ))}
      </div>
    </>
  );
}
function inline(s: string) {
  return s
    .split(
      /(\*\*[^*]+\*\*|\*[^*]+\*|__[^_]+__|~~[^~]+~~|\|\|[^|]+\|\||\x60[^\x60]+\x60|\[[^\]]+\]\(https:\/\/[^)]+\)|<a?:\w+:\d+>)/g,
    )
    .map((part, i) => {
      if (i % 2 === 0) return part;
      const inner = part.slice(2, -2);
      if (part.startsWith("**")) return <strong key={i}>{inner}</strong>;
      if (part.startsWith("*")) return <em key={i}>{part.slice(1, -1)}</em>;
      if (part.startsWith("__")) return <u key={i}>{inner}</u>;
      if (part.startsWith("~~")) return <s key={i}>{inner}</s>;
      if (part.startsWith("||"))
        return (
          <span tabIndex={0} key={i} className="spoiler15">
            {inner}
          </span>
        );
      if (part.startsWith("["))
        return (
          <span
            key={i}
            style={{ color: "#408aff" }}
            title={part.slice(part.indexOf("](") + 2, -1)}
          >
            {part.slice(1, part.indexOf("]("))}
          </span>
        );
      if (part.startsWith("<"))
        return (
          <img
            className="icon15"
            key={i}
            alt={part}
            src={
              "https://cdn.discordapp.com/emojis/" +
              part.split(":").at(-1)!.slice(0, -1) +
              ".png"
            }
          />
        );
      return <code key={i}>{part.slice(1, -1)}</code>;
    });
}
export function Markdown({ s }: { s: string }) {
  return (
    <>
      {s.split(/\x60\x60\x60/).map((block, i) =>
        i % 2 ? (
          <pre key={i}>{block}</pre>
        ) : (
          <React.Fragment key={i}>
            {block.split("\n").map((line, j) => {
              const mark = line.match(/^(#{1,3}|>|-) /)?.[1];
              const text = inline(mark ? line.slice(mark.length + 1) : line);
              return (
                <div key={j} style={{ minHeight: line ? "" : "1em" }}>
                  {mark?.startsWith("#") ? (
                    <b style={{ fontSize: 26 - mark.length * 3 }}>{text}</b>
                  ) : mark === ">" ? (
                    <blockquote>{text}</blockquote>
                  ) : (
                    <>
                      {mark === "-" ? "• " : ""}
                      {text}
                    </>
                  )}
                </div>
              );
            })}
          </React.Fragment>
        ),
      )}
    </>
  );
}
