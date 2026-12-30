import {
  Home,
  Server,
  Activity,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { shortcuts, jump } from "../navigation";
export function Rail({
  route,
  online,
  music,
  settings,
  hasProject = true,
  go = jump,
}: {
  route: string;
  online: boolean;
  music: boolean;
  settings: () => void;
  hasProject?: boolean;
  go?: (key: string) => void;
}) {
  function link(
    key: string,
    title: string,
    Icon: LucideIcon,
    disabled = false,
  ) {
    return (
      <button
        key={key}
        title={disabled ? "Недоступно · " + title : title}
        aria-label={title}
        aria-current={route === key ? "page" : undefined}
        disabled={disabled}
        onClick={() => (key === "preferences" ? settings() : go(key))}
      >
        <Icon size={20} strokeWidth={1.6} />
        <span>{title}</span>
      </button>
    );
  }
  function group(keys: string[]) {
    return keys.map((id) => {
      const [key, label, Icon] = shortcuts.find(([k]) => k === id)!;
      return link(key, label, Icon, !online || (id === "music" && !music));
    });
  }
  return (
    <div className="serverRail" role="navigation" aria-label="Разделы сервера">
      {link("", "Обзор", Home)}
      <small>Сервер</small>
      {group(["people", "moderation", "access", "ranking"])}
      <small>Инструменты</small>
      {group(["music", "statistics", "studio", "journal12"])}
      <div className="railEnd">
        {hasProject && link("vps", "Личный VPS", Server)}
        {hasProject && link("health", "Диагностика", Activity)}
        {link("preferences", "Настройки", Settings)}
      </div>
    </div>
  );
}
