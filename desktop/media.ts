export function extension(file: Uint8Array) {
  if (!(file instanceof Uint8Array)) throw Error("Некорректное вложение.");
  const head = Buffer.from(file.subarray(0, 12));
  if (head.subarray(0, 3).toString("hex") === "ffd8ff") return "jpg";
  if (head.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "png";
  if (["GIF87a", "GIF89a"].includes(head.subarray(0, 6).toString()))
    return "gif";
  if (head.subarray(4, 8).toString() === "ftyp") return "mp4";
  throw Error("Выберите JPG, PNG, GIF или MP4.");
}
export function checkFiles(files: Uint8Array[]) {
  if (
    !Array.isArray(files) ||
    files.length > 10 ||
    files.reduce((sum, x) => sum + x.byteLength, 0) > 8 * 1024 * 1024
  )
    throw Error("До 10 вложений, суммарно до 8 МиБ.");
  for (const file of files) extension(file);
}
export function attachments(files?: Uint8Array[]) {
  if (!files?.length) return;
  checkFiles(files);
  return files.map((bytes, i) => ({
    attachment: Buffer.from(bytes),
    name: "media-" + (i + 1) + "." + extension(bytes),
  }));
}
