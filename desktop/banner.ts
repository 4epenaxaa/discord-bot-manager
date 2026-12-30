import type { Attachment } from "discord.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";

const limit = 4 * 1024 * 1024;
export async function banner(file: Attachment) {
  const url = new URL(file.url);
  if (
    url.origin !== "https://cdn.discordapp.com" ||
    !/^\/(ephemeral-)?attachments\//.test(url.pathname) ||
    !file.width ||
    !file.height ||
    file.width * file.height > 16000000 ||
    file.size > limit ||
    !["image/png", "image/jpeg"].includes(file.contentType ?? "")
  )
    throw Error("Прикрепите PNG или JPEG до 4 МБ и 16 мегапикселей.");
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok || !response.body)
    throw Error("Не удалось получить вложение Discord.");
  const reader = response.body.getReader();
  const bytes = Buffer.alloc(file.size);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > bytes.length) {
      await reader.cancel();
      throw Error("Слишком большой файл.");
    }
    bytes.set(value, offset);
    offset += value.length;
  }
  if (offset !== file.size) throw Error("Вложение получено не полностью.");
  return resizeBanner(bytes);
}
export async function resizeBanner(data: Buffer) {
  if (
    !data.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
    !data.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))
  )
    throw Error("Неверный формат изображения.");
  const image = await loadImage(data);
  const canvas = createCanvas(900, 300);
  const ctx = canvas.getContext("2d");
  const scale = Math.max(900 / image.width, 300 / image.height);
  const w = image.width * scale,
    h = image.height * scale;
  ctx.drawImage(image, (900 - w) / 2, (300 - h) / 2, w, h);
  return canvas.toBuffer("image/jpeg", 85).toString("base64");
}
