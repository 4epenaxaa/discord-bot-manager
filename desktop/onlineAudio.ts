import { SourceError } from "./sourceError";
export function serviceLink(url: URL) {
  const host = url.hostname.replace(/^(www|m)\./, "");
  if (
    [
      "youtube.com",
      "youtu.be",
      "music.youtube.com",
      "youtube-nocookie.com",
    ].includes(host)
  ) {
    const id =
      host === "youtu.be"
        ? url.pathname.slice(1)
        : url.pathname === "/watch"
          ? url.searchParams.get("v")
          : url.pathname.match(
              /^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/,
            )?.[1];
    if (!id || !/^[-\w]{11}$/.test(id))
      throw new SourceError("Нужна ссылка на одно видео YouTube.");
    return {
      source: "youtube" as const,
      id,
      title: "YouTube · " + id,
      url: "https://www.youtube.com/watch?v=" + id,
    };
  }
}

export function youtubeSearch(input: string) {
  const query = input.trim();
  if (
    !query ||
    query.length > 200 ||
    /[\x00-\x1f\x7f]|:\/\/|\\|^(\/|\w+:\S|www\.|[\w.-]+\.[a-z]{2,}(?:\/|$))/i.test(
      query,
    )
  )
    throw new SourceError(
      "Введите название видео до 200 символов или ссылку YouTube.",
    );
  return {
    source: "youtube" as const,
    query,
    title: "Поиск · " + query.slice(0, 90),
    url: query,
  };
}
export type Link =
  | NonNullable<ReturnType<typeof serviceLink>>
  | ReturnType<typeof youtubeSearch>;
