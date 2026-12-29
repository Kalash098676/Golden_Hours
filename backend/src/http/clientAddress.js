// Finds the address of the visitor, so that failed logins are counted per
// visitor. It decides who gets blocked, so a visitor must not be able to choose it.
//
// Behind a proxy every connection comes from the proxy. The X-Forwarded-For
// header then lists the addresses on the way, but its left part can be typed in
// by the visitor. Each proxy adds the address it really saw on the right. So we
// read from the right and stop at the first address that is not a known proxy.

import { BlockList, isIP } from 'node:net';

const proxies = new BlockList(); // the host's own network
for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10], ['127.0.0.0', 8]]) {
  proxies.addSubnet(net, bits, 'ipv4');
}
for (const [net, bits] of [['fc00::', 7], ['::1', 128]]) proxies.addSubnet(net, bits, 'ipv6');

// Render uses Cloudflare. From cloudflare.com/ips, read on 2026-12-29.
const cloudflare = new BlockList();
for (const range of [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18', '108.162.192.0/18',
  '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
]) {
  const [net, bits] = range.split('/');
  cloudflare.addSubnet(net, Number(bits), family(net));
}

function family(address) {
  return isIP(address) === 6 ? 'ipv6' : 'ipv4';
}
const plain = (address = '') => address.trim().replace(/^::ffff:(?=\d+\.)/i, '');

/** One home or phone gets a whole /64 of IPv6 addresses, so it counts as one visitor. */
function visitor(address) {
  if (isIP(address) !== 6) return address;
  const [left, right = ''] = address.split('%')[0].toLowerCase().split('::');
  const start = left ? left.split(':') : [];
  const end = right ? right.split(':') : [];
  const groups = [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end];
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`;
}

/**
 * @param {{ socket: { remoteAddress?: string }, headers: object }} req
 * @param {boolean} behindProxy  false on a server that visitors reach directly: the header is then ignored
 */
export function clientAddress({ socket, headers }, behindProxy) {
  let address = plain(socket.remoteAddress);
  if (!behindProxy) return visitor(address);
  const forwarded = (headers['x-forwarded-for'] ?? '').split(',').map(plain);
  let cloudflareSeen = false;
  while (forwarded.length > 0) {
    const inside = proxies.check(address, family(address));
    // Only one hop is Render's own Cloudflare. A second one is a visitor who
    // comes through Cloudflare too, and what stands before it is not checked.
    const edge = !cloudflareSeen && cloudflare.check(address, family(address));
    if (!inside && !edge) break;
    const next = forwarded.pop();
    if (!isIP(next)) break;
    cloudflareSeen ||= edge;
    address = next;
  }
  return visitor(address);
}
