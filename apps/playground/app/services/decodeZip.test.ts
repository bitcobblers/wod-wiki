import { describe, expect, it } from 'bun:test';
import { encodeZip } from './encodeZip';
import { decodeZip } from './decodeZip';

describe('decodeZip (WW-161)', () => {
  it('round-trips valid gzip+base64 payloads via encodeZip', async () => {
    const sample = '# Fran — Benchmark\n\n```wod\n21-15-9\n  Thrusters 95lb × 21\n  Pull-ups\n```\n';
    const encoded = await encodeZip(sample);
    expect(await decodeZip(encoded)).toBe(sample);
  });

  it('rejects arbitrary words and unframed plain base64 instead of decoding mojibake (WW-161)', async () => {
    expect(await decodeZip('Invalid')).toBeNull();
    expect(await decodeZip('JUNK')).toBeNull();
    expect(await decodeZip('VVVV')).toBeNull();
    expect(await decodeZip('not-a-valid-bundle')).toBeNull();
    expect(await decodeZip('garbage-not-a-valid-bundle-12345')).toBeNull();
    expect(await decodeZip('not base64 at all!!!')).toBeNull();
    expect(await decodeZip('')).toBeNull();

    const plain = '5x5 Back Squat 225lb';
    const unframedB64 = btoa(plain).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(await decodeZip(unframedB64)).toBeNull();
  });

  it('rejects truncated or corrupted gzip payloads without falling back to raw binary', async () => {
    // 0x1f 0x8b 0x08 gzip header truncated well below the 18-byte RFC 1952 minimum
    const truncatedGzip = btoa('\x1f\x8b\x08\x00\x00\x00');
    expect(await decodeZip(truncatedGzip)).toBeNull();

    // >= 18 bytes with gzip header + deflate method, followed by invalid deflate stream
    const badGzip = btoa('\x1f\x8b\x08\x00\x00\x00\x00\x00\x00\x03\xff\xff\xff\xff\xff\xff\xff\xff');
    expect(await decodeZip(badGzip)).toBeNull();
  });

  it('rejects gzip payloads containing C0 or C1 control characters', async () => {
    const withNull = await encodeZip('hello\x00world');
    expect(await decodeZip(withNull)).toBeNull();

    const withBell = await encodeZip('hello\x07world');
    expect(await decodeZip(withBell)).toBeNull();

    const withC1Nel = await encodeZip('hello\u0085world');
    expect(await decodeZip(withC1Nel)).toBeNull();

    const withC1Dcs = await encodeZip('hello\u0090world');
    expect(await decodeZip(withC1Dcs)).toBeNull();
  });
});
