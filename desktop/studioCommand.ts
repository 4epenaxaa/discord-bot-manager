import { payload } from "./studioPayload";
import { targets } from "../shared/studio";
import { example } from "../shared/studioText";
import { channel } from "./community";
import { prepare, published, publishLetter } from "./studioPublish";
import type { Guild } from "discord.js";
import { randomUUID } from "node:crypto";
import { checkShape, type StudioPage, type StudioTask } from "../shared/studio";
import type { Scope } from "./history";
import type { Publications } from "./publications";
export async function studioCommand(
  g: Guild,
  s: Scope,
  t: StudioTask,
  queue: Publications,
  project: number,
) {
  const store = s.studio;
  let result = "",
    doc: StudioPage["doc"];
  if ("kind" in t) {
    const found = store.get(t.kind, t.id);
    if (!found) throw Error("Запись не найдена.");
    if (t.op === "load") doc = found.doc;
    else if (t.op === "remove" && t.kind === "sent") {
      const msg = await published(g, s, t.id);
      await msg.delete();
      store.remove("sent", t.id);
      result = "Сообщение удалено.";
    } else if (t.op === "favorite" && t.kind === "template")
      store.favorite(t.kind, t.id);
    else if (t.op === "remove" && t.kind !== "sent") {
      store.remove(t.kind, t.id);
      result = "Удалено.";
    } else throw Error("Действие недоступно.");
  } else if ("doc" in t) {
    checkShape(t.doc);
    if (t.op === "schedule") {
      if (!t.plan || t.target !== "post")
        throw Error("Укажите расписание сообщения.");
      await prepare(g, s, t.doc, t.channel, t.member);
      const id = randomUUID();
      store.put("scheduled", id, t.doc, t.name, t.channel, t.member);
      try {
        queue.add(project, g.client.user.id, g.id, {
          due: t.plan.due,
          period: t.plan.period,
          zone: t.plan.zone,
          channel: t.channel,
          content:
            "Конструктор · " +
            (
              t.name ||
              t.doc.cards[0]?.title ||
              t.doc.content ||
              "Сообщение"
            ).slice(0, 100),
          layout: { studioId: id },
        });
      } catch (err) {
        store.remove("scheduled", id);
        throw err;
      }
      result = "Добавлено в очередь публикаций.";
    } else if (t.op === "bind") {
      if (
        !Object.hasOwn(targets, t.target) ||
        t.target === "post" ||
        t.doc.controls.some((c) => c.kind !== "link" || t.target === "roles")
      )
        throw Error(
          "Для событий доступны только ссылки. Кнопки панели ролей задаются в модуле.",
        );
      payload(g, t.doc, example(g.name, g.memberCount, t.channel), "", true);
      if (t.target === "level") channel(g, t.channel);
      store.put("binding", t.target, t.doc, targets[t.target], t.channel);
      result = "Оформление сохранено · " + targets[t.target];
    } else if (t.op === "draft" || t.op === "asset" || t.op === "template") {
      const id = t.op === "draft" ? "last" : t.id || randomUUID();
      if (t.op !== "draft" && !t.name.trim()) throw Error("Введите название.");
      store.put(t.op, id, t.doc, t.name, t.channel, t.folder);
      result =
        t.op === "draft" ? "Черновик сохранён." : "Сохранено в библиотеке.";
    } else if (t.op === "send" || t.op === "test" || t.op === "edit") {
      if (t.op === "edit" && !t.id) throw Error("Выберите сообщение.");
      await publishLetter(
        g,
        s,
        t.doc,
        t.channel,
        t.name,
        t.member,
        t.op === "edit" ? t.id : "",
        t.op === "test",
      );
      result =
        t.op === "edit"
          ? "Сообщение обновлено."
          : t.op === "test"
            ? "Тест отправлен, действия отключены."
            : "Сообщение опубликовано.";
    } else throw Error("Выберите действие.");
  }
  const studio: StudioPage = {
    entries: store.list(),
    doc,
    emojis: g.emojis.cache.map((x) => x.toString()),
  };
  return { studio, result };
}
