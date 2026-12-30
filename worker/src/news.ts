/**
 * What KV keeps: every version of the base seen since the first deploy, under its SHA-256, and
 * which one is current. A console names the version it has; the difference is its news.
 */
import { addedCodes, parseBase, type Entry } from "./base";
import { newCodesMessage, UNKNOWN_BASE_MESSAGE } from "./text";

const BASE_URL = "https://raw.githubusercontent.com/BolgarMaxym97/friend-auto-add-tool-3ds/main/db/friend_code.txt";
const DAY_MS = 24 * 3600 * 1000;
const MAX_BYTES = 64 * 1024; // DB_FILE_MAX: the app takes no larger file

interface Current {
  hash: string;
  /** When a code was last added, in ms, whole seconds. Other edits do not move it: no news in them. */
  addedAt: number;
}

export interface News {
  message: string;
  addedAt: number;
}

const snapshot = (kv: KVNamespace, hash: string) => kv.get<Entry[]>(`base:${hash}`, "json");

/**
 * Reads the base from GitHub. On any trouble throws and leaves what KV has. Only the clock
 * calls it: a console's request could bring an older copy from another GitHub cache and undo the news.
 */
export async function refresh(kv: KVNamespace, now = Date.now()): Promise<void> {
  const response = await fetch(BASE_URL);
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_BYTES) throw new Error("the base is too large for the app");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hash = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");

  const old = await kv.get<Current>("current", "json");
  if (old?.hash === hash) return;

  const entries = await parseBase(new TextDecoder().decode(bytes));
  if (!entries.length) throw new Error("no codes in the base");
  const before = old && (await snapshot(kv, old.hash));
  const nothingAdded = old && before && !addedCodes(before, entries).length;
  const current: Current = { hash, addedAt: nothingAdded ? old.addedAt : Math.floor(now / 1000) * 1000 };
  await kv.put(`base:${hash}`, JSON.stringify(entries)); // first: `current` must never point at nothing
  await kv.put("current", JSON.stringify(current));
}

/** News for a console whose base is `hash` and whose last notification is from `seenAt`; null if none. */
export async function newsFor(kv: KVNamespace, hash: string, seenAt: number, now = Date.now()): Promise<News | null> {
  const current = await kv.get<Current>("current", "json");
  if (!current || current.hash === hash) return null;
  // The console asks a few times a day; codes added soon after the last news wait for the next day.
  if (seenAt >= current.addedAt || now < seenAt + DAY_MS) return null;

  // A console first asks hours after it took its base, so the clock has seen that version, unless it
  // is older than the first deploy, was replaced within minutes or edited by hand.
  const before = await snapshot(kv, hash);
  if (!before) return { message: UNKNOWN_BASE_MESSAGE, addedAt: current.addedAt };

  const added = addedCodes(before, (await snapshot(kv, current.hash)) ?? []);
  return added.length ? { message: newCodesMessage(added), addedAt: current.addedAt } : null;
}
