import { Api, TelegramClient, sessions, Logger } from "teleproto";
import type { Item } from "../shared/feeds";
import { FeedError, sourceName } from "./webFeeds";
export type TelegramAccess = {
  apiId: number;
  apiHash: string;
  session: string;
};
type Entry = {
  id: number;
  date: number;
  message?: string;
  groupedId?: unknown;
  noforwards?: boolean;
  photo?: unknown;
};
export function albums(
  channel: string,
  name: string,
  entries: Entry[],
): Item[] {
  const grouped = new Map<string, Item>();
  const skip = new Set<string>();
  for (const m of [...entries].sort((a, b) => a.id - b.id)) {
    const key = m.groupedId ? "album" + m.groupedId : String(m.id);
    if (m.noforwards) {
      skip.add(key);
      continue;
    }
    const item = grouped.get(key) ?? {
      id: key,
      title: "Публикация Telegram",
      author: name,
      text: "",
      time: m.date * 1000,
      url: "https://t.me/" + channel + "/" + m.id,
      images: [],
      photos: [] as number[],
    };
    if (m.message) item.text += (item.text ? "\n" : "") + m.message;
    if (m.photo) item.photos!.push(m.id);
    grouped.set(key, item);
  }
  return [...grouped.values()].filter((item) => !skip.has(item.id));
}
function connect(apiId: number, apiHash: string, session = "") {
  const state = new sessions.StringSession(session);
  const logger = new Logger("none" as ConstructorParameters<typeof Logger>[0]);
  const client = new TelegramClient(state, apiId, apiHash, {
    baseLogger: logger,
    connectionRetries: 1,
    requestRetries: 2,
    timeout: 10,
    autoReconnect: false,
    floodSleepThreshold: 0,
    deviceModel: "Discord Bot Manager",
  });
  return { state, client };
}
type Pending = ReturnType<typeof connect> & {
  apiId: number;
  apiHash: string;
  phoneNumber: string;
  phoneCodeHash: string;
  timer: NodeJS.Timeout;
  twoFactor: boolean;
};
export function publicChannel(entity: unknown) {
  if (
    entity instanceof Api.Channel &&
    entity.broadcast &&
    !entity.left &&
    !entity.noforwards &&
    entity.username &&
    /^[a-z][a-z0-9_]{3,31}$/i.test(entity.username)
  )
    return { login: entity.username.toLowerCase(), name: entity.title };
}
export class Telegram {
  private pending = new Map<string, Pending>();
  waiting(key: string) {
    return this.pending.has(key);
  }
  cancel(key: string) {
    const p = this.pending.get(key);
    if (p) {
      clearTimeout(p.timer);
      this.pending.delete(key);
      void p.client.destroy().catch(() => {});
    }
  }
  async begin(
    key: string,
    apiId: number,
    apiHash: string,
    phoneNumber: string,
  ) {
    if (
      !Number.isSafeInteger(apiId) ||
      apiId < 1 ||
      !/^\w{32}$/.test(apiHash) ||
      !/^\+\d{7,15}$/.test(phoneNumber)
    )
      throw new FeedError("Проверьте API ID, API Hash и номер с кодом страны.");
    this.cancel(key);
    const { state, client } = connect(apiId, apiHash);
    try {
      await client.connect();
      const r = await client.sendCode({ apiId, apiHash }, phoneNumber);
      if (r.emailRequired)
        throw new FeedError(
          "Telegram требует привязать почту. Завершите настройку аккаунта в Telegram.",
        );
      this.pending.set(key, {
        client,
        state,
        apiId,
        apiHash,
        phoneNumber,
        phoneCodeHash: r.phoneCodeHash,
        twoFactor: false,
        timer: setTimeout(() => this.cancel(key), 300000).unref(),
      });
    } catch (e) {
      await client.destroy().catch(() => {});
      throw e instanceof FeedError
        ? e
        : new FeedError(
            "Telegram не отправил код. Проверьте доступность и данные приложения.",
          );
    }
  }
  async finish(
    key: string,
    phoneCode: string,
    password: string,
  ): Promise<TelegramAccess> {
    const p = this.pending.get(key);
    if (!p) throw new FeedError("Запросите новый код.");
    const { client, apiId, apiHash, phoneNumber, phoneCodeHash } = p;
    if (!p.twoFactor) {
      try {
        await client.invoke(
          new Api.auth.SignIn({
            phoneNumber,
            phoneCodeHash,
            phoneCode: phoneCode.trim(),
          }),
        );
      } catch (e) {
        if (!String(e).includes("SESSION_PASSWORD_NEEDED"))
          throw new FeedError(
            "Telegram отклонил код. Проверьте срок действия.",
          );
        p.twoFactor = true;
      }
    }
    if (p.twoFactor) {
      if (!password)
        throw new FeedError(
          "Введите облачный пароль Telegram и подтвердите вход.",
        );
      try {
        await client.signInWithPassword(
          { apiId, apiHash },
          { password: async () => password, onError: async () => true },
        );
      } catch {
        throw new FeedError("Telegram отклонил пароль.");
      }
    }
    if (!(await client.checkAuthorization()))
      throw new FeedError("Не удалось подтвердить вход.");
    const session = p.state.save();
    this.cancel(key);
    return { apiId, apiHash, session };
  }
  private tail = Promise.resolve();
  private enqueue<T>(job: () => Promise<T>) {
    const result = this.tail.then(job);
    this.tail = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  subscriptions(access: TelegramAccess) {
    return this.enqueue(async () => {
      const { client } = connect(access.apiId, access.apiHash, access.session);
      const timer = setTimeout(
        () => void client.destroy().catch(() => {}),
        45000,
      ).unref();
      try {
        await client.connect();
        const list = [];
        for await (const dialog of client.iterDialogs({})) {
          const channel = publicChannel(dialog.entity);
          if (channel) list.push(channel);
        }
        return list;
      } catch {
        throw new FeedError(
          "Не удалось загрузить каналы. Проверьте сеть и вход в Telegram.",
        );
      } finally {
        clearTimeout(timer);
        await client.destroy().catch(() => {});
      }
    });
  }
  read(
    name: string,
    access: TelegramAccess,
    media: boolean,
    want: (id: string) => boolean,
    after: number,
  ) {
    return this.enqueue(() =>
      this.fetchChannel(name, access, media, want, after),
    );
  }
  private async fetchChannel(
    name: string,
    access: TelegramAccess,
    media: boolean,
    want: (id: string) => boolean,
    after: number,
  ) {
    const source = sourceName("telegram", name);
    if (!access?.session) throw new FeedError("Войдите в Telegram.");
    const { client } = connect(access.apiId, access.apiHash, access.session);
    const deadline = setTimeout(
      () => void client.destroy().catch(() => {}),
      45000,
    ).unref();
    try {
      await client.connect();
      const entity = await client.getEntity("@" + source);
      if (
        !(entity instanceof Api.Channel) ||
        !entity.broadcast ||
        !entity.username
      )
        throw new FeedError("Нужен публичный Telegram-канал.");
      if (entity.noforwards)
        throw new FeedError("В канале запрещена пересылка.");
      const entries = (await client.getMessages(entity, { limit: 100 })).filter(
        (m) => m instanceof Api.Message,
      );
      const items = albums(source, entity.title, entries);
      if (media) {
        let budget = 8 * 1024 * 1024;
        for (const item of [...items].reverse()) {
          if (!want(item.id) || item.time < after) continue;
          for (const id of item.photos ?? []) {
            if (budget <= 0 || (item.files?.length ?? 0) >= 10) break;
            const m = entries.find((x) => x.id === id);
            if (!m?.photo) continue;
            const buf = await client
              .downloadMedia(m, { thumb: -1 })
              .catch(() => undefined);
            if (
              Buffer.isBuffer(buf) &&
              buf.length <= budget &&
              buf[0] === 255 &&
              buf[1] === 216 &&
              buf[2] === 255
            ) {
              (item.files ??= []).push(buf);
              budget -= buf.length;
            }
          }
        }
      }
      return items;
    } finally {
      clearTimeout(deadline);
      await client.destroy().catch(() => {});
    }
  }
}
