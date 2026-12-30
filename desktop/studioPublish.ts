import type { Guild } from "discord.js";
import { randomUUID } from "node:crypto";
import { payload, variables } from "./studioPayload";
import { channel } from "./community";
import type { Scope } from "./history";
import type { Letter } from "../shared/studio";
import { expand, example } from "../shared/studioText";

export async function published(g: Guild, s: Scope, id: string) {
  const row = s.studio.get("sent", id);
  if (!row) throw Error("Сообщение отсутствует в истории конструктора.");
  const dest = channel(g, row.channel);
  if (!dest.permissionsFor(g.members.me!)?.has("ReadMessageHistory"))
    throw Error("Разрешите боту читать историю канала.");
  const msg = await dest.messages.fetch({
    message: id,
    force: true,
    cache: false,
  });
  if (msg.author.id !== g.client.user.id || msg.channelId !== row.channel)
    throw Error("Изменять можно только сообщения этого бота.");
  return msg;
}
export async function prepare(
  g: Guild,
  s: Scope,
  doc: Letter,
  ch: string,
  member = "",
  test = false,
) {
  const dest = channel(g, ch),
    rights = dest.permissionsFor(g.members.me!);
  if (member && !/^\d{16,22}$/.test(member))
    throw Error("Проверьте выбранного участника.");
  const m = member ? await g.members.fetch(member) : undefined;
  if (
    !test &&
    !m &&
    /\{(user|username|nickname|avatar|xp|level|voice_time)\}/.test(
      JSON.stringify(doc),
    )
  )
    throw Error("Для персональных переменных выберите участника.");
  const v = variables(g, s, ch, m);
  const context = test
    ? {
        ...example(g.name, g.memberCount, dest.name),
        ...(m ? v : { server: g.name, channel: v.channel }),
      }
    : v;
  const version = randomUUID();
  const body = payload(g, doc, context, version, test);
  if (body.files.length && !rights?.has("AttachFiles"))
    throw Error("Разрешите боту прикреплять файлы.");
  if (body.embeds.length && !rights?.has("EmbedLinks"))
    throw Error("Разрешите боту встраивать ссылки.");
  return { dest, body, version, snapshot: expand(doc, context) };
}
export async function publishLetter(
  g: Guild,
  s: Scope,
  doc: Letter,
  ch: string,
  name: string,
  member = "",
  edit = "",
  test = false,
) {
  const { dest, body, version, snapshot } = await prepare(
    g,
    s,
    doc,
    ch,
    member,
    test,
  );
  if (edit && s.studio.get("sent", edit)?.channel !== ch)
    throw Error("Для другого канала отправьте копию.");
  const msg = edit
    ? await (
        await published(g, s, edit)
      ).edit({ ...body, attachments: [], content: body.content ?? null })
    : await dest.send(body);
  if (!test)
    s.studio.put(
      "sent",
      msg.id,
      snapshot,
      name || doc.cards[0]?.title || doc.content || "Сообщение",
      ch,
      version,
    );
  return msg;
}
