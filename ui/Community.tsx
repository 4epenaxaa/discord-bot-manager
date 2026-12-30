import { ask } from "./ask";
import { useState } from "react";
import { Users } from "lucide-react";
import {
  renderText,
  type Community,
  type ModuleStatus,
} from "../shared/modules";
type Props = {
  data: ModuleStatus;
  server: string;
  busy: boolean;
  save: (settings: Community) => Promise<void>;
  publish: () => Promise<void>;
};
export function CommunityPanel({ data, server, busy, save, publish }: Props) {
  const [draft, setDraft] = useState<Community>();
  const [message, notify] = useState("");
  const c = draft ?? data.community;
  function change(fields: Partial<Community>) {
    setDraft({ ...c, ...fields });
    notify("");
  }
  async function submit(post = false) {
    try {
      if (post) {
        const dest = data.channels.find((ch) => ch.id === c.channel);
        if (
          !dest ||
          !(await ask(
            "Опубликовать выбор ролей в " +
              dest.name +
              " на сервере «" +
              server +
              "»? Прежняя панель перестанет работать.",
          ))
        )
          return;
        await publish();
      } else {
        await save(c);
        setDraft(undefined);
      }
      notify(post ? "Панель опубликована" : "Сохранено");
    } catch (e) {
      notify(
        e instanceof Error
          ? e.message.split("Error: ").pop()!
          : "Не удалось сохранить",
      );
    }
  }
  return (
    <details className="mod">
      <summary>
        <Users size={16} /> Старые настройки приветствий и ролей
      </summary>
      <p>
        Эти настройки остались от предыдущей версии. Отключите старые правила
        перед созданием таких же в разделе «Участники и роли».
      </p>
      <p>Канал для приветствий, прощаний и панели ролей</p>
      <select
        aria-label="Канал сообщества"
        value={c.channel}
        onChange={(e) => change({ channel: e.target.value })}
      >
        <option value="">Не выбран</option>
        {data.channels.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
      <h3>Сообщения</h3>
      <p>
        Оставьте поле пустым для отключения. Переменные —{" "}
        {"{user}, {server}, {count}"}.
      </p>
      {(["welcome", "farewell"] as const).map((key) => (
        <div key={key}>
          <label>
            {key === "welcome" ? "При входе" : "При выходе"}
            <textarea
              placeholder={
                key === "welcome"
                  ? "Добро пожаловать, {user}!"
                  : "{user} покидает {server}"
              }
              maxLength={1000}
              value={c[key]}
              onChange={(e) => change({ [key]: e.target.value })}
            />
          </label>
          {c[key] && (
            <div className="previewMessage">
              <b>Предпросмотр</b>
              <p>{renderText(c[key], "Mira", server, 128)}</p>
            </div>
          )}
        </div>
      ))}
      <h3>При вступлении</h3>
      <label>
        Начальная роль{" "}
        <select
          value={c.initial}
          onChange={(e) => change({ initial: e.target.value })}
        >
          <option value="">Не выдавать</option>
          {data.assignable.map((r) => (
            <option value={r.id} key={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={c.restore}
          onChange={(e) => change({ restore: e.target.checked })}
        />
        Восстанавливать доступные роли
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={c.restoreNick}
          onChange={(e) => change({ restoreNick: e.target.checked })}
        />
        Восстанавливать никнейм
      </label>
      {!data.membersReady &&
        !!(
          c.welcome ||
          c.farewell ||
          c.initial ||
          c.restore ||
          c.restoreNick
        ) && (
          <p>
            Для событий входа и выхода включите Server Members Intent в
            Developer Portal → Bot. Сохраните изменения здесь и перезапустите
            бота.
          </p>
        )}
      <h3>Самостоятельный выбор ролей</h3>
      <p>
        Выберите до пяти ролей. Они будут доступны всем участникам с доступом к
        панели. Проверьте, какие закрытые каналы открывает каждая роль.
      </p>
      <select
        aria-label="Вид панели"
        value={c.mode}
        onChange={(e) => change({ mode: e.target.value as Community["mode"] })}
      >
        <option value="buttons">Кнопки</option>
        <option value="menu">Выпадающее меню</option>
        <option value="reactions">Реакции</option>
      </select>
      <div className="rolesList">
        {data.assignable.map((r) => (
          <label key={r.id} className="check">
            <input
              type="checkbox"
              checked={c.roles.includes(r.id)}
              disabled={c.roles.length >= 5 && !c.roles.includes(r.id)}
              onChange={(e) =>
                change({
                  roles: e.target.checked
                    ? [...c.roles, r.id]
                    : c.roles.filter((x) => x !== r.id),
                })
              }
            />
            {r.name}
          </label>
        ))}
      </div>
      {!data.assignable.length && <p>{data.roleHint}</p>}
      {((c.initial && !data.assignable.some((r) => r.id === c.initial)) ||
        c.roles.some((id) => !data.assignable.some((r) => r.id === id))) && (
        <button onClick={() => change({ initial: "", roles: [] })}>
          Сбросить выбор недоступных ролей и начальной роли
        </button>
      )}
      <div className="actions">
        <button
          data-save=""
          className="primary"
          disabled={!draft || busy}
          onClick={() => submit()}
        >
          Сохранить
        </button>
        <button
          disabled={busy || !draft}
          onClick={() => {
            setDraft(undefined);
            notify("");
          }}
        >
          Отменить
        </button>
        <button
          disabled={!!draft || busy || !c.roles.length || !c.channel}
          onClick={() => submit(true)}
        >
          Опубликовать панель
        </button>
      </div>
      <output>{message}</output>
    </details>
  );
}
