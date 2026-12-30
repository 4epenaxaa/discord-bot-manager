import React from "react";
import type { LucideIcon } from "lucide-react";
export function Tile({
  icon: Icon,
  tone,
}: {
  icon: LucideIcon;
  tone: "purple" | "green" | "orange" | "pink";
}) {
  return (
    <span className="tile24" data-tone={tone}>
      <Icon size="52%" strokeWidth={1.7} />
    </span>
  );
}
export function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="panel24" aria-label={title}>
      <div className="heading24">
        <strong>{title}</strong>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Metric({
  icon,
  tone,
  label,
  value,
}: React.ComponentProps<typeof Tile> & { label: string; value?: number }) {
  return (
    <div className="metric24">
      <Tile icon={icon} tone={tone} />
      <div>
        {label}
        <strong>{value?.toLocaleString("ru-RU") ?? "—"}</strong>
      </div>
    </div>
  );
}
