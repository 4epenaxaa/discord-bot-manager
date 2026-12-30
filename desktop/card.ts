import { createCanvas, loadImage } from "@napi-rs/canvas";
import { progress, type Ranking, type Score } from "../shared/ranking";
export async function fetchAvatar(url: string) {
  try {
    if (new URL(url).origin !== "https://cdn.discordapp.com") return;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(3500),
      redirect: "error",
    });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
  } catch {
    return undefined;
  }
}
export async function card(
  score: Score,
  place: number,
  config: Ranking,
  image?: string,
  avatar?: Buffer,
) {
  const canvas = createCanvas(900, 300);
  const ctx = canvas.getContext("2d");
  const { current, level, needed } = progress(score.xp, config);
  ctx.fillStyle = config.background;
  ctx.fillRect(0, 0, 900, 300);
  if (image) {
    const photo = await loadImage(Buffer.from(image, "base64"));
    ctx.drawImage(photo, 0, 0, 900, 300);
  } else {
    ctx.fillStyle = config.accent + "44";
    for (const [x, y, r] of [
      [830, 20, 190],
      [810, 50, 128],
      [90, 330, 180],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = "#08091699";
  ctx.fillRect(0, 0, 900, 300);
  ctx.fillStyle = "white";
  ctx.save();
  ctx.beginPath();
  ctx.arc(85, 62, 40, 0, Math.PI * 2);
  ctx.fillStyle = config.accent;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(85, 62, 37, 0, Math.PI * 2);
  ctx.clip();
  const face = avatar
    ? await loadImage(avatar).catch(() => undefined)
    : undefined;
  if (face) ctx.drawImage(face, 48, 25, 74, 74);
  else {
    ctx.fillStyle = "#151520";
    ctx.textAlign = "center";
    ctx.font = 'bold 34px "Segoe UI",sans-serif';
    ctx.fillText(Array.from(score.name.trim())[0] ?? "?", 85, 74, 64);
  }
  ctx.restore();
  ctx.font = 'bold 44px "Segoe UI",sans-serif';
  ctx.fillText(score.name, 146, 78, 510);
  ctx.fillText(place ? "#" + place : "—", 690, 80, 150);
  ctx.font = '28px "Segoe UI",sans-serif';
  ctx.fillText("Уровень " + level, 46, 147);
  ctx.textAlign = "right";
  ctx.fillText(score.xp + " XP", 850, 147);
  ctx.fillStyle = "#ffffff33";
  ctx.fillRect(48, 180, 804, 19);
  ctx.fillStyle = config.accent;
  ctx.fillRect(48, 180, (804 * current) / needed, 19);
  ctx.fillStyle = "white";
  ctx.font = '24px "Segoe UI",sans-serif';
  ctx.fillText("Набрано " + current + " из " + needed + " XP", 850, 252);
  return canvas.toBuffer("image/png");
}
