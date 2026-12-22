import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContainerGateways, GatewayCheck } from './container-gateways.js';

const HEAD =
  'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT                                                       \n';
const ZERO = '0'.repeat(32);

/** The `api` container of `compose.yaml`: `eth0` is `backend` (internal), `eth1` is `frontend`. */
const TWO_NETWORKS = `${HEAD}eth1\t00000000\t01505B0A\t0003\t0\t0\t0\t00000000\t0\t0\t0
eth1\t00505B0A\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0
eth0\t0000120A\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0
`;

/** Read in a container of Docker with a network that has IPv6 as well (10.93.80.1, fd00:93:80::1). */
const DOCKER_IPV4 = `${HEAD}eth1\t00000000\t01505D0A\t0003\t0\t0\t0\t00000000\t0\t0\t0
eth1\t00505D0A\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0
eth0\t005A5D0A\t00000000\t0001\t0\t0\t0\t00FFFFFF\t0\t0\t0
`;
const DOCKER_IPV6 = `fd000093008000000000000000000000 40 ${ZERO} 00 ${ZERO} 00000100 00000003 00000000 00000001     eth1
fe800000000000000000000000000000 40 ${ZERO} 00 ${ZERO} 00000100 00000001 00000000 00000001     eth1
${ZERO} 00 ${ZERO} 00 fd000093008000000000000000000001 00000400 00000001 00000000 00000003     eth1
00000000000000000000000000000001 80 ${ZERO} 00 ${ZERO} 00000000 00000004 00000000 80200001       lo
fd000093008000000000000000000002 80 ${ZERO} 00 ${ZERO} 00000000 00000003 00000000 80200001     eth1
${ZERO} 00 ${ZERO} 00 ${ZERO} ffffffff 00000001 00000000 00200200       lo
`;

describe('the gateways of the container (ADR 0020)', () => {
  it('are the one of the default route, not the internal network of the database', () => {
    const gateways = new ContainerGateways(TWO_NETWORKS, '');
    expect(gateways.has('10.91.80.1')).toBe(true);
    for (const other of ['10.91.80.0', '10.91.80.2', '10.18.0.1', '1.80.91.10', '0.0.0.0']) {
      expect(gateways.has(other), other).toBe(false);
    }
  });

  it('are found for IPv4 and IPv6, however the address is written', () => {
    const gateways = new ContainerGateways(DOCKER_IPV4, DOCKER_IPV6);
    for (const gateway of [
      '10.93.80.1',
      '::ffff:10.93.80.1',
      'fd00:93:80::1',
      'FD00:0093:0080:0:0:0:0:1',
    ]) {
      expect(gateways.has(gateway), gateway).toBe(true);
    }
    for (const other of ['fd00:93:80::2', 'fd00:93:80::', '::', '::1', '10.93.90.1']) {
      expect(gateways.has(other), other).toBe(false);
    }
  });

  it('can be two, with a default route in each of two networks', () => {
    const second = 'eth0\t00000000\t010012AC\t0003\t0\t0\t100\t00000000\t0\t0\t0\n';
    const gateways = new ContainerGateways(TWO_NETWORKS + second, '');
    expect(gateways.has('10.91.80.1')).toBe(true);
    expect(gateways.has('172.18.0.1')).toBe(true);
  });

  it.each([
    ['nothing', '', ''],
    ['no default route', `${HEAD}eth0\t0000120A\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0\n`, ''],
    // 0.0.0.0/1 of a VPN is no default route, and one that is down does not count.
    ['a half route', `${HEAD}tun0\t00000000\t01505B0A\t0003\t0\t0\t0\t00000080\t0\t0\t0\n`, ''],
    [
      'a route that is down',
      `${HEAD}eth0\t00000000\t01505B0A\t0002\t0\t0\t0\t00000000\t0\t0\t0\n`,
      '',
    ],
    [
      'a default route without a gateway',
      `${HEAD}tap0\t00000000\t00000000\t0001\t0\t0\t0\t00000000\t0\t0\t0\n`,
      '',
    ],
    [
      'garbage',
      'eth0 00000000 zzzz 0003\n\u0000\u0001 {"a":1}\n00000000',
      `${ZERO} 00 nonsense\n\t\n`,
    ],
  ])('are none with %s', (_, ipv4, ipv6) => {
    const gateways = new ContainerGateways(ipv4, ipv6);
    for (const address of ['10.91.80.1', '0.0.0.0', '::', '127.0.0.1']) {
      expect(gateways.has(address), address).toBe(false);
    }
  });

  it.each(['unknown', '', '10.91.80.1, 192.0.2.1', '10.91.80'])(
    'are not compared with what is no address: %j',
    (address) => {
      expect(new ContainerGateways(TWO_NETWORKS, '').has(address)).toBe(false);
    },
  );
});

describe('the check of the client address', () => {
  afterEach(() => vi.restoreAllMocks());

  const checkWith = (files: Record<string, string>) => {
    const check = new GatewayCheck();
    vi.spyOn(check, 'read').mockImplementation((path) =>
      path in files ? Promise.resolve(files[path]!) : Promise.reject(new Error('ENOENT')),
    );
    return check;
  };

  it('reads both files every time, because a network can be connected later', async () => {
    const files: Record<string, string> = {};
    const check = checkWith(files);
    expect(await check.isGateway('10.91.80.1')).toBe(false);
    files['/proc/net/route'] = TWO_NETWORKS;
    expect(await check.isGateway('10.91.80.1')).toBe(true);
    files['/proc/net/ipv6_route'] = DOCKER_IPV6;
    expect(await check.isGateway('fd00:93:80::1')).toBe(true);
  });

  it('says no and nothing else where there is no such file', async () => {
    const written = [
      vi.spyOn(process.stdout, 'write').mockReturnValue(true),
      vi.spyOn(process.stderr, 'write').mockReturnValue(true),
    ];
    const answer = await checkWith({}).isGateway('10.91.80.1');
    const calls = written.map(({ mock }) => mock.calls.length);
    vi.restoreAllMocks();
    expect(answer).toBe(false);
    expect(calls).toEqual([0, 0]);
  });
});
