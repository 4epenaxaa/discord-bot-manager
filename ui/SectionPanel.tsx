import { type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
export function SectionPanel({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="taskPanel">
      <h3>
        <Icon size={20} />
        {title}
      </h3>
      {children}
    </div>
  );
}
export function SetupHint({
  children,
  open,
  disabled,
}: {
  children: ReactNode;
  open: () => void;
  disabled: boolean;
}) {
  return (
    <div className="setupHint">
      <span>{children}</span>
      <button type="button" disabled={disabled} onClick={open}>
        Перейти к настройкам →
      </button>
    </div>
  );
}
