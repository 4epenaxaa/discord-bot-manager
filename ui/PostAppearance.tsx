import type { Choice } from "../shared/modules";
import type { Layout } from "../shared/layout";
export function Appearance({
  value: v,
  change,
  roles,
  preview,
}: {
  value: Layout;
  change: (v: Layout) => void;
  roles: Choice[];
  preview: string;
}) {
  const set = (p: Layout) => change({ ...v, ...p });
  const role = roles.find((r) => r.id === v.role);
  return (
    <>
      <div className="postTime">
        <label>
          Уведомить роль
          <select
            value={v.role ?? ""}
            onChange={(e) => set({ role: e.target.value })}
          >
            <option value="">Без уведомления</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Оформление
          <select
            value={v.embed ? "card" : "plain"}
            onChange={(e) => set({ embed: e.target.value === "card" })}
          >
            <option value="plain">Обычный текст</option>
            <option value="card">Карточка Embed</option>
          </select>
        </label>
      </div>
      {v.embed && (
        <div className="postTime">
          <label>
            Заголовок
            <input
              maxLength={256}
              value={v.title ?? ""}
              onChange={(e) => set({ title: e.target.value })}
            />
          </label>
          <label>
            Цвет карточки
            <input
              type="color"
              value={v.color ?? "#9785ff"}
              onChange={(e) => set({ color: e.target.value })}
            />
          </label>
        </div>
      )}
      <label>
        Изображение по ссылке HTTPS
        <input
          type="url"
          placeholder="https://…"
          value={v.image ?? ""}
          onChange={(e) => set({ image: e.target.value.trim() })}
        />
      </label>
      <div
        className="postItem"
        style={{
          borderLeft: v.embed
            ? "4px solid " + (v.color ?? "#9785ff")
            : undefined,
        }}
      >
        <small>Предпросмотр {role && "· @" + role.name}</small>
        {v.embed && (
          <div>
            <strong>{v.title}</strong>
          </div>
        )}
        <div>{preview || "Текст сообщения"}</div>
        {v.image && <small>Изображение · {v.image}</small>}
      </div>
    </>
  );
}
