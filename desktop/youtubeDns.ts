import { createServer } from "node:http";
import { get } from "node:https";
import { connect, isIPv4, Socket } from "node:net";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { publicIP } from "./publicIP";

export function youtubeHost(target: string) {
  return /^(?:[a-z0-9-]{1,63}\.)*(?:youtube\.com|googlevideo\.com|ytimg\.com|youtubei\.googleapis\.com|youtube-nocookie\.com):443$/i.test(
    target,
  ) && target.length <= 257
    ? target.slice(0, -4).toLowerCase()
    : "";
}
export function addresses(body: string): string[] {
  const data = JSON.parse(body);
  if (data.Status !== 0 || !Array.isArray(data.Answer)) return [];
  return data.Answer.filter(
    (r: any) => r?.type === 1 && isIPv4(r.data) && publicIP(r.data),
  ).map((r: any) => r.data);
}
const providers = [
  ["1.1.1.1", "cloudflare-dns.com", "/dns-query"],
  ["8.8.8.8", "dns.google", "/resolve"],
];
async function resolve(
  host: string,
  localAddress: string | undefined,
  signal: AbortSignal,
) {
  for (const [hostname, servername, path] of providers) {
    signal.throwIfAborted();
    const ips = await new Promise<string[]>((done, fail) => {
      get(
        {
          hostname,
          servername,
          localAddress,
          agent: false,
          headers: { Host: servername, Accept: "application/dns-json" },
          path: path + "?name=" + host + "&type=A",
          signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
        },
        (res) => {
          let body = "";
          res
            .on("error", fail)
            .on("data", (chunk) => {
              body += chunk;
              if (body.length > 65536) res.destroy(Error("DNS"));
            })
            .on("end", () => {
              try {
                done(res.statusCode === 200 ? addresses(body) : []);
              } catch (e) {
                fail(e);
              }
            });
        },
      ).on("error", fail);
    }).catch(() => []);
    if (ips.length) return ips;
  }
  throw Error("DNS");
}
// yt-dlp keeps end-to-end TLS. Only its CONNECT destination is resolved here.
export async function youtubeTunnel(
  localAddress: string | undefined,
  parent: AbortSignal,
) {
  const stop = new AbortController(),
    signal = AbortSignal.any([parent, stop.signal]);
  signal.throwIfAborted();
  const secret = randomBytes(24).toString("hex");
  const auth = "Basic " + Buffer.from("dbm:" + secret).toString("base64");
  const clients = new Set<Socket>();
  const server = createServer((_, res) => res.writeHead(403).end());
  server.on("connection", (socket) => {
    clients.add(socket);
    socket
      .on("error", () => socket.destroy())
      .once("close", () => clients.delete(socket));
  });
  server.on("connect", async (req, client, head) => {
    const host = youtubeHost(req.url || "");
    if (!host || req.headers["proxy-authorization"] !== auth) {
      client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }
    const ips = await resolve(host, localAddress, signal).catch(() => []);
    for (const ip of ips.slice(0, 3)) {
      if (signal.aborted || client.destroyed) return;
      const upstream = connect({ host: ip, port: 443, localAddress, signal });
      upstream.on("error", () => upstream.destroy());
      const close = () => upstream.destroy();
      client.once("close", close);
      try {
        await once(upstream, "connect", {
          signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
        });
      } catch {
        client.off("close", close);
        upstream.destroy();
        continue;
      }
      upstream.once("close", () => client.destroy());
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
      return;
    }
    client.end(
      ips.length
        ? "HTTP/1.1 504 Gateway Timeout\r\n\r\n"
        : "HTTP/1.1 502 DNS Failed\r\n\r\n",
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const close = () => {
    server.close();
    for (const socket of clients) socket.destroy();
  };
  if (signal.aborted) {
    close();
    signal.throwIfAborted();
  }
  signal.addEventListener("abort", close, { once: true });
  const addr = server.address() as import("node:net").AddressInfo;
  return {
    url: "http://dbm:" + secret + "@127.0.0.1:" + addr.port,
    close: () => stop.abort(),
  };
}
