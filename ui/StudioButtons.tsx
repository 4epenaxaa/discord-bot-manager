import { Detail, ValueRow } from "./next/Detail";
import { actions, button, type Control, type Letter } from "../shared/studio";
import { Tools, type Server, type Update } from "./Studio";
export function Buttons({
  d,
  g,
  update,
}: {
  d: Letter;
  g: Server;
  update: Update;
}) {
  const change = (controls: Control[]) => update({ ...d, controls });
  const roles = g.modules.assignable ?? [];
  return (
    <Detail pageName="Кнопки и меню">
      <summary>Кнопки и меню · {d.controls.length}</summary>
      {d.controls.map((b, i) => {
        const patch = (p: Partial<Control>) =>
          change(d.controls.map((v, n) => (n === i ? { ...b, ...p } : v)));
        return (
          <div key={i} className="block15">
            <Tools rows={d.controls} i={i} max={25} change={change} />
            <ValueRow title="Действие кнопки" value={actions[b.kind]}>
              <select
                aria-label="Действие"
                value={b.kind}
                onChange={(e) =>
                  patch({
                    kind: e.target.value as Control["kind"],
                    value: "",
                    roles: [],
                    gate: "",
                  })
                }
              >
                {Object.entries(actions).map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
            </ValueRow>
            <ValueRow
              title={b.kind === "menu" ? "Меню ролей" : "Настроить кнопку"}
              value={b.label || "Без подписи"}
            >
              <label>
                Подпись
                <input
                  maxLength={80}
                  value={b.label}
                  onChange={(e) => patch({ label: e.target.value })}
                />
              </label>
            </ValueRow>
            {b.kind !== "menu" && (
              <div className="pair15">
                <label>
                  Эмодзи
                  <input
                    value={b.emoji}
                    onChange={(e) => patch({ emoji: e.target.value })}
                  />
                </label>
                {b.kind !== "link" && (
                  <ValueRow
                    title="Вид кнопки"
                    value={
                      ["Синий", "Серый", "Зелёный", "Красный"][b.style - 1] ??
                      ""
                    }
                  >
                    <label>
                      Цвет
                      <select
                        value={b.style}
                        onChange={(e) =>
                          patch({ style: Number(e.target.value) })
                        }
                      >
                        {["Синий", "Серый", "Зелёный", "Красный"].map(
                          (n, j) => (
                            <option key={j} value={j + 1}>
                              {n}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                  </ValueRow>
                )}
              </div>
            )}
            {b.kind === "menu" ? (
              <>
                <p>
                  Меню заменяет выбранные роли из этого списка. Проверьте права
                  участников перед публикацией.
                </p>
                {roles.map((r) => (
                  <label key={r.id}>
                    <input
                      type="checkbox"
                      checked={b.roles.includes(r.id)}
                      onChange={(e) =>
                        patch({
                          roles: e.target.checked
                            ? [...b.roles, r.id]
                            : b.roles.filter((id) => id !== r.id),
                        })
                      }
                    />
                    {r.name}
                  </label>
                ))}
                <div className="pair15">
                  {(["min", "max"] as const).map((k) => (
                    <label key={k}>
                      {k === "min" ? "Минимум" : "Максимум"}
                      <input
                        type="number"
                        min={k === "min" ? 0 : 1}
                        max={25}
                        value={b[k]}
                        onChange={(e) => patch({ [k]: Number(e.target.value) })}
                      />
                    </label>
                  ))}
                </div>
              </>
            ) : ["give", "take", "toggle"].includes(b.kind) ? (
              <ValueRow
                title="Выбрать роль"
                value={
                  roles.find((r) => r.id === b.value)?.name ?? "Не выбрана"
                }
              >
                <label>
                  Роль
                  <select
                    value={b.value}
                    onChange={(e) => patch({ value: e.target.value })}
                  >
                    <option value="">Выберите роль</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              </ValueRow>
            ) : (
              <ValueRow
                title={b.kind === "link" ? "Ссылка кнопки" : "Ответ участнику"}
                value={b.value.slice(0, 45) || "Заполнить"}
              >
                <label>
                  {b.kind === "link"
                    ? "HTTPS-ссылка"
                    : "Ответ виден только нажавшему"}
                  <textarea
                    value={b.value}
                    onChange={(e) => patch({ value: e.target.value })}
                  />
                </label>
              </ValueRow>
            )}
            {b.kind !== "link" && (
              <ValueRow
                title="Кто может нажать"
                value={
                  g.modules.roles.find((r) => r.id === b.gate)?.name ??
                  (b.gate ? "Роль недоступна" : "Все участники")
                }
              >
                <label>
                  Кто может нажать
                  <select
                    value={b.gate}
                    onChange={(e) => patch({ gate: e.target.value })}
                  >
                    <option value="">Все участники</option>
                    {g.modules.roles.map((r) => (
                      <option value={r.id} key={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              </ValueRow>
            )}
          </div>
        );
      })}
      <button
        data-add-control
        onClick={() => change([...d.controls, button()])}
      >
        ＋ Кнопка
      </button>{" "}
      <button
        data-add-menu
        onClick={() =>
          change([
            ...d.controls,
            { ...button(), kind: "menu", label: "Выберите роли" },
          ])
        }
      >
        ＋ Меню ролей
      </button>
    </Detail>
  );
}
export function ButtonPreview({ doc, g }: { doc: Letter; g: Server }) {
  return (
    <div className="tools15">
      {doc.controls.map((b, i) =>
        b.kind === "menu" ? (
          <select aria-label={b.label} multiple={b.max > 1} key={i}>
            <option disabled>{b.label}</option>
            {b.roles.map((id) => (
              <option key={id}>
                {g.modules.roles.find((r) => r.id === id)?.name ??
                  "Недоступная роль"}
              </option>
            ))}
          </select>
        ) : (
          <button
            key={i}
            type="button"
            title={b.value}
            style={{
              color: "white",
              background:
                b.kind === "link"
                  ? "#51535e"
                  : ["", "#5865f2", "#51535e", "#218454", "#c93841"][b.style],
            }}
          >
            {b.emoji} {b.label}
            {b.kind === "link" ? " ↗" : ""}
          </button>
        ),
      )}
    </div>
  );
}
