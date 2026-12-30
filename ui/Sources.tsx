import { ask } from "./ask";
import { SubscriptionPicker } from "./SubscriptionPicker";
import { TwitchAccount } from "./TwitchAccount";
import { useState } from "react";
import type { Choice } from "../shared/modules";
import {
  defaultTemplate,
  activeProviders,
  providers,
  render,
  type FeedAction,
  type FeedDraft,
  type FeedStatus,
  type Provider,
} from "../shared/feeds";
import { Appearance } from "./PostAppearance";
const hints = {
  youtube: "youtube.com/@kuplinovplay, @имя или ID UC…",
  vk: "Короткое имя сообщества или https://vk.com/…",
  twitch: "Логин стримера или https://twitch.tv/…",
  telegram: "@имя или https://t.me/…",
};
const example = {
  id: "test",
  title: "Название публикации",
  author: "Имя канала",
  text: "Краткое описание публикации",
  url: "https://example.org/post",
  images: [],
  time: 0,
};
const blank = (provider: Provider): FeedDraft => ({
  provider,
  source: "",
  channel: "",
  template: defaultTemplate,
  media: true,
  layout: { embed: true },
});
type Execute = (cmd: FeedAction) => Promise<boolean>;
function Access({
  provider: p,
  connected,
  waiting,
  execute,
}: {
  provider: Provider;
  connected: boolean;
  waiting: boolean;
  execute: Execute;
}) {
  const [id, identify] = useState(""),
    [secret, enter] = useState(""),
    [phone, number] = useState(""),
    [code, verify] = useState(""),
    [password, unlock] = useState("");
  if (p === "youtube")
    return <p>Открытая лента канала. Ключ API не требуется.</p>;
  const tg = p === "telegram";
  async function save() {
    if (p === "youtube") return;
    const ok = await execute(
      tg
        ? waiting
          ? { action: "code", code, password }
          : {
              action: "phone",
              apiId: Number(id),
              apiHash: secret.trim(),
              phone: phone.trim(),
            }
        : { action: "access", provider: p, token: secret, clientId: id.trim() },
    );
    if (ok) {
      enter("");
      unlock("");
      verify("");
      number("");
      identify("");
    }
  }
  return (
    <details className="sourceAccess" open={!connected}>
      <summary>
        {providers[p]} · {connected ? "Реквизиты сохранены" : "Подключить"}
      </summary>
      <p>
        Доступ общий для серверов этого бота на ПК. Секреты хранятся в
        зашифрованном виде.
      </p>
      {tg ? (
        <p>
          Для чтения публичных каналов без прав администратора нужны API ID и
          API Hash своего приложения с my.telegram.org. Вход открывает
          пользовательскую сессию. Используйте доверенный ПК. Каналы с
          ограничением пересылки пропускаются.
        </p>
      ) : (
        <p>
          {p === "twitch"
            ? "Введите данные приложения из консоли разработчика Twitch."
            : "Для публикаций нужен доступ к wall.get. Для выбора из подписок нужен пользовательский токен с доступом к groups.get."}
        </p>
      )}
      {tg && waiting ? (
        <>
          <label>
            Код из Telegram
            <input
              type="password"
              autoComplete="off"
              value={code}
              onChange={(e) => verify(e.target.value)}
            />
          </label>
          <label>
            Облачный пароль, если включён
            <input
              type="password"
              autoComplete="off"
              value={password}
              onChange={(e) => unlock(e.target.value)}
            />
          </label>
        </>
      ) : (
        <>
          {p !== "vk" && (
            <label>
              {tg ? "API ID" : "Client ID"}
              <input
                autoComplete="off"
                value={id}
                onChange={(e) => identify(e.target.value)}
              />
            </label>
          )}
          <label>
            {tg ? "API Hash" : p === "vk" ? "Токен доступа" : "Client Secret"}
            <input
              type="password"
              autoComplete="off"
              value={secret}
              onChange={(e) => enter(e.target.value)}
            />
          </label>
          {tg && (
            <label>
              Телефон с кодом страны
              <input
                value={phone}
                placeholder="+7…"
                onChange={(e) => number(e.target.value)}
              />
            </label>
          )}
        </>
      )}
      <button data-save="" type="button" onClick={() => void save()}>
        {tg
          ? waiting
            ? "Подтвердить вход"
            : "Получить код"
          : "Сохранить доступ"}
      </button>
      {(connected || (tg && waiting)) && (
        <button
          type="button"
          onClick={async () => {
            if (
              await ask(
                "Удалить данные доступа на ПК для всех серверов этого бота? Для полного закрытия сессии Telegram завершите её также в разделе «Устройства».",
              )
            )
              void execute({ action: "disconnect", provider: p });
          }}
        >
          Удалить доступ
        </button>
      )}
    </details>
  );
}
type Props = {
  status: FeedStatus;
  channels: Choice[];
  roles: Choice[];
  busy: boolean;
  run: (command: FeedAction) => Promise<void>;
};
export function Sources({ status, channels, roles, busy, run }: Props) {
  const [d, change] = useState<FeedDraft>(blank("youtube")),
    [id, edit] = useState<string>(),
    [note, show] = useState(""),
    [pending, lock] = useState(false);
  const set = (part: Partial<FeedDraft>) => change({ ...d, ...part });
  const ready =
    status.accounts[d.provider] &&
    !!d.channel &&
    !!d.source.trim() &&
    !!d.template.trim();
  async function execute(command: FeedAction) {
    if (pending) return false;
    lock(true);
    show("");
    try {
      await run(command);
      const messages = {
        subscriptions: "Список подписок обновлён.",
        twitchLogin: "",
        twitchFollows: "",
        twitchCancel: "Запрос отменён.",
        subscribe: "Подписка сохранена. Ожидаем новые записи.",
        sample: "Тест отправлен без упоминания роли.",
        access: "Данные сохранены. Проверьте подключение тестовой отправкой.",
        phone: "Введите полученный код в течение пяти минут.",
        code: "Telegram подключён.",
        poll: "Проверка завершена. Новые записи добавлены в очередь.",
        pause: "Проверки приостановлены.",
        resume: "Проверки возобновлены.",
        delete: "Подписка удалена.",
        disconnect: "Данные доступа удалены с этого ПК.",
      };
      show(messages[command.action]);
      if (
        command.action === "subscribe" ||
        (command.action === "delete" && command.id === id)
      ) {
        edit(undefined);
        change(blank(d.provider));
      }
      return true;
    } catch (e) {
      show(
        e instanceof Error
          ? e.message.split("Error: ").pop()!
          : "Не удалось сохранить изменения.",
      );
      return false;
    } finally {
      lock(false);
    }
  }
  return (
    <details className="mod publications sources">
      <summary>Уведомления из каналов · {status.feeds.length}</summary>
      <fieldset disabled={busy || pending}>
        <p>
          Проверка каждые две минуты при работающем боте. На момент подключения
          старые записи пропускаются. Тест отправляет пример в выбранный канал.
        </p>
        {status.feeds.map((f) => (
          <div key={f.id} className="postItem">
            <strong>
              {providers[f.provider]} · {f.source} →{" "}
              {channels.find((c) => c.id === f.channel)?.name ?? "Нет канала"}
            </strong>
            <p>
              {f.paused
                ? "Пауза"
                : !f.connected
                  ? "Нужна авторизация"
                  : f.checked
                    ? "Проверено " + new Date(f.checked).toLocaleString("ru")
                    : "Ожидает проверки"}
            </p>
            {f.error && <p role="alert">{f.error}</p>}
            <button
              onClick={() => {
                edit(f.id);
                change(f);
                show("");
              }}
            >
              Изменить
            </button>
            <button
              onClick={() =>
                void execute({
                  action: f.paused ? "resume" : "pause",
                  id: f.id,
                })
              }
            >
              {f.paused ? "Продолжить" : "Пауза"}
            </button>
            <button
              disabled={f.paused || !f.connected}
              onClick={() => void execute({ action: "poll", id: f.id })}
            >
              Проверить сейчас
            </button>
            <button
              onClick={async () => {
                if (
                  await ask(
                    "Удалить подписку? Уже поставленные в очередь публикации сохранятся.",
                  )
                )
                  void execute({ action: "delete", id: f.id });
              }}
            >
              Удалить
            </button>
          </div>
        ))}
        <h3>{id ? "Изменение подписки" : "Новая подписка"}</h3>
        <div className="providers">
          {activeProviders.map((p) => (
            <button
              key={p}
              aria-pressed={p === d.provider}
              onClick={() => {
                if (p !== d.provider) {
                  change({ ...blank(p), channel: d.channel });
                  show("");
                }
              }}
            >
              {providers[p]}
            </button>
          ))}
        </div>
        {d.provider === "twitch" && status.twitch ? (
          <TwitchAccount
            account={status.twitch}
            execute={execute}
            choose={(source) => set({ source })}
            source={d.source}
            connected={status.accounts.twitch}
          />
        ) : (
          <Access
            key={d.provider}
            provider={d.provider}
            connected={status.accounts[d.provider]}
            waiting={status.waiting}
            execute={execute}
          />
        )}
        {(d.provider === "vk" || d.provider === "telegram") &&
          status.accounts[d.provider] && (
            <section className="sourceAccess">
              <button
                disabled={pending || busy}
                onClick={() => {
                  const provider = d.provider;
                  if (provider === "vk" || provider === "telegram")
                    void execute({ action: "subscriptions", provider });
                }}
              >
                {status.subscriptions?.[d.provider]
                  ? "Обновить подписки"
                  : "Выбрать из подписок"}
              </button>
              <small>
                {d.provider === "vk"
                  ? "Только открытые сообщества ВК"
                  : "Только публичные каналы с разрешённой пересылкой"}
              </small>
              {status.subscriptions?.[d.provider] && (
                <SubscriptionPicker
                  key={d.provider}
                  provider={d.provider}
                  channels={status.subscriptions[d.provider]!}
                  source={d.source}
                  choose={(source) => set({ source })}
                />
              )}
            </section>
          )}
        <label>
          Источник
          <input
            placeholder={hints[d.provider]}
            value={d.source}
            onChange={(e) => set({ source: e.target.value })}
          />
        </label>
        <label>
          Канал Discord
          <select
            value={d.channel}
            onChange={(e) => set({ channel: e.target.value })}
          >
            <option value="">Выберите канал</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Шаблон сообщения
          <textarea
            rows={4}
            maxLength={1500}
            value={d.template}
            onChange={(e) => set({ template: e.target.value })}
          />
        </label>
        <div className="providers">
          {["author", "title", "text", "url"].map((name) => (
            <button
              key={name}
              onClick={() =>
                set({
                  template: (d.template + "{" + name + "}").slice(0, 1500),
                })
              }
            >
              {"{" + name + "}"}
            </button>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            checked={d.media}
            onChange={(e) => set({ media: e.target.checked })}
          />{" "}
          Добавлять фото и обложки из источника
        </label>
        <Appearance
          roles={roles}
          value={d.layout}
          change={(layout) => set({ layout })}
          preview={render(d.template, example)}
        />
        <div className="providers">
          <button
            data-save=""
            className="primary"
            disabled={!ready}
            onClick={() => void execute({ action: "subscribe", draft: d, id })}
          >
            {id ? "Сохранить изменения" : "Добавить подписку"}
          </button>
          <button
            disabled={!ready}
            onClick={async () => {
              if (
                await ask(
                  "Отправить тестовое сообщение в выбранный канал Discord?",
                )
              )
                void execute({ action: "sample", draft: d });
            }}
          >
            Отправить тест
          </button>
          {id && (
            <button
              onClick={() => {
                edit(undefined);
                change(blank(d.provider));
              }}
            >
              Отменить
            </button>
          )}
        </div>
      </fieldset>
      {(note || pending) && (
        <p role="status">{pending ? "Выполняется запрос…" : note}</p>
      )}
    </details>
  );
}
