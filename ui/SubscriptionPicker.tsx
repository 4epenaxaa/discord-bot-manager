import { useState } from "react";
import type { Follow, Provider } from "../shared/feeds";
export function SubscriptionPicker({
  channels,
  provider,
  source,
  choose,
}: {
  channels: Follow[];
  provider: Provider;
  source: string;
  choose: (login: string) => void;
}) {
  const [query, search] = useState("");
  const term = query.trim().toLowerCase().replace(/^@/, "");
  const filtered = channels.filter(
    (c) =>
      c.login.toLowerCase().includes(term) ||
      c.name.toLowerCase().includes(term),
  );
  const title =
    provider === "vk"
      ? "сообщество"
      : provider === "telegram"
        ? "канал"
        : "стримера";
  if (!channels.length)
    return <p>Подходящих подписок нет. Можно указать источник вручную.</p>;
  return (
    <>
      <label>
        Мои подписки · {filtered.length}
        <input
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder={
            provider === "twitch"
              ? "Имя или логин стримера"
              : "Название или короткий адрес"
          }
        />
      </label>
      {filtered.length ? (
        <select
          aria-label={"Выберите " + title}
          value={filtered.some((c) => c.login === source) ? source : ""}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Выберите {title}</option>
          {filtered.map((c) => (
            <option key={c.login} value={c.login}>
              {c.name} (@{c.login})
            </option>
          ))}
        </select>
      ) : (
        <p>Совпадений нет.</p>
      )}
    </>
  );
}
