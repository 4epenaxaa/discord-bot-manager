import { parse } from "ipaddr.js";
export function publicIP(ip: string) {
  return parse(ip).range() === "unicast" && ip !== "168.63.129.16";
}
