import { once } from "node:events";
import { createAudioResource, StreamType } from "@discordjs/voice";
import { chime, decode } from "../desktop/audio";

export async function checkAudio() {
  const child = decode(chime(), 0);
  const done = once(child, "close");
  const timer = setTimeout(() => child.kill(), 10000);
  try {
    const resource = createAudioResource(child.stdout, {
      inputType: StreamType.Raw,
      inlineVolume: true,
    });
    let count = 0;
    const read = async () => {
      for await (const packet of resource.playStream)
        if (packet.length > 0) count++;
    };
    const [[code]] = await Promise.all([done, read()]);
    if (code !== 0 || count !== 100) throw Error("Audio check failed");
    return count;
  } finally {
    clearTimeout(timer);
    child.kill();
  }
}
