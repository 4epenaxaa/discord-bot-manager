import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import type { Vault } from "./feeds";
import { FeedError } from "./feedError";
import type { TwitchStatus } from "../shared/feeds";

// Set once for distributed builds. Never embed a client secret.
const publicClientId = "";
const redirect = "http://localhost:3000";
const auth = "https://id.twitch.tv/oauth2/";
const scope = "user:read:follows";
const random = () => randomBytes(48).toString("base64url");
type Account = {
  kind: "user";
  clientId: string;
  token: string;
  refresh: string;
  userId: string;
  login: string;
};
type Key = readonly [number, string, ...string[]];
type Session = {
  status: TwitchStatus;
  controller: AbortController;
  checked?: string;
  until?: number;
  checking?: Promise<Account | undefined>;
};

export function authorize(
  clientId: string,
  verifier: string,
  open: (url: string) => void,
  signal: AbortSignal,
) {
  const state = random();
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirect,
    scope,
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Security-Policy", "default-src 'none'");
      const url = new URL(redirect + (req.url || "/"));
      if (
        req.headers.host !== "localhost:3000" ||
        req.method !== "GET" ||
        url.pathname !== "/" ||
        url.searchParams.get("state") !== state
      ) {
        res.writeHead(400).end("Неверный запрос.");
        return;
      }
      const code = url.searchParams.get("code");
      res.end(
        code
          ? "Вернитесь в Discord Bot Manager для завершения входа."
          : "Вход отменён.",
      );
      finish(
        code || undefined,
        "Twitch отклонил вход. Проверьте разрешение на чтение подписок.",
      );
    });
    const timer = setTimeout(
      () => finish(undefined, "Время входа истекло. Повторите вход."),
      180000,
    );
    const cancel = () => finish(undefined, "Вход отменён.");
    function finish(code?: string, message = "") {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      server.close();
      if (code) resolve(code);
      else reject(new FeedError(message));
    }
    server.once("error", () =>
      finish(
        undefined,
        "Не удалось открыть localhost на порту 3000. Закройте приложение, занявшее порт.",
      ),
    );
    server.listen(3000, "127.0.0.1", () => {
      if (signal.aborted) return cancel();
      signal.addEventListener("abort", cancel, { once: true });
      open(auth + "authorize?" + params);
    });
  });
}

