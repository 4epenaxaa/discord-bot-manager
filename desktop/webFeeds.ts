import { youtubeSource, channelId } from "./youtube";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import type { Item, Provider } from "../shared/feeds";
import { https } from "../shared/layout";
import { FeedError } from "./feedError";
export { FeedError };
export type Access = { kind?: "user"; token: string; clientId?: string };
export function sourceName(provider: Provider, input: string) {
  if (provider === "youtube") return youtubeSource(input);
  let source = input.trim();
  if (
    /^(?:www\.)?(?:youtube\.com|vk\.com|vk\.ru|twitch\.tv|t\.me)\//i.test(
      source,
    )
  )
    source = "https://" + source;
  const hosts = {
    youtube: ["youtube.com"],
    vk: ["vk.com", "vk.ru"],
    twitch: ["twitch.tv"],
    telegram: ["t.me"],
  };
  if (/^https?:/i.test(source)) {
    const url = new URL(source);
    if (!hosts[provider]?.includes(url.hostname.replace(/^www\./, "")))
      throw new FeedError("Проверьте ссылку на источник.");
    source = url.pathname.replace(/^\/(channel\/)?/, "").replace(/\/$/, "");
  }
  source = source.replace(/^@/, "");
  const patterns = {
    youtube: /^UC[\w-]{22}$/,
    twitch: /^\w{1,25}$/,
    vk: /^[a-z0-9._-]{1,100}$/i,
    telegram: /^[a-z][a-z0-9_]{3,31}$/i,
  };
  if (!Object.hasOwn(patterns, provider) || !patterns[provider].test(source))
    throw new FeedError("Неверное имя канала или сообщества.");
  return source.toLowerCase();
}
async function request(fetcher: typeof fetch, url: string, init?: RequestInit) {
  const r = await fetcher(url, {
    ...init,
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!r.ok)
    throw new FeedError(
      r.status === 429
        ? "Лимит запросов. Повторим позже."
        : "Источник вернул HTTP " +
            r.status +
            ". Проверьте канал и авторизацию.",
    );
  const reader = r.body?.getReader();
  if (!reader) throw new FeedError("Источник вернул пустой ответ.");
  const parts: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.length;
    if (total > 5000000) {
      await reader.cancel();
      throw new FeedError("Слишком большой ответ источника.");
    }
    parts.push(chunk.value);
  }
  return Buffer.concat(parts).toString();
}
function images(list: unknown[]): string[] {
  return list
    .filter((x): x is string => typeof x === "string" && https(x))
    .slice(0, 10);
}
function clean(s: unknown) {
  return typeof s === "string" ? s.trim() : "";
}
export function parseYoutube(xml: string, source: string): Item[] {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw new FeedError("Неверная лента YouTube.");
  const feed = new XMLParser({
    parseTagValue: false,
    ignoreAttributes: false,
    processEntities: false,
  }).parse(xml).feed;
  if (!feed || ![source, source.slice(2)].includes(feed["yt:channelId"]))
    throw new FeedError("Канал YouTube не найден.");
  const text = (s: unknown) =>
    clean(s).replace(
      /&(amp|quot|apos|lt|gt);/g,
      (x) =>
        ({
          "&amp;": "&",
          "&quot;": '"',
          "&apos;": "'",
          "&lt;": "<",
          "&gt;": ">",
        })[x] ?? x,
    );
  return [feed.entry ?? []].flat().map((entry) => {
    const id = entry["yt:videoId"];
    if (!/^[\w-]{11}$/.test(id))
      throw new FeedError("Не удалось прочитать ID видео.");
    return {
      id,
      title: text(entry.title),
      author: text(entry.author?.name) || source,
      text: text(entry["media:group"]?.["media:description"]),
      images: ["https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"],
      url: "https://www.youtube.com/watch?v=" + id,
      time: Date.parse(entry.published) || 0,
    };
  });
}
type Photo = { sizes?: { width: number; url: string }[] };
type Wall = {
  id: number;
  owner_id: number;
  date: number;
  text: string;
  is_pinned?: number;
  attachments?: {
    photo?: Photo;
    video?: { image?: { width: number; url: string }[] };
  }[];
};
export class WebFeeds {
  private tokens = new Map<
    string,
    { secret: string; value: string; expires: number }
  >();
  constructor(private fetcher: typeof fetch = fetch) {}
  clear() {
    this.tokens.clear();
  }
  async groups(token: string) {
    const list = [];
    let offset = 0;
    for (;;) {
      const body = new URLSearchParams({
        v: "5.199",
        access_token: token,
        extended: "1",
        count: "500",
        offset: String(offset),
      });
      const { response } = JSON.parse(
        await request(this.fetcher, "https://api.vk.com/method/groups.get", {
          method: "POST",
          body,
        }),
      );
      if (
        !Array.isArray(response?.items) ||
        !Number.isSafeInteger(response.count)
      )
        throw new FeedError(
          "Не удалось получить сообщества ВК. Нужен пользовательский токен с доступом к groups.get. Можно ввести ссылку вручную.",
        );
      for (const g of response.items) {
        if (
          !g.name ||
          !g.screen_name ||
          g.deactivated ||
          g.is_closed !== 0 ||
          !/^[a-z0-9._-]{1,100}$/i.test(g.screen_name)
        )
          continue;
        list.push({
          name: String(g.name),
          login: String(g.screen_name).toLowerCase(),
        });
      }
      offset += response.items.length;
      if (!response.items.length || offset >= response.count) return list;
      if (offset >= 10000)
        throw new FeedError("Слишком много сообществ. Введите ссылку вручную.");
    }
  }
  private async twitchToken(id: string, secret: string) {
    const old = this.tokens.get(id);
    if (old?.secret === secret && old.expires > Date.now()) return old.value;
    const body = new URLSearchParams({
      client_id: id,
      client_secret: secret,
      grant_type: "client_credentials",
    });
    const auth = JSON.parse(
      await request(this.fetcher, "https://id.twitch.tv/oauth2/token", {
        method: "POST",
        body,
      }),
    );
    if (!auth.access_token) throw new FeedError("Проверьте ключи Twitch.");
    this.tokens.set(id, {
      secret,
      value: auth.access_token,
      expires: Date.now() + 1000 * (auth.expires_in - 120),
    });
    return String(auth.access_token);
  }
  async resolveYoutube(input: string) {
    const source = youtubeSource(input);
    if (!source.startsWith("@")) return source;
    try {
      return channelId(
        await request(
          this.fetcher,
          "https://www.youtube.com/@" + encodeURIComponent(source.slice(1)),
        ),
      );
    } catch (e) {
      if (e instanceof FeedError) throw e;
      throw new FeedError(
        "Не удалось открыть страницу YouTube. Проверьте сеть или укажите ID канала UC…",
      );
    }
  }
  async read(
    provider: Exclude<Provider, "telegram">,
    source: string,
    access?: Access,
  ): Promise<Item[]> {
    source = sourceName(provider, source);
    if (provider === "youtube") {
      source = await this.resolveYoutube(source);
      return parseYoutube(
        await request(
          this.fetcher,
          "https://www.youtube.com/feeds/videos.xml?channel_id=" + source,
        ),
        source,
      );
    }
    if (!access?.token)
      throw new FeedError("Сначала подключите аккаунт источника.");
    if (provider === "twitch") {
      const id = access.clientId!;
      const token =
        access.kind === "user"
          ? access.token
          : await this.twitchToken(id, access.token);
      const query = async (path: string) => {
        const response = JSON.parse(
          await request(this.fetcher, "https://api.twitch.tv/helix/" + path, {
            headers: { "Client-Id": id, Authorization: "Bearer " + token },
          }),
        );
        if (!Array.isArray(response.data))
          throw new FeedError("Неверный ответ Twitch.");
        return response.data[0];
      };
      const live = await query("streams?user_login=" + source);
      if (!live) {
        if (!(await query("users?login=" + source)))
          throw new FeedError("Канал Twitch не найден.");
        return [];
      }
      return [
        {
          id: String(live.id),
          title: clean(live.title),
          author: clean(live.user_name),
          text: clean(live.game_name),
          time: Date.parse(live.started_at) || 0,
          url: "https://www.twitch.tv/" + source,
          images: images([
            clean(live.thumbnail_url)
              .replace("{width}", "1280")
              .replace("{height}", "720"),
          ]),
        },
      ];
    }
    const body = new URLSearchParams({
      domain: source,
      filter: "owner",
      count: "50",
      v: "5.199",
      access_token: access.token,
    });
    const response = JSON.parse(
      await request(this.fetcher, "https://api.vk.com/method/wall.get", {
        method: "POST",
        body,
      }),
    );
    if (!Array.isArray(response.response?.items))
      throw new FeedError(
        "ВК отклонил запрос. Проверьте токен и доступ к стене.",
      );
    return (response.response.items as Wall[]).map((p) => ({
      id: p.owner_id + "_" + p.id,
      author: source,
      title: "Новая запись",
      text: clean(p.text),
      time: p.date * 1000,
      url: "https://vk.com/wall" + p.owner_id + "_" + p.id,
      images: images(
        (p.attachments ?? []).map(
          (a) =>
            [...(a.photo?.sizes ?? a.video?.image ?? [])].sort(
              (a, b) => b.width - a.width,
            )[0]?.url,
        ),
      ),
    }));
  }
}
