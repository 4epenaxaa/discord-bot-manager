import {
  ChevronRight,
  ShieldCheck,
  ChevronDown,
  ChevronLeft,
} from "lucide-react";
export function ContextBanner({
  heading,
  sub,
  server,
}: {
  heading: string;
  sub: string;
  server?: {
    id: string;
    choices: readonly { id: string; name: string }[];
    choose: (id: string) => void;
  };
}) {
  return (
    <div className="context24">
      {server ? (
        <label className="choose24">
          <select
            aria-label="Сервер Discord"
            title={server.choices.find((g) => g.id === server.id)?.name}
            value={server.id}
            onChange={(event) => server.choose(event.target.value)}
          >
            {server.choices.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <ChevronDown size={18} />
        </label>
      ) : (
        <strong title={heading}>{heading}</strong>
      )}
      <span>{sub}</span>
    </div>
  );
}
export function JumpList({
  links,
  tip,
  title,
}: {
  links: [string, () => void, { inspect?: string; back?: boolean }?][];
  tip: string;
  title: string;
}) {
  return (
    <aside className="quick24">
      <div>
        <h3>Быстрые переходы</h3>
        {links.map(([label, action, route]) => (
          <button
            type="button"
            key={label}
            data-inspect={route?.inspect}
            data-return={route?.back || undefined}
            onClick={(e) => {
              action();
              e.currentTarget.closest(".workspace>main")?.scrollTo(0, 0);
            }}
          >
            {label}
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
      <div>
        <h3>
          <ShieldCheck size={18} />
          {title}
        </h3>
        <p>{tip}</p>
      </div>
    </aside>
  );
}

export function Back({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="back24" onClick={onClick}>
      <ChevronLeft size={16} />
      Назад
    </button>
  );
}
