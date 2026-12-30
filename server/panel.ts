import { createServer, type Socket } from "node:net";
import { chmodSync, rmSync } from "node:fs";
import type { Command, Status } from "../shared/bot";

const allowed = new Set([
  "status",
  "directory",
  "people",
  "access",
  "studio",
  "stats",
  "journal",
  "memberAction",
  "memberInfo",
  "shield",
  "music",
  "schedule",
  "ranking",
  "xp",
  "community",
  "publish",
  "rules",
  "importAudit",
  "moderation",
  "profile",
]);
const limit = 48 * 1024 * 1024;

export async function openPanel(
  path: string,
  bot: string,
  execute: (cmd: Command) => Promise<Status>,
) {
  const clients = new Set<Socket>();
  const server = createServer((socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
    socket.on("error", () => socket.destroy());
    socket.setTimeout(90000, () => socket.destroy());
    const parts: Buffer[] = [];
    let size = 0;
    let handled = false;
    socket.on("data", async (buf: Buffer) => {
      if (handled) return;
      size += buf.length;
      if (size > limit) socket.destroy();
      else parts.push(buf);
      if (buf.at(-1) !== 10) return;
      handled = true;
      if (socket.destroyed || size > limit) return;
      try {
        const { id, command } = JSON.parse(Buffer.concat(parts).toString());
        if (id !== bot || !bot) throw Error("На VPS работает другой бот.");
        if (!allowed.has(command?.type))
          throw Error("Команда недоступна через панель VPS.");
        if (command.type === "music" && command.music?.action === "file")
          throw Error(
            "Файлы с ПК недоступны на VPS. Используйте поиск или ссылку.",
          );
        const result = await execute({ ...command, project: 1 });
        const data = JSON.stringify({
          result: { ...result, media: undefined },
          media: result.media && Buffer.from(result.media).toString("base64"),
        });
        if (Buffer.byteLength(data) > limit)
          throw Error("Ответ VPS слишком большой. Сузьте выборку.");
        socket.end(data);
      } catch (e) {
        socket.end(
          JSON.stringify({
            error:
              e instanceof Error
                ? e.message.slice(0, 512)
                : "Ошибка команды VPS.",
          }),
        );
      }
    });
  });
  server.maxConnections = 12;
  if (process.platform !== "win32") rmSync(path, { force: true });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(path, () => resolve());
  });
  if (process.platform !== "win32") chmodSync(path, 0o600);
  return () => {
    server.close();
    for (const socket of clients) socket.destroy();
  };
}