export class Twitch {
  openBrowser?: (url: string) => void;
  private sessions = new Map<string, Session>();
  private clientId: string;
  constructor(
    private db: DatabaseSync,
    private request: typeof fetch = fetch,
  ) {
    db.exec(
      "CREATE TABLE IF NOT EXISTS twitch_settings(id INTEGER PRIMARY KEY,client TEXT)",
    );
    this.clientId =
      publicClientId ||
      String(
        db.prepare("SELECT client FROM twitch_settings WHERE id=1").get()
          ?.client || "",
      );
  }
  private session(k: Key) {
    const key = k[0] + "/" + k[1];
    let s = this.sessions.get(key);
    if (!s) {
      s = {
        controller: new AbortController(),
        status: { clientId: this.clientId },
      };
      this.sessions.set(key, s);
    }
    return s;
  }
  status(k: Key) {
    return { ...this.session(k).status, clientId: this.clientId };
  }
  cancel(key: string) {
    this.sessions.get(key)?.controller.abort();
    this.sessions.delete(key);
  }
  private secret(k: Key) {
    return this.db
      .prepare(
        "SELECT secret FROM feed_access WHERE project=? AND bot=? AND provider='twitch'",
      )
      .get(k[0], k[1])?.secret;
  }
  private async exchange(clientId: string, fields: Record<string, string>) {
    const r = await this.request(auth + "token", {
      method: "POST",
      body: new URLSearchParams({ client_id: clientId, ...fields }),
      signal: AbortSignal.timeout(15000),
    });
    const data = r.ok ? await r.json() : null;
    if (!data?.access_token || !data.refresh_token)
      throw new FeedError(
        "Не удалось получить доступ. Повторите вход через Twitch.",
      );
    return {
      kind: "user" as const,
      clientId,
      token: String(data.access_token),
      refresh: String(data.refresh_token),
      userId: "",
      login: "",
    };
  }
  private async validate(a: Account) {
    const r = await this.request(auth + "validate", {
      headers: { Authorization: "OAuth " + a.token },
      signal: AbortSignal.timeout(15000),
    });
    if (r.status === 401) return 0;
    if (!r.ok) throw new FeedError("Twitch временно недоступен.");
    const data = await r.json();
    if (
      data.client_id !== a.clientId ||
      !data.user_id ||
      !data.login ||
      !data.scopes?.includes(scope) ||
      (a.userId && a.userId !== data.user_id)
    )
      throw new FeedError("Повторите вход и разрешите чтение подписок Twitch.");
    a.userId = data.user_id;
    a.login = data.login;
    return Math.min(3600, Math.max(0, Number(data.expires_in) - 120)) * 1000;
  }
  private async store(
    k: Key,
    s: Session,
    a: Account,
    vault: Vault,
    previous: unknown,
  ) {
    const sealed = await vault("seal", JSON.stringify(a));
    s.controller.signal.throwIfAborted();
    if (this.secret(k) !== previous)
      throw new FeedError("Аккаунт изменился. Повторите запрос.");
    this.db
      .prepare("INSERT OR REPLACE INTO feed_access VALUES(?,?,'twitch',?)")
      .run(k[0], k[1], sealed);
    return sealed;
  }
  private async check(k: Key, s: Session, vault: Vault) {
    let secret = this.secret(k);
    if (!secret) return;
    let a: Account = JSON.parse(await vault("open", String(secret)));
    if (a.kind !== "user") return;
    if (s.checked === secret && Date.now() < (s.until || 0)) return a;
    let duration = await this.validate(a);
    if (!duration) {
      const next = await this.exchange(a.clientId, {
        grant_type: "refresh_token",
        refresh_token: a.refresh,
      });
      a = { ...next, userId: a.userId, login: a.login };
      secret = await this.store(k, s, a, vault, secret);
      duration = await this.validate(a);
      if (!duration)
        throw new FeedError("Требуется повторный вход через Twitch.");
    }
    s.checked = String(secret);
    s.until = Date.now() + duration;
    s.status.login = a.login;
    s.status.error = "";
    return a;
  }
  account(k: Key, vault: Vault) {
    const s = this.session(k);
    return (s.checking ??= this.check(k, s, vault).finally(() => {
      s.checking = undefined;
    }));
  }
  maintain(k: Key, vault: Vault) {
    const s = this.session(k);
    if (s.status.busy || !this.secret(k) || Date.now() < (s.until || 0)) return;
    s.checked = undefined;
    s.until = Date.now() + 60000;
    void this.account(k, vault).catch((e) => {
      s.checked = undefined;
      s.status.error = this.message(e);
    });
  }
  private message(e: unknown) {
    return e instanceof FeedError
      ? e.message
      : "Не удалось связаться с Twitch. Проверьте сеть и повторите попытку.";
  }
  start(k: Key, vault: Vault, changed: () => void, id?: string) {
    const s = this.session(k);
    if (s.status.busy) throw new FeedError("Дождитесь завершения запроса.");
    if (
      id !== undefined &&
      (!this.openBrowser || !/^[a-zA-Z0-9]{5,100}$/.test(id))
    )
      throw new FeedError("Проверьте публичный Client ID.");
    s.status.busy = id === undefined ? "loading" : "login";
    s.status.error = "";
    const run = async () => {
      if (id !== undefined) {
        const verifier = random();
        const code = await authorize(
          id,
          verifier,
          this.openBrowser!,
          s.controller.signal,
        );
        const a = await this.exchange(id, {
          grant_type: "authorization_code",
          code,
          redirect_uri: redirect,
          code_verifier: verifier,
        });
        const duration = await this.validate(a);
        if (!duration) throw new FeedError("Повторите вход через Twitch.");
        const sealed = await this.store(k, s, a, vault, this.secret(k));
        changed();
        this.db
          .prepare("INSERT OR REPLACE INTO twitch_settings VALUES(1,?)")
          .run(id);
        this.clientId = id;
        s.checked = sealed;
        s.until = Date.now() + duration;
        s.status.login = a.login;
        s.status.channels = undefined;
        s.status.busy = "loading";
      }
      const a = await this.account(k, vault);
      if (!a) throw new FeedError("Войдите через Twitch.");
      const channels = new Map<string, { login: string; name: string }>();
      const cursors = new Set<string>();
      const params = new URLSearchParams({ user_id: a.userId, first: "100" });
      for (;;) {
        s.controller.signal.throwIfAborted();
        const r = await this.request(
          "https://api.twitch.tv/helix/channels/followed?" + params,
          {
            headers: {
              Authorization: "Bearer " + a.token,
              "Client-Id": a.clientId,
            },
            signal: AbortSignal.any([
              s.controller.signal,
              AbortSignal.timeout(15000),
            ]),
          },
        );
        if (!r.ok) {
          if (r.status === 401) s.until = 0;
          throw new FeedError(
            "Не удалось загрузить подписки. Обновите список или повторите вход.",
          );
        }
        const page = await r.json();
        for (const c of page.data)
          channels.set(c.broadcaster_login, {
            login: c.broadcaster_login,
            name: c.broadcaster_name,
          });
        const cursor = page.pagination?.cursor;
        if (!cursor) break;
        if (cursors.has(cursor))
          throw new FeedError("Twitch повторил страницу. Обновите список.");
        cursors.add(cursor);
        params.set("after", cursor);
      }
      s.status.channels = [...channels.values()].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
    };
    return run()
      .catch((e) => {
        s.status.error = this.message(e);
      })
      .finally(() => {
        s.status.busy = undefined;
      });
  }
}
