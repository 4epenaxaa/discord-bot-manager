import { channel } from "node:diagnostics_channel";
import { networkInterfaces } from "node:os";
import type { Socket } from "node:dgram";
import {
  NetworkingStatusCode as Net,
  VoiceConnectionStatus as State,
  type VoiceConnection,
} from "@discordjs/voice";
import type { EventEmitter } from "node:events";

export function interfaces() {
  const result = new Map<string, string>();
  for (const [name, list] of Object.entries(networkInterfaces())) {
    const addr = list?.find(
      (item) =>
        !item.internal &&
        item.family === "IPv4" &&
        !item.address.startsWith("169.254."),
    );
    if (addr) result.set(name, addr.address);
  }
  return result;
}

// @discordjs/voice 0.19.2 constructs its UDP socket synchronously in the
// voice Ready packet handler. Scope binding to this single event, never other bots.
export function bindVoiceSocket(
  ws: EventEmitter,
  address: string,
  report: (ok: boolean) => void,
) {
  const created = channel("udp.socket");
  let active = false;
  function end() {
    if (!active) return;
    active = false;
    created.unsubscribe(bind);
  }
  function bind(event: unknown) {
    end();
    const { socket } = event as { socket: Socket };
    try {
      socket.bind(0, address, () => report(true));
    } catch {
      report(false);
    }
  }
  function before(packet: { op: number }) {
    if (packet.op !== 2) return;
    active = true;
    created.subscribe(bind);
    queueMicrotask(end);
  }
  function after() {
    if (active) {
      end();
      report(false);
    }
  }
  ws.prependListener("packet", before);
  ws.on("packet", after);
  return () => {
    end();
    ws.off("packet", before);
    ws.off("packet", after);
  };
}

export function selectRoute(
  voice: VoiceConnection,
  name: string,
  report: (ok: boolean) => void,
) {
  let detach: (() => void) | undefined;
  function update() {
    const state = voice.state;
    if (state.status !== State.Connecting) return;
    const net = state.networking.state;
    if (net.code !== Net.OpeningWs && net.code !== Net.Identifying) return;
    detach?.();
    const address = interfaces().get(name);
    if (!address) {
      report(false);
      return;
    }
    detach = bindVoiceSocket(net.ws, address, report);
  }
  voice.on("stateChange", update);
  voice.once(State.Destroyed, () => {
    detach?.();
    voice.off("stateChange", update);
  });
  update();
}
