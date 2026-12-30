/**
 * A HOME Menu notification as a SpotPass (BOSS) file: what the console's boss module downloads
 * and hands to the news module. Layout: 3dbrew "SpotPass" and PretendoNetwork/boss-crypto.
 * The RSA signatures stay empty: only Nintendo can make them, and Luma3DS skips the check.
 *
 * Everything random in the format (IV, serial number, data ID) comes from the content's hash
 * instead: the same notification is always the same file.
 */

const NEWS_MODULE = 0x0004013000003502n;
const NOTIFICATION_DATATYPE = 0x00020001;
const APP_DATATYPE = 0x00010001;
const HEADER_SIZE = 0x28;
const CONTENT_HEADER_SIZE = 0x132;
const PAYLOAD_HEADER_SIZE = 0x13c;
const NOTIFICATION_HEADER_SIZE = 0x60;
const MESSAGE_SIZE = 0x1780;
const TITLE_CHARS = 31; // and a terminating zero
const MESSAGE_CHARS = MESSAGE_SIZE / 2 - 1;

export interface Notification {
  /** The app the notification comes from: its name and icon are shown. */
  titleId: bigint;
  title: string;
  /** Grows with each new notification: the console keeps only newer app data. */
  version: number;
  message: string;
}

function putUtf16(view: DataView, offset: number, text: string, maxChars: number): void {
  const n = Math.min(text.length, maxChars);
  for (let i = 0; i < n; i++) view.setUint16(offset + i * 2, text.charCodeAt(i), true);
}

/** What the news module stores: little-endian, unlike the container around it. */
function encodeNotification(n: Notification): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(NOTIFICATION_HEADER_SIZE + MESSAGE_SIZE);
  const view = new DataView(out.buffer);
  out[0] = 1; // valid
  out[1] = 1; // unread
  out[3] = 1; // came by SpotPass
  view.setBigUint64(0x08, n.titleId, true);
  putUtf16(view, 0x20, n.title, TITLE_CHARS);
  putUtf16(view, NOTIFICATION_HEADER_SIZE, n.message, MESSAGE_CHARS);
  return out;
}

async function sha256(...parts: Uint8Array[]): Promise<Uint8Array> {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", all));
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error("BOSS_AES_KEY must be 32 hex digits");
  return Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
}

const HASH_PADDING = new Uint8Array(2); // both hashes cover two zero bytes after the header

/** One part of the file, for the program that is to get it. */
async function payload(programId: bigint, datatype: number, id: number, version: number, content: Uint8Array) {
  const out = new Uint8Array(PAYLOAD_HEADER_SIZE + content.length);
  const view = new DataView(out.buffer);
  view.setBigUint64(0, programId);
  view.setUint32(0x0c, datatype);
  view.setUint32(0x10, content.length);
  view.setUint32(0x14, id); // NsDataId
  view.setUint32(0x18, version);
  out.set(await sha256(out.subarray(0, 0x1c), HASH_PADDING, content), 0x1c);
  out.set(content, PAYLOAD_HEADER_SIZE);
  return out;
}

export async function bossNotification(n: Notification, keyHex: string): Promise<Uint8Array<ArrayBuffer>> {
  const content = encodeNotification(n);
  const id = new DataView((await sha256(content)).buffer as ArrayBuffer);

  const parts = [
    await payload(NEWS_MODULE, NOTIFICATION_DATATYPE, id.getUint32(0), 1, content),
    // Nothing the app reads: data arriving for the app itself is what puts a dot on its icon.
    await payload(n.titleId, APP_DATATYPE, 1, n.version, new Uint8Array(4)),
  ];

  const body = new Uint8Array(CONTENT_HEADER_SIZE + parts.reduce((sum, p) => sum + p.length, 0));
  const view = new DataView(body.buffer);
  body[0] = 0x80; // tell the app's title about the arrival too, not only system modules
  view.setUint16(0x10, parts.length);
  body.set(await sha256(body.subarray(0, 0x12), HASH_PADDING), 0x12);
  let at = CONTENT_HEADER_SIZE;
  for (const p of parts) {
    body.set(p, at);
    at += p.length;
  }

  const out = new Uint8Array(HEADER_SIZE + body.length);
  const head = new DataView(out.buffer);
  out.set(new TextEncoder().encode("boss"));
  head.setUint32(0x04, 0x10001); // 3DS
  head.setUint32(0x08, out.length);
  head.setBigUint64(0x0c, BigInt(id.getUint32(4)) + 1n); // serial number
  head.setUint16(0x14, 1);
  head.setUint16(0x18, 2); // SHA-256
  head.setUint16(0x1a, 2); // RSA-2048
  for (let i = 0; i < 12; i++) out[0x1c + i] = id.getUint8(8 + i);

  const counter = new Uint8Array(16);
  counter.set(out.subarray(0x1c, 0x28));
  counter[15] = 1;
  const key = await crypto.subtle.importKey("raw", fromHex(keyHex), "AES-CTR", false, ["encrypt"]);
  out.set(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CTR", counter, length: 64 }, key, body)), HEADER_SIZE);
  return out;
}
