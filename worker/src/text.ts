/** What the notification says. */
import type { Entry } from "./base";

export const TITLE = "Нові коди друзів";
const HOW_TO = "Відкрийте Friend Auto Add Tool і натисніть «Оновити базу», потім «Додати друзів».";
const MAX_NAMES = 10;
/** The console breaks a line after about 30 characters, in the middle of a word. */
const LINE_CHARS = 28;

export function wrap(text: string): string {
  const lines: string[] = [];
  for (const word of text.split(" ")) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= LINE_CHARS) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines.join("\n");
}

const label = ({ code, name }: Entry) => name || code.replace(/(\d{4})(?=\d)/g, "$1-");

/** `added` oldest first, as in the base; the newest are named first, as the app adds them. */
export function newCodesMessage(added: Entry[]): string {
  const names = added.slice(-MAX_NAMES).reverse().map(label).join(", ");
  const rest = added.length - MAX_NAMES;
  return `Нових кодів: ${added.length}.\n${wrap(names + (rest > 0 ? ` та ще ${rest}` : ""))}\n\n${wrap(HOW_TO)}`;
}

/** For a console whose base this Worker has never seen: there is nothing to count from. */
export const UNKNOWN_BASE_MESSAGE = `${wrap("У базі є нові коди друзів.")}\n\n${wrap(HOW_TO)}`;
