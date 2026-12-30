import {
  NetworkingStatusCode as Net,
  VoiceConnectionStatus as State,
  type DiscordGatewayAdapterCreator,
  type DiscordGatewayAdapterLibraryMethods,
  type VoiceConnection,
} from "@discordjs/voice";

// @discordjs/voice 0.19 starts networking on the server packet. Discord can send either packet first.
export function orderedAdapter(
  create: DiscordGatewayAdapterCreator,
  channel: string,
): DiscordGatewayAdapterCreator {
  return (methods) => {
    let joined = false;
    let pending:
      | Parameters<
          DiscordGatewayAdapterLibraryMethods["onVoiceServerUpdate"]
        >[0]
      | undefined;
    return create({
      destroy: () => methods.destroy(),
      onVoiceServerUpdate(packet) {
        if (!joined) {
          pending = packet;
          return;
        }
        methods.onVoiceServerUpdate(packet);
      },
      onVoiceStateUpdate(packet) {
        methods.onVoiceStateUpdate(packet);
        if (!joined && packet.channel_id === channel) {
          joined = true;
          if (pending) methods.onVoiceServerUpdate(pending);
          pending = undefined;
        }
      },
    });
  };
}
export function voiceStage(voice: VoiceConnection) {
  const state = voice.state;
  if (state.status === State.Ready) return "";
  if (state.status !== State.Connecting)
    return "Discord не подтвердил вход в голосовой канал. Проверьте права бота и повторите вход.";
  switch (state.networking.state.code) {
    case Net.UdpHandshaking:
      return "Голосовой сервер Discord не ответил по UDP. Проверьте доступ Discord к UDP на компьютере бота или попробуйте другую сеть.";
    case Net.SelectingProtocol:
      return "Discord не завершил согласование шифрования голосового канала.";
    default:
      return "Нет связи с голосовым сервером Discord по WebSocket. Проверьте сеть на устройстве бота.";
  }
}

// The native discovery listener remains active until the first response. Repeat only the request.
export function retryDiscovery(voice: VoiceConnection) {
  const state = voice.state;
  if (state.status !== State.Connecting) return false;
  const net = state.networking.state;
  if (net.code !== Net.UdpHandshaking) return false;
  const request = Buffer.alloc(74);
  request.writeUInt16BE(1, 0);
  request.writeUInt16BE(70, 2);
  request.writeUInt32BE(net.connectionData.ssrc, 4);
  net.udp.send(request);
  return true;
}

export function monitorVoice(
  voice: VoiceConnection,
  fail: (message: string) => void,
  notice: (message: string) => void,
  interval = 3000,
) {
  let timer: NodeJS.Timeout | undefined;
  let attempts = 0;
  const clear = () => {
    clearInterval(timer);
    timer = undefined;
    attempts = 0;
  };
  const start = () => {
    if (
      timer ||
      voice.state.status === State.Ready ||
      voice.state.status === State.Destroyed
    )
      return;
    timer = setInterval(() => {
      if (
        voice.state.status === State.Ready ||
        voice.state.status === State.Destroyed
      ) {
        clear();
        return;
      }
      const message = voiceStage(voice);
      const n = ++attempts;
      if (n >= 15) {
        clear();
        fail(message);
        return;
      }
      try {
        if (n === 6) {
          notice("Повторное подключение. " + message);
          if (voice.state.status === State.Connecting)
            voice.configureNetworking();
          else if (!voice.rejoin()) {
            clear();
            fail(message);
          }
        } else if ([1, 2, 4, 8, 10, 12].includes(n)) retryDiscovery(voice);
      } catch {
        clear();
        fail(message);
      }
    }, interval).unref();
  };
  voice.on(State.Ready, clear);
  voice.on(State.Connecting, start);
  voice.on(State.Signalling, start);
  voice.on(State.Destroyed, clear);
  start();
  return clear;
}
