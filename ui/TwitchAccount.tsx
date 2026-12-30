import { ask } from "./ask";
import { SubscriptionPicker } from "./SubscriptionPicker";
import { useState } from "react";
import type { FeedAction, TwitchStatus } from "../shared/feeds";

export function TwitchAccount({
  account,
  connected,
  execute,
  choose,
  source,
}: {
  account: TwitchStatus;
  connected: boolean;
  execute: (cmd: FeedAction) => Promise<boolean>;
  choose: (login: string) => void;
  source: string;
}) {
  const [id, setId] = useState(account.clientId);

  const [edit, configure] = useState(false);
  const { login, busy, channels, error } = account;
  const client = (edit ? id : account.clientId || id).trim();
  return (
    <section className="sourceAccess">
      <strong>
        {login
          ? "Twitch · @" + login
          : connected
            ? "Twitch подключён"
            : "Подключение Twitch"}
      </strong>
      {busy ? (
        <div>
          <p>
            {busy === "login"
              ? "Подтвердите доступ к подпискам в браузере."
              : "Загружаем подписки…"}
          </p>
          <button onClick={() => void execute({ action: "twitchCancel" })}>
            Отменить
          </button>
        </div>
      ) : (
        <>
          {(!account.clientId || edit) && (
            <label>
              Публичный Client ID
              <input
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="Client ID приложения Twitch"
              />
              <small>
                Один раз зарегистрируйте приложение на
                dev.twitch.tv/console/apps. Выберите Public и укажите OAuth
                Redirect URL http://localhost:3000. Секретный ключ не нужен.
              </small>
            </label>
          )}
          {(!login || error || edit) && (
            <button
              disabled={!client}
              onClick={() =>
                void execute({ action: "twitchLogin", clientId: client }).then(
                  (ok) => {
                    if (ok) configure(false);
                  },
                )
              }
            >
              {login ? "Повторить вход" : "Войти через Twitch"}
            </button>
          )}
          {account.clientId && (
            <button
              onClick={() => {
                setId(account.clientId);
                configure(!edit);
              }}
            >
              {edit ? "Скрыть настройки" : "Изменить Client ID"}
            </button>
          )}
          {login && (
            <button onClick={() => void execute({ action: "twitchFollows" })}>
              {channels ? "Обновить подписки" : "Выбрать из подписок"}
            </button>
          )}
          {connected && (
            <button
              onClick={async () => {
                if (
                  await ask(
                    "Удалить доступ к Twitch с этого ПК? Проверки каналов остановятся до повторного подключения.",
                  )
                )
                  void execute({ action: "disconnect", provider: "twitch" });
              }}
            >
              Отключить Twitch
            </button>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {channels && (
        <SubscriptionPicker
          provider="twitch"
          channels={channels}
          source={source}
          choose={choose}
        />
      )}
    </section>
  );
}
