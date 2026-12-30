import { SlidersHorizontal, type LucideIcon } from "lucide-react";
import React, { useContext, useRef, useId } from "react";
import { ChevronRight, X } from "lucide-react";

export const PageSelection = React.createContext<{
  name: string;
  show: (name: string) => void;
} | null>(null);
type Props = Omit<
  React.ComponentProps<"details">,
  "onDragOver" | "onDrop" | "onPaste"
> &
  Pick<
    React.HTMLAttributes<HTMLElement>,
    "onDragOver" | "onDrop" | "onPaste"
  > & {
    caption?: React.ReactNode;
    primaryAction?: React.ReactElement;
    pageName?: string;
    onEnter?: () => void;
  };
// Keep the form mounted so closing a detail never loses the parent draft.
export function Detail({
  children,
  caption,
  primaryAction,
  pageName,
  onEnter,
  ...rest
}: Props) {
  const page = useContext(PageSelection);
  const dialog = useRef<HTMLDialogElement>(null),
    id = useId();
  const [summary, ...fields] = React.Children.toArray(children);
  const heading = React.isValidElement<React.ComponentProps<"summary">>(summary)
    ? summary.props
    : undefined;
  const label = heading?.children ?? caption;
  if (pageName && page) {
    const active = page.name === pageName;
    return (
      <div
        className="detail24"
        data-current={active || undefined}
        onDrop={rest.onDrop}
        onDragOver={rest.onDragOver}
        onPaste={rest.onPaste}
      >
        <button
          type="button"
          className="open24"
          hidden={active}
          data-inspect={pageName}
          draggable={heading?.draggable}
          onDragStart={heading?.onDragStart}
          onClick={() => {
            onEnter?.();
            page.show(pageName);
          }}
        >
          {label}
          <ChevronRight size={16} />
        </button>
        <div
          hidden={!active}
          className={"inlinePage24 " + (rest.className ?? "")}
        >
          <button
            type="button"
            className="back24"
            data-return
            onClick={() => page.show("")}
          >
            ← Назад
          </button>
          <h2>{pageName}</h2>
          {fields}
        </div>
      </div>
    );
  }
  return (
    <div
      className="detail24"
      id={rest.id}
      onDragOver={rest.onDragOver}
      onDrop={rest.onDrop}
      onPaste={rest.onPaste}
    >
      <button
        type="button"
        className={"open24 " + (rest.className === "jrrow" ? "event24" : "")}
        draggable={heading?.draggable}
        onDragStart={heading?.onDragStart}
        onClick={() => {
          onEnter?.();
          dialog.current?.showModal();
          dialog.current?.querySelector(".sheetBody24")?.scrollTo(0, 0);
        }}
        aria-haspopup="dialog"
      >
        {label}
        <ChevronRight size={16} />
      </button>
      <dialog className="sheet24" ref={dialog} aria-labelledby={id}>
        <header>
          <strong id={id}>{caption ?? label}</strong>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </header>
        <div className={"sheetBody24 " + (rest.className ?? "")}>{fields}</div>
        <footer>
          <button
            type="button"
            className="dismiss24"
            onClick={() => dialog.current?.close()}
          >
            <span className="buttonLabel24">Закрыть</span>
          </button>
          {primaryAction ?? (
            <button
              className="primary"
              type="button"
              onClick={() => dialog.current?.close()}
            >
              <span className="buttonLabel24">Готово</span>
            </button>
          )}
        </footer>
      </dialog>
    </div>
  );
}
export function Subpage({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Detail>
      <summary>{title}</summary>
      {children}
    </Detail>
  );
}

export function ValueRow({
  title,
  value,
  icon: Icon = SlidersHorizontal,
  caption,
  children,
}: {
  title: string;
  value: string;
  icon?: LucideIcon;
  caption?: string;
  children: React.ReactNode;
}) {
  return (
    <Detail caption={caption ?? title}>
      <summary>
        <Icon size={17} />
        {title}
        <span className="rowValue24">{value}</span>
      </summary>
      {children}
    </Detail>
  );
}
