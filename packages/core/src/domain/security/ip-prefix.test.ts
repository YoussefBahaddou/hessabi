import { describe, expect, it } from 'vitest';

import { ipPrefix } from './ip-prefix.ts';

describe('ipPrefix: IPv4', () => {
  it.each([
    ['192.168.1.77', '192.168.1.0/24'],
    ['203.0.113.9', '203.0.113.0/24'],
    ['10.0.0.1', '10.0.0.0/24'],
    ['0.0.0.0', '0.0.0.0/24'],
    ['255.255.255.255', '255.255.255.0/24'],
    ['8.8.8.8', '8.8.8.0/24'],
    ['  192.168.1.77  ', '192.168.1.0/24'],
  ])('%j → %s', (input, expected) => {
    expect(ipPrefix(input)).toBe(expected);
  });

  it.each([
    ['an octet above 255', '999.1.1.1'],
    ['256 in the last octet', '1.1.1.256'],
    ['only three octets', '1.2.3'],
    ['five octets', '1.2.3.4.5'],
    ['a leading zero (octal to some parsers)', '010.1.1.1'],
    ['a port', '192.168.1.77:443'],
    ['a prefix length', '192.168.1.0/24'],
    ['letters', '1.2.3.x'],
    ['an empty octet', '1..3.4'],
    ['a trailing dot', '1.2.3.4.'],
    ['a negative octet', '-1.2.3.4'],
  ])('rejects %s: %j', (_label, input) => {
    expect(ipPrefix(input)).toBeNull();
  });
});

describe('ipPrefix: IPv6', () => {
  it.each([
    ['2001:db8:abcd:12::1', '2001:db8:abcd::/48'],
    ['2001:0db8:0abc:0012:0000:0000:0000:0001', '2001:db8:abc::/48'],
    ['2001:DB8:ABCD:12::1', '2001:db8:abcd::/48'],
    ['2a01:cb00:1234:5678:9abc:def0:1234:5678', '2a01:cb00:1234::/48'],
    // "::" at the start, in the middle and at the end.
    ['::1', '0:0:0::/48'],
    ['2001:db8::1', '2001:db8:0::/48'],
    ['2001:db8:1:2:3:4::', '2001:db8:1::/48'],
    ['1::', '1:0:0::/48'],
    ['::', '0:0:0::/48'],
    ['::5:6:7:8', '0:0:0::/48'],
    ['fe80::1', 'fe80:0:0::/48'],
    // The "::" may stand for a single group of zeros.
    ['1:2:3:4:5:6:7::', '1:2:3::/48'],
    ['::2:3:4:5:6:7:8', '0:2:3::/48'],
    ['1:2::4:5:6:7:8', '1:2:0::/48'],
  ])('%s → %s', (input, expected) => {
    expect(ipPrefix(input)).toBe(expected);
  });

  it.each([
    ['too few groups', '1:2:3:4:5:6:7'],
    ['too many groups', '1:2:3:4:5:6:7:8:9'],
    ['two "::"', '1::2::3'],
    ['three colons', '1:::2'],
    ['a hextet of 5 digits', '12345::1'],
    ['a non-hex digit', '2001:db8:abcg::1'],
    ['a leading single colon', ':1:2:3:4:5:6:7'],
    ['a trailing single colon', '1:2:3:4:5:6:7:'],
    ['"::" with 8 groups', '1:2:3:4::5:6:7:8'],
    ['a zone id', 'fe80::1%eth0'],
    ['brackets', '[::1]'],
    ['brackets and a port', '[2001:db8::1]:443'],
    ['a prefix length', '2001:db8::/32'],
    ['a space inside', '2001:db8: :1'],
    ['a bad IPv4 tail', '::ffff:999.1.1.1'],
    ['an IPv4 tail with a leading zero', '::ffff:01.2.3.4'],
  ])('rejects %s: %j', (_label, input) => {
    expect(ipPrefix(input)).toBeNull();
  });
});

describe('ipPrefix: IPv4-mapped IPv6', () => {
  it.each([
    ['::ffff:10.1.2.3', '10.1.2.0/24'],
    ['::FFFF:10.1.2.3', '10.1.2.0/24'],
    ['0:0:0:0:0:ffff:10.1.2.3', '10.1.2.0/24'],
    ['::ffff:a01:203', '10.1.2.0/24'],
    ['::ffff:c000:2ff', '192.0.2.0/24'],
    ['::ffff:203.0.113.9', '203.0.113.0/24'],
  ])('%s → %s (the IPv4 rule)', (input, expected) => {
    expect(ipPrefix(input)).toBe(expected);
  });

  it('does not treat other IPv4-tail addresses as mapped', () => {
    expect(ipPrefix('64:ff9b::192.0.2.33')).toBe('64:ff9b:0::/48');
    expect(ipPrefix('::1.2.3.4')).toBe('0:0:0::/48');
    expect(ipPrefix('1::ffff:10.1.2.3')).toBe('1:0:0::/48');
  });
});

describe('ipPrefix: lists and missing input', () => {
  it('takes the first entry of an x-forwarded-for list', () => {
    expect(ipPrefix('203.0.113.9, 10.0.0.1')).toBe('203.0.113.0/24');
    expect(ipPrefix('203.0.113.9,10.0.0.1')).toBe('203.0.113.0/24');
    expect(ipPrefix('  2001:db8:abcd:12::1 , 203.0.113.9')).toBe('2001:db8:abcd::/48');
  });

  it('uses only the first entry, even when it is the invalid one', () => {
    expect(ipPrefix('not-an-ip, 203.0.113.9')).toBeNull();
    expect(ipPrefix(', 203.0.113.9')).toBeNull();
  });

  it.each([null, '', '   ', ',', 'not-an-ip', 'localhost', '1', 'unknown'])(
    'returns null for %j',
    (input) => {
      expect(ipPrefix(input)).toBeNull();
    },
  );

  it('rejects an entry longer than any address, without parsing it', () => {
    expect(ipPrefix('1'.repeat(46))).toBeNull();
    expect(ipPrefix(`${'1:'.repeat(30)}1`)).toBeNull();
    expect(ipPrefix('a'.repeat(100_000))).toBeNull();
  });

  it('never returns more than a network prefix', () => {
    for (const input of ['192.168.1.77', '2001:db8:abcd:12:aaaa:bbbb:cccc:dddd']) {
      const prefix = ipPrefix(input);
      expect(prefix).not.toBeNull();
      expect(prefix).toMatch(/\/(?:24|48)$/);
      expect(prefix).not.toContain('77');
      expect(prefix).not.toContain('aaaa');
    }
  });
});
