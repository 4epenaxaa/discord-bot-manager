import { createCanvas, loadImage } from "@napi-rs/canvas";
import { fetchAvatar } from "./card";
import type { Design } from "../shared/people";
import { checkDesign, substitute } from "../shared/banner";
export async function renderBanner(
  d: Design,
  v: Record<string, string>,
  url: string,
) {
  checkDesign(d);
  const canvas = createCanvas(d.width, d.height),
    ctx = canvas.getContext("2d");
  const gradient = ctx.createLinearGradient(0, 0, d.width, d.height);
  gradient.addColorStop(0, d.from);
  gradient.addColorStop(1, d.to);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, d.width, d.height);
  const decode = (src: string) =>
    loadImage(Buffer.from(src.split(",")[1], "base64"));
  if (d.background)
    ctx.drawImage(await decode(d.background), 0, 0, d.width, d.height);
  ctx.fillStyle = "rgba(0,0,0," + d.shade / 100 + ")";
  ctx.fillRect(0, 0, d.width, d.height);
  const avatar =
    d.layers.some((l) => l.kind === "avatar") && url
      ? await fetchAvatar(url)
      : undefined;
  for (const l of d.layers) {
    ctx.save();
    ctx.globalAlpha = l.opacity / 100;
    ctx.fillStyle = l.color;
    ctx.strokeStyle = l.kind === "text" ? "#111111" : l.color;
    ctx.lineWidth = l.stroke || 1;
    if (l.shadow) {
      ctx.shadowBlur = 8;
      ctx.shadowColor = "#000000";
      ctx.shadowOffsetY = 3;
    }
    const { x, y, size } = l;
    if (l.kind === "text") {
      ctx.font = "bold " + size + "px " + l.font;
      ctx.textBaseline = "top";
      const str = substitute(l.value, v);
      if (l.stroke) ctx.strokeText(str, x, y);
      ctx.fillText(str, x, y);
    } else {
      ctx.beginPath();
      if (l.round)
        ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
      else ctx.rect(x, y, size, size);
      ctx.fill();
      if (l.stroke) ctx.stroke();
      ctx.clip();
      const image =
        l.kind === "avatar"
          ? avatar && (await loadImage(avatar))
          : l.value && (await decode(l.value));
      if (image) ctx.drawImage(image, x, y, size, size);
    }
    ctx.restore();
  }
  return canvas.toBuffer("image/png");
}
