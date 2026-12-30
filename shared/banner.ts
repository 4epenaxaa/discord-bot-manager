import type { Design, Layer } from "./people";
export function layer(kind: Layer["kind"]): Layer {
  return {
    kind,
    value: kind === "text" ? "Привет, {nickname}!" : "",
    x: kind === "avatar" ? 60 : 270,
    y: 110,
    size: kind === "text" ? 38 : 160,
    color: "#ffffff",
    font: "Arial",
    opacity: 100,
    round: kind === "avatar",
    shadow: true,
    stroke: 0,
  };
}
export const presets = [
  ["Сумерки", "#34246c", "#8266ce"],
  ["Океан", "#08294b", "#138c97"],
  ["Закат", "#6c194a", "#eb7548"],
];
export function design(n = 0): Design {
  const [name, from, to] = presets[n];
  return {
    name,
    width: 960,
    height: 360,
    from,
    to,
    shade: 10,
    background: "",
    layers: [
      layer("avatar"),
      layer("text"),
      {
        ...layer("text"),
        value: "{server} · участник №{member_number}",
        size: 25,
        y: 180,
      },
    ],
  };
}
export const substitute = (text: string, v: Record<string, string>) =>
  text.replace(/\{([a-z_]+)\}/g, (token, k) =>
    Object.hasOwn(v, k) ? v[k] : token,
  );
export function checkDesign(d: Design) {
  const img = (v: string) =>
    !v || /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(v);
  if (
    !d.name.trim() ||
    !Number.isFinite(d.shade) ||
    d.shade < 0 ||
    d.shade > 100 ||
    ![d.width, d.height].every(
      (n) => Number.isInteger(n) && n >= 100 && n <= 2048,
    ) ||
    !img(d.background) ||
    d.layers.length > 24 ||
    d.layers.some(
      (l) =>
        !["text", "image", "avatar"].includes(l.kind) ||
        (l.kind === "image" && !img(l.value)) ||
        ![l.x, l.y, l.size, l.stroke, l.opacity].every(Number.isFinite) ||
        l.opacity < 0 ||
        l.opacity > 100 ||
        l.size < 1 ||
        l.size > 2048 ||
        l.stroke > 20 ||
        l.stroke < 0,
    ) ||
    JSON.stringify(d).length > 6000000
  )
    throw Error("Проверьте размер баннера, название и слои.");
}
