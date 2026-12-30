import type {
  Guild,
  GuildMember,
  PartialGuildMember,
  APIEmbed,
} from "discord.js";
import { progress, formatVoiceTime } from "../shared/ranking";
import { expand, validateLetter, type Vars } from "../shared/studioText";
import type { Letter } from "../shared/studio";
import type { Scope } from "./history";
import { extension, checkFiles } from "./media";
import { components } from "./studioControls";
export function variables(
  g: Guild,
  s: Scope,
  channel: string,
  m?: GuildMember | PartialGuildMember,
  extra: Vars = {},
): Vars {
  const now = new Date(),
    xp = m ? (s.scores.get(m.id)?.xp ?? 0) : 0;
  return {
    server: g.name,
    server_icon: g.iconURL?.() ?? "",
    members: String(g.memberCount),
    channel: channel ? "<#" + channel + ">" : "",
    date: now.toLocaleDateString("ru"),
    time: now.toLocaleTimeString("ru"),
    user: m ? "<@" + m.id + ">" : "",
    username: m?.user?.username ?? "",
    nickname: m?.displayName ?? "",
    avatar: m?.displayAvatarURL?.() ?? "",
    level: m ? String(progress(xp, s.modules().ranking).level) : "",
    xp: String(xp),
    voice_time: m ? formatVoiceTime(s.voiceTime.total(m.id)) : "",
    ...extra,
  };
}
export function payload(
  g: Guild,
  doc: Letter,
  v: Vars,
  version: string,
  test = false,
) {
  const d = expand(doc, v);
  validateLetter(d);
  const files: { name: string; attachment: Buffer }[] = [];
  function file(src: string) {
    const m = /^data:image\/(png|jpeg|gif);base64,([a-zA-Z0-9+/]+=*)$/.exec(
      src,
    );
    if (!m) throw Error("Некорректное изображение.");
    const attachment = Buffer.from(m[2], "base64"),
      ext = extension(attachment);
    if (ext !== (m[1] === "jpeg" ? "jpg" : m[1]))
      throw Error("Формат изображения не совпадает.");
    const name = "studio-" + files.length + "." + ext;
    files.push({ name, attachment });
    return "attachment://" + name;
  }
  for (const src of d.attachments) file(src);
  const image = (s: string) =>
    s.startsWith("data:") ? file(s) : s || undefined;
  const embeds: APIEmbed[] = d.cards.map((c) => ({
    color: parseInt(c.color.slice(1), 16),
    title: c.title || undefined,
    url: c.url || undefined,
    description: c.description || undefined,
    author: c.author
      ? {
          name: c.author,
          url: c.authorUrl || undefined,
          icon_url: image(c.icon),
        }
      : undefined,
    footer: c.footer
      ? { text: c.footer, icon_url: image(c.footerIcon) }
      : undefined,
    fields: c.fields.map(({ name, value, inline }) => ({
      name,
      value,
      inline,
    })),
    thumbnail: c.thumbnail ? { url: image(c.thumbnail)! } : undefined,
    image: c.image ? { url: image(c.image)! } : undefined,
    timestamp: c.timestamp
      ? (c.timestamp === "now"
          ? new Date()
          : new Date(c.timestamp)
        ).toISOString()
      : undefined,
  }));
  checkFiles(files.map((f) => f.attachment));
  return {
    content: d.content || undefined,
    embeds,
    components: components(g, d.controls, version, test),
    files,
    allowedMentions: { parse: [] as never[] },
  };
}
