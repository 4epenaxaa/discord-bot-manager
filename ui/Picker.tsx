import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useMemo,
} from "react";
import type { BotAPI, Status } from "../shared/bot";
import { ChevronDown, Check, X } from "lucide-react";
import "./picker.css";
type Item = NonNullable<Status["directory"]>[number];
export type Kind =
  | "Участники"
  | "Роли"
  | "Каналы"
  | "Голосовые"
  | "Серверы"
  | "Группы"
  | "Заблокированные"
  | "Права";
type Lookup = (kind: string, query: string) => Promise<Item[]>;
const Directory = createContext<{
  lookup: Lookup;
  names: Map<string, Item>;
  resolve: (id: string) => void;
}>({ lookup: async () => [], names: new Map(), resolve: () => {} });
export function PickerScope({
  api,
  project,
  guild,
  children,
}: {
  api: BotAPI;
  project: number;
  guild: string;
  children: React.ReactNode;
}) {
  const [names, set] = useState(new Map<string, Item>());
  const service = useMemo(() => {
    const pending = new Set<string>();
    let scheduled = false;
    const lookup: Lookup = async (kind, query) => {
      const result = await api.command({
        type: "directory",
        project,
        guild,
        kind,
        query,
      });
      const items = result.directory ?? [];
      if (items.length && kind !== "Предупреждения")
        set((old) => {
          const next = new Map(old);
          for (const x of items) next.set(x.id, x);
          return next;
        });
      return items;
    };
    function resolve(id: string) {
      pending.add(id);
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        const ids = [...pending];
        pending.clear();
        for (let i = 0; i < ids.length; i += 100)
          void lookup("Имена", ids.slice(i, i + 100).join(",")).catch(() => {});
      });
    }
    return { lookup, resolve };
  }, [api, project, guild]);
  return (
    <Directory.Provider value={{ ...service, names }}>
      {children}
    </Directory.Provider>
  );
}
export function useName(id: string) {
  const { names, resolve } = useContext(Directory);
  const item = names.get(id);
  useEffect(() => {
    if (!item && /^\d+$/.test(id)) resolve(id);
  }, [id, item, resolve]);
  return item?.name ?? (/^\d+$/.test(id) ? "Недоступно" : id);
}
export function WarningSelect({
  user,
  value,
  change,
}: {
  user: string;
  value: string;
  change: (v: string) => void;
}) {
  const { lookup } = useContext(Directory);
  const [items, set] = useState<Item[]>([]),
    [note, tell] = useState("");
  useEffect(() => {
    let live = true;
    set([]);
    if (user) {
      tell("Загрузка предупреждений…");
      lookup("Предупреждения", user)
        .then((rows) => {
          if (live) {
            set(rows);
            tell(rows.length ? "" : "Активных предупреждений нет");
          }
        })
        .catch(() => {
          if (live) tell("Не удалось загрузить предупреждения");
        });
    }
    return () => {
      live = false;
    };
  }, [lookup, user]);
  return !user ? (
    <p>Выберите участника</p>
  ) : note ? (
    <p>{note}</p>
  ) : (
    <Single
      label="Предупреждение"
      kind="Участники"
      options={items}
      value={value}
      change={change}
    />
  );
}
// Older event descriptions contain Discord references as plain text.
export function EventDescription({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(\b\d{16,22}\b)/g)
        .map((part, i) => (i % 2 ? <Entity key={i} id={part} /> : part))}
    </>
  );
}
export function Entity({ id }: { id: string }) {
  return <>{useName(id)}</>;
}
type Common = { kind: Kind; label: string; options?: Item[] };
type Props = Common & {
  values: string[];
  change: (ids: string[]) => void;
  single?: boolean;
  inherit?: () => void;
  inherited?: boolean;
};
export function Single({
  value,
  change,
  ...props
}: Common & { value: string; change: (v: string) => void }) {
  return (
    <Picker
      {...props}
      values={value ? [value] : []}
      single
      change={(ids) => change(ids[0] ?? "")}
    />
  );
}
function Tag({
  id,
  items,
  remove,
}: {
  id: string;
  items?: Item[];
  remove: () => void;
}) {
  const name = useName(items ? "" : id);
  const selected = useContext(Directory).names.get(id);
  const text =
    items?.find((x) => x.id === id)?.name ??
    (items ? "Недоступно" : undefined) ??
    (selected?.hint?.startsWith("@") && selected.hint !== "@" + name
      ? name + " · " + selected.hint
      : name);
  return (
    <button
      type="button"
      className="entityTag"
      title={text}
      aria-label={"Убрать " + text}
      onClick={remove}
    >
      {text}
      <X size={14} />
    </button>
  );
}
export function Picker({
  kind,
  label,
  values,
  change,
  options,
  single,
  inherit,
  inherited,
}: Props) {
  const { lookup } = useContext(Directory);
  const popup = useRef<HTMLDivElement>(null),
    anchor = useRef<HTMLButtonElement>(null);
  const [open, show] = useState(false),
    [query, type] = useState(""),
    [data, set] = useState<Item[]>([]),
    [attempt, retry] = useState(0),
    [note, tell] = useState("");
  useEffect(() => {
    if (!open || options) return;
    let live = true;
    set([]);
    tell("Загрузка…");
    const timer = setTimeout(
      () =>
        lookup(kind, query.trim())
          .then((rows) => {
            if (live) {
              set(rows);
              tell("");
            }
          })
          .catch(() => {
            if (live)
              tell("Не удалось загрузить список. Проверьте подключение бота.");
          }),
      query ? 250 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, kind, query, lookup, !!options, attempt]);
  useEffect(() => {
    if (!open) return;
    const el = anchor.current!;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) popup.current?.hidePopover();
    });
    observer.observe(el);
    const resize = new ResizeObserver(position);
    resize.observe(el);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      resize.disconnect();
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
    };
  }, [open]);
  const items = options
    ? options.filter((x) =>
        x.name.toLowerCase().includes(query.trim().toLowerCase()),
      )
    : data;
  function close() {
    popup.current?.hidePopover();
    show(false);
    anchor.current?.focus();
  }
  function toggle() {
    const menu = popup.current!;
    if (menu.matches(":popover-open")) {
      close();
      return;
    }
    type("");
    set([]);
    tell("");
    position();
    menu.showPopover();
    show(true);
    menu.querySelector("input")?.focus({ preventScroll: true });
  }
  function position() {
    const menu = popup.current,
      field = anchor.current?.parentElement;
    if (!menu || !field) return;
    const rect = field.getBoundingClientRect();
    const w = Math.min(innerWidth - 24, Math.max(300, rect.width)),
      above =
        innerHeight - rect.bottom < 290 && rect.top > innerHeight - rect.bottom;
    Object.assign(menu.style, {
      width: w + "px",
      left: Math.max(12, Math.min(innerWidth - w - 12, rect.left)) + "px",
      top: above ? "auto" : rect.bottom + 5 + "px",
      bottom: above ? innerHeight - rect.top + 5 + "px" : "auto",
      maxHeight:
        Math.min(350, (above ? rect.top : innerHeight - rect.bottom) - 14) +
        "px",
    });
  }
  return (
    <div className="entityPicker">
      <div className="entityLabel">
        {label}
        {inherit && !inherited && (
          <button type="button" onClick={inherit}>
            Наследовать
          </button>
        )}
      </div>
      <div className="entityField">
        {values.map((id) => (
          <Tag
            key={id}
            id={id}
            items={options}
            remove={() => change(values.filter((x) => x !== id))}
          />
        ))}
        <button
          ref={anchor}
          type="button"
          className="entityOpen"
          aria-label={label}
          aria-expanded={open}
          onClick={toggle}
        >
          {values.length
            ? single
              ? "Изменить"
              : "+ Добавить"
            : inherited
              ? "По наследству"
              : inherit
                ? "Без ограничений"
                : "Выбрать"}
          <ChevronDown size={16} />
        </button>
      </div>
      <div
        ref={popup}
        className="entityMenu"
        popover="auto"
        onToggle={(e) => show(e.currentTarget.matches(":popover-open"))}
      >
        <input
          type="search"
          aria-label={"Поиск · " + label}
          placeholder={
            kind === "Серверы"
              ? "Название или приглашение Discord"
              : "Поиск по названию или имени"
          }
          value={query}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.parentElement
                ?.querySelector<HTMLButtonElement>(".entityOption")
                ?.click();
            }
          }}
        />
        <div
          className="entityResults"
          aria-live="polite"
          aria-busy={note === "Загрузка…"}
        >
          {note ? (
            <>
              <small>{note}</small>
              {note !== "Загрузка…" && (
                <button type="button" onClick={() => retry((x) => x + 1)}>
                  Повторить
                </button>
              )}
            </>
          ) : !items.length ? (
            <small>
              {kind === "Группы"
                ? "Создайте группу в разделе «Группы доступа»."
                : kind === "Участники"
                  ? "Совпадений нет. Проверьте доступ бота к участникам."
                  : "Совпадений нет"}
            </small>
          ) : (
            items.map((x) => (
              <button
                type="button"
                className="entityOption"
                title={x.name}
                key={x.id}
                aria-pressed={values.includes(x.id)}
                onClick={() => {
                  change(
                    single
                      ? [x.id]
                      : values.includes(x.id)
                        ? values.filter((id) => id !== x.id)
                        : [...values, x.id],
                  );
                  if (single) close();
                }}
              >
                {x.avatar ? (
                  <img src={x.avatar} alt="" loading="lazy" />
                ) : x.color ? (
                  <i style={{ background: x.color }} />
                ) : null}
                <span>
                  {x.name}
                  {x.hint && <small>{x.hint}</small>}
                </span>
                {values.includes(x.id) && <Check size={16} />}
              </button>
            ))
          )}
        </div>
        {!single && (
          <div className="entityBottom">
            {inherit && (
              <button
                type="button"
                onClick={() => {
                  change([]);
                  close();
                }}
              >
                Без ограничений
              </button>
            )}
            <button type="button" onClick={close}>
              Готово
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
