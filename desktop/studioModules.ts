import type { Guild, GuildMember, PartialGuildMember } from "discord.js";
import type { Scope } from "./history";
import type { Target } from "../shared/studio";
import type { Vars } from "../shared/studioText";
import { payload, variables } from "./studioPayload";
import { post } from "./post";
import { attachments, checkFiles } from "./media";
import type { Layout } from "../shared/layout";
export function custom(
  g: Guild,
  s: Scope,
  target: Target,
  ch: string,
  content: string,
  m?: GuildMember | PartialGuildMember,
  extra: Vars = {},
) {
  const saved = s.studio?.get("binding", target);
  if (!saved) return;
  try {
    return payload(
      g,
      saved.doc,
      variables(g, s, ch, m, { content, ...extra }),
      "",
    );
  } catch {
    return undefined;
  }
}
export function styledPost(
  g: Guild,
  s: Scope,
  dest: Parameters<typeof post>[1],
  content: string,
  style: Layout = {},
  raw?: Uint8Array[],
  test = false,
) {
  const base = post(g, dest, content, style, test),
    files = attachments(raw);
  const body = custom(
    g,
    s,
    style.feed ?? "publication",
    dest.id,
    content,
    undefined,
    { url: style.url ?? "", image: style.image ?? "" },
  );
  if (body) {
    const text =
      (test ? "[Тест] " : style.role ? "<@&" + style.role + "> " : "") +
      (body.content ?? "");
    const combined = [...body.files, ...(files ?? [])];
    if (text.length <= 2000 && combined.length <= 10) {
      try {
        checkFiles([...body.files.map((f) => f.attachment), ...(raw ?? [])]);
        return {
          ...body,
          content: text || undefined,
          allowedMentions: base.allowedMentions,
          files: combined,
        };
      } catch {
        /* Keep original media if the template exceeds the limit. */
      }
    }
  }
  return { ...base, files };
}
