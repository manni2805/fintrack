import { readFile } from 'node:fs/promises';
import { BlockList, isIP } from 'node:net';
import { Injectable } from '@nestjs/common';

/** Flags of a route in the kernel (`linux/route.h`): it is up, and it leads to a gateway. */
const RTF_UP = 0x1;
const RTF_GATEWAY = 0x2;

const leadsToGateway = (flags: string) =>
  (parseInt(flags, 16) & (RTF_UP | RTF_GATEWAY)) === (RTF_UP | RTF_GATEWAY);

/** Interface, destination, gateway, flags, three counters, mask. */
const IPV4_DEFAULT_ROUTE =
  /^\S+\s+0{8}\s+([\dA-F]{8})\s+([\dA-F]{4})\s+\d+\s+\d+\s+\d+\s+0{8}(?:\s|$)/i;
/** Destination and its prefix, source and its prefix, next hop, metric, two counters, flags. */
const IPV6_DEFAULT_ROUTE =
  /^0{32} 00 [\da-f]{32} [\da-f]{2} ([\da-f]{32}) [\da-f]{8} [\da-f]{8} [\da-f]{8} ([\da-f]{8})(?:\s|$)/i;

/** `01505B0A` is 10.91.80.1: the kernel writes the four bytes as one little-endian number. */
const ipv4 = (hex: string) => Buffer.from(hex, 'hex').reverse().join('.');

/** Unlike IPv4, the sixteen bytes are in the order in which people write them. */
const ipv6 = (hex: string) => hex.replace(/.{4}(?=.)/g, '$&:');

/**
 * The gateways of the default routes of this container (ADR 0020), from the content of
 * `/proc/net/route` and `/proc/net/ipv6_route`. An internal network such as `backend` has none.
 * A line that is not understood is no route.
 */
export class ContainerGateways {
  private readonly gateways = new BlockList();

  constructor(ipv4Routes: string, ipv6Routes: string) {
    for (const line of ipv4Routes.split('\n')) {
      const [, gateway, flags] = IPV4_DEFAULT_ROUTE.exec(line) ?? [];
      if (gateway === undefined || flags === undefined || !leadsToGateway(flags)) continue;
      this.gateways.addAddress(ipv4(gateway), 'ipv4');
    }
    for (const line of ipv6Routes.split('\n')) {
      const [, gateway, flags] = IPV6_DEFAULT_ROUTE.exec(line) ?? [];
      if (gateway === undefined || flags === undefined || !leadsToGateway(flags)) continue;
      this.gateways.addAddress(ipv6(gateway), 'ipv6');
    }
  }

  /** Whether `address` is one of them, in any spelling, also an IPv4 address written as IPv6. */
  has(address: string): boolean {
    const family = isIP(address);
    if (family === 0) return false;
    return this.gateways.check(address, family === 6 ? 'ipv6' : 'ipv4');
  }
}

/**
 * Whether a request seems to come from the gateway of the container. Then the reverse proxy on the
 * same host is missing in `TRUSTED_PROXIES`, and everybody has the same address (ADR 0020).
 */
@Injectable()
export class GatewayCheck {
  /** Reads anew every time: a network can be connected while the container runs. */
  async isGateway(address: string): Promise<boolean> {
    const [ipv4Routes, ipv6Routes] = await Promise.all(
      ['/proc/net/route', '/proc/net/ipv6_route'].map((path) => this.read(path).catch(() => '')),
    );
    return new ContainerGateways(ipv4Routes ?? '', ipv6Routes ?? '').has(address);
  }

  /** There is no such file outside Linux; then nothing is known, which is no error. */
  read(path: string): Promise<string> {
    return readFile(path, 'utf8');
  }
}
