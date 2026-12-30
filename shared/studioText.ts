import { https } from "./layout";
import { checkShape, type Letter, type Target } from "./studio";
export type Vars = Record<string, string>;
export function keys(t: Target) {
  const person = [
    "post",
    "welcome",
    "farewell",
    "level",
    "moderation",
    "auto",
  ].includes(t);
  return [
    "server",
    "server_icon",
    "members",
    "date",
    "time",
    "channel",
    ...(person
      ? ["user", "username", "nickname", "avatar", "level", "xp", "voice_time"]
      : []),
    ...(t.startsWith("deny")
      ? [
          "command",
          "cooldown",
          "required_level",
          "required_role",
          "allowed_channels",
          "missing_permissions",
        ]
      : []),
    ...(["welcome", "farewell"].includes(t)
      ? [
          "member_number",
          "account_age",
          "joined_at",
          "server_time",
          "inviter",
          "invite_code",
          "invite_uses",
          "messages",
          "boost_count",
        ]
      : []),
    ...(t === "post" ? [] : ["content"]),
    ...(["telegram", "youtube"].includes(t) ? ["url", "image"] : []),
    ...(["moderation", "auto"].includes(t) ? ["reason", "action"] : []),
  ].map((k) => "{" + k + "}");
}
export function expand(d: Letter, v: Vars): Letter {
  const text = (s: string) =>
    s.replace(/\{([a-z_]+)\}/g, (token, k) =>
      Object.hasOwn(v, k) ? v[k] : token,
    );
  return {
    ...d,
    content: text(d.content),
    cards: d.cards.map((c) => ({
      ...c,
      title: text(c.title),
      url: text(c.url),
      description: text(c.description),
      author: text(c.author),
      authorUrl: text(c.authorUrl),
      icon: text(c.icon),
      thumbnail: text(c.thumbnail),
      image: text(c.image),
      footer: text(c.footer),
      footerIcon: text(c.footerIcon),
      fields: c.fields.map((f) => ({
        ...f,
        name: text(f.name),
        value: text(f.value),
      })),
    })),
    controls: d.controls.map((b) => ({
      ...b,
      label: text(b.label),
      value: ["private", "info", "link"].includes(b.kind)
        ? text(b.value)
        : b.value,
    })),
  };
}
export function count(d: Letter) {
  return d.cards.reduce(
    (s, c) =>
      s +
      c.title.length +
      c.description.length +
      c.author.length +
      c.footer.length +
      c.fields.reduce((n, f) => n + f.name.length + f.value.length, 0),
    0,
  );
}
export function validateLetter(d: Letter) {
  checkShape(d);
  if (!d.content.trim() && !d.cards.length && !d.attachments.length)
    throw Error("Добавьте текст, Embed или файл.");
  if (d.content.length > 2000 || count(d) > 6000)
    throw Error("До 2000 символов в сообщении и 6000 во всех Embed.");
  for (const [i, c] of d.cards.entries()) {
    const fail = (s: string) => {
      throw Error("Embed " + (i + 1) + " · " + s);
    };
    if (
      ![c.author, c.footer, c.title, c.description, c.image, c.thumbnail].some(
        (x) => x.trim(),
      ) &&
      !c.fields.length
    )
      fail("пустая карточка.");
    if (
      c.title.length > 256 ||
      c.description.length > 4096 ||
      c.author.length > 256 ||
      c.footer.length > 2048 ||
      !/^#[0-9a-f]{6}$/i.test(c.color)
    )
      fail("проверьте длину текста и HEX.");
    if (
      c.timestamp &&
      c.timestamp !== "now" &&
      !Number.isFinite(Date.parse(c.timestamp))
    )
      fail("неверная дата.");
    if (
      c.fields.some(
        (f) =>
          !f.name.trim() ||
          !f.value.trim() ||
          f.name.length > 256 ||
          f.value.length > 1024,
      )
    )
      fail("заполните поля, до 256 и 1024 символов.");
    if (
      ((c.icon || c.authorUrl) && !c.author.trim()) ||
      (c.footerIcon && !c.footer.trim()) ||
      (c.url && !c.title.trim())
    )
      fail("добавьте текст к иконке или ссылке.");
    if (
      [c.url, c.authorUrl].some((s) => s && !https(s)) ||
      [c.icon, c.footerIcon, c.thumbnail, c.image].some(
        (s) => s && !https(s) && !/^data:image\/(png|jpeg|gif);base64,/.test(s),
      )
    )
      fail("проверьте HTTPS-ссылки и изображения.");
  }
}
export function example(
  server: string,
  members: number,
  channel: string,
): Vars {
  const now = new Date();
  return {
    server,
    members: String(members),
    channel: "#" + (channel || "общий").replace(/^#/, ""),
    date: now.toLocaleDateString("ru"),
    time: now.toLocaleTimeString("ru"),
    username: "Alex",
    nickname: "Алексей",
    user: "@Алексей",
    level: "12",
    xp: "7800",
    voice_time: "4 ч 18 мин",
    content: "Пример текста события",
    command: "/music play",
    cooldown: "15",
    required_level: "3",
    required_role: "DJ",
    allowed_channels: "#музыка",
    missing_permissions: "Управление сообщениями",
    member_number: "152",
    account_age: "365 д.",
    joined_at: "01.01.2026",
    server_time: "14 д.",
    inviter: "Алиса",
    invite_code: "abc",
    invite_uses: "7",
    messages: "104",
    boost_count: "3",
    action: "Предупреждение",
    reason: "Нарушение правил",
    url: "https://example.com",
    image: "",
    avatar: "",
    server_icon: "",
  };
}
