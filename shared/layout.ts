export type Layout = {
  feed?: "telegram" | "youtube";
  studioId?: string;
  role?: string;
  embed?: boolean;
  title?: string;
  color?: string;
  image?: string;
  url?: string;
  more?: string[];
};
export function https(value: string) {
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      value.length <= 2048
    );
  } catch {
    return false;
  }
}
export function layout(data: Layout = {}): Layout {
  const {
    role = "",
    embed = false,
    title = "",
    color = "#9785ff",
    image = "",
    url = "",
    more = [],
  } = data;
  if (
    typeof role !== "string" ||
    (role && !/^\d{16,22}$/.test(role)) ||
    typeof embed !== "boolean" ||
    typeof title !== "string" ||
    title.length > 256 ||
    typeof color !== "string" ||
    !/^#[0-9a-f]{6}$/i.test(color) ||
    !Array.isArray(more) ||
    more.length > 9 ||
    [image, url, ...more].some((x) => typeof x !== "string" || (x && !https(x)))
  )
    throw Error("Проверьте роль, заголовок, цвет и HTTPS-ссылки.");
  return {
    ...(data.feed === "telegram" || data.feed === "youtube"
      ? { feed: data.feed }
      : {}),
    ...(data.studioId && /^[a-f0-9-]{36}$/.test(data.studioId)
      ? { studioId: data.studioId }
      : {}),
    role,
    embed,
    title,
    color,
    image,
    url,
    more,
  };
}
export function message(content: string, value?: Layout, test = false) {
  const { role, embed, title, color, image, url, more } = layout(value);
  const mention = role && !test ? "<@&" + role + "> " : "";
  const prefix = test ? "[Тест] " : mention;
  const images = [image, ...(more ?? [])].filter((s): s is string => !!s);
  const embeds = images.map((x) => ({ image: { url: x } }));
  const first = embed
    ? [
        {
          description: content,
          title: title || undefined,
          color: parseInt(color!.slice(1), 16),
          url: url || undefined,
          ...embeds.shift(),
        },
      ]
    : [];
  const text = prefix + (embed ? "" : content);
  if (!content.trim() || text.length > 2000 || content.length > 2000)
    throw Error("Проверьте длину текста с учётом упоминания роли.");
  return {
    content: text || undefined,
    embeds: [...first, ...embeds],
    allowedMentions: {
      parse: [] as never[],
      roles: role && !test ? [role] : [],
    },
  };
}
