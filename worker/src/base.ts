/**
 * The code base, db/friend_code.txt, read by the same rules as the app: app/source/db.c, fc.c.
 */

const MAX_CODES = 1000;
const NAME_CHARS = 10;

export interface Entry {
  code: string; // 12 digits
  name: string; // "" if the line has none
}

const trim = (s: string) => s.replace(/^[ \t\r]+|[ \t\r]+$/g, "");

/** 12 digits holding (checksum << 32) | principal ID; the checksum is the top 7 bits of the ID's SHA-1. */
async function isFriendCode(code: string): Promise<boolean> {
  const value = BigInt(code);
  const pid = Number(value & 0xffffffffn);
  if (pid === 0) return false;
  const le = new DataView(new ArrayBuffer(4));
  le.setUint32(0, pid, true);
  const sha1 = new Uint8Array(await crypto.subtle.digest("SHA-1", le));
  return value >> 32n === BigInt(sha1[0]! >> 1);
}

export async function parseBase(text: string): Promise<Entry[]> {
  const entries = new Map<string, Entry>();
  for (const raw of text.replace(/^\uFEFF/, "").split("\n")) {
    const line = trim(raw);
    if (!line || line.startsWith("#")) continue;
    const bar = line.indexOf("|");
    const code = (bar < 0 ? line : line.slice(0, bar)).replace(/[ \t-]/g, "");
    if (!/^[0-9]{12}$/.test(code) || entries.has(code) || !(await isFriendCode(code))) continue;
    const name = bar < 0 ? "" : [...trim(line.slice(bar + 1))].slice(0, NAME_CHARS).join("");
    entries.set(code, { code, name });
    if (entries.size === MAX_CODES) break;
  }
  return [...entries.values()];
}

/** Entries of `now` whose code `before` lacks, in the file's order: oldest first. */
export function addedCodes(before: Entry[], now: Entry[]): Entry[] {
  const known = new Set(before.map((e) => e.code));
  return now.filter((e) => !known.has(e.code));
}
