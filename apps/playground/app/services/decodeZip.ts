/**
 * decodeZip — Decode a gzip+base64 (URL-safe) string back to plain text.
 *
 * Uses the same encoding as WhiteboardPlaygroundButton / encodeZip:
 *   encode: raw bytes → gzip → base64 → URL-safe (+-/= → -_<empty>)
 *   decode: reverse
 *
 * Strictly requires valid RFC 1952 gzip framing (0x1f 0x8b 0x08, >= 18 bytes)
 * and clean UTF-8 text free of C0/DEL/C1 control characters (WW-161).
 */

const VALID_BASE64_RE = /^[A-Za-z0-9+/_=-]+$/;
// Reject non-whitespace C0, DEL, and C1 control bytes (anything other than \t, \n, \r).
// eslint-disable-next-line no-control-regex
const BINARY_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

export async function decodeZip(z: string): Promise<string | null> {
  const trimmed = typeof z === 'string' ? z.trim() : '';
  if (!trimmed || !VALID_BASE64_RE.test(trimmed)) return null;
  try {
    let padded = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    while (padded.length % 4 !== 0) {
      padded += '=';
    }
    const binary = atob(padded);
    if (binary.length === 0) return null;
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    // RFC 1952 gzip requires at least 10-byte header + 8-byte trailer and method 0x08 (deflate).
    if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b || bytes[2] !== 0x08) {
      return null;
    }

    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    const reader = ds.readable.getReader();
    // Attach rejection handler on the write side so corrupt gzip payloads
    // never emit an unhandled rejection when DecompressionStream errors.
    const writeDone = writer
      .write(bytes)
      .then(() => writer.close())
      .catch(() => undefined);
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    await writeDone;
    const totalLen = chunks.reduce((n, c) => n + c.length, 0);
    if (totalLen === 0) return null;
    const merged = new Uint8Array(totalLen);
    let off = 0;
    for (const c of chunks) {
      merged.set(c, off);
      off += c.length;
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(merged);
    if (!text || BINARY_CONTROL_RE.test(text)) return null;
    return text;
  } catch {
    return null;
  }
}
