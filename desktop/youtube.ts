import { FeedError } from "./feedError";
export function youtubeSource(input: string) {
  let source = input.trim();
  if (/^(?:(?:www|m)\.)?youtube\.com\//i.test(source))
    source = "https://" + source;
  if (/^https?:/i.test(source)) {
    try {
      const u = new URL(source);
      if (
        !["youtube.com", "www.youtube.com", "m.youtube.com"].includes(
          u.hostname,
        ) ||
        u.username ||
        u.password ||
        u.port
      )
        throw Error();
      const parts = u.pathname.split("/").slice(1);
      if (parts.at(-1) === "") parts.pop();
      if (
        [
          "videos",
          "shorts",
          "streams",
          "featured",
          "playlists",
          "community",
          "about",
        ].includes(parts.at(-1) ?? "")
      )
        parts.pop();
      if (
        parts.length === 2 &&
        parts[0] === "channel" &&
        /^UC[\w-]{22}$/.test(parts[1])
      )
        return parts[1];
      if (parts.length !== 1) throw Error();
      source = decodeURIComponent(parts[0]);
    } catch {
      throw new FeedError(
        "Вставьте ссылку на канал YouTube, например youtube.com/@kuplinovplay.",
      );
    }
  }
  if (
    /^UC[\w-]{22}$/.test(source) ||
    /^@[\p{L}\p{M}\p{N}_.·-]{1,60}$/u.test(source)
  )
    return source;
  throw new FeedError(
    "Укажите ссылку YouTube с @именем, само @имя или ID канала UC…",
  );
}
export function channelId(html: string) {
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
  for (const [tag] of markup.matchAll(/<link\b[^>]*>/gi)) {
    const href = tag.match(/\shref=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    if (/\srel=["']canonical["']/i.test(tag)) {
      const id = href.match(
        /^https:\/\/(?:www\.)?youtube\.com\/channel\/(UC[\w-]{22})\/?$/,
      )?.[1];
      if (id) return id;
    }
    if (/\stype=["']application\/rss\+xml["']/i.test(tag)) {
      const id = href.match(
        /^https:\/\/(?:www\.)?youtube\.com\/feeds\/videos\.xml\?channel_id=(UC[\w-]{22})$/,
      )?.[1];
      if (id) return id;
    }
  }
  throw new FeedError(
    "YouTube не указал ID на странице канала. Вставьте ID вида UC…",
  );
}
