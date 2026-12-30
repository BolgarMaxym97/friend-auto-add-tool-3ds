import { createHash } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { addedCodes, parseBase } from "../src/base";
import worker, { Clock } from "../src/index";
import { refresh } from "../src/news";
import { newCodesMessage, wrap } from "../src/text";

const LIZA = "1305-5628-2027|liza\n";
const VAFLIK = "2204-1225-1663|vaflik\n";
const NAMELESS = "0096-2444-4374\n";

let kv: Map<string, string>;
let env: Env;
let started: number;
let github: string | number; // the file, or an error status
const T0 = Date.parse("2027-01-01T10:00:00.500Z");

beforeEach(() => {
  kv = new Map();
  started = 0;
  env = {
    BOSS_AES_KEY: "000102030405060708090a0b0c0d0e0f",
    BASES: {
      get: async (k: string) => JSON.parse(kv.get(k) ?? "null"),
      put: async (k: string, v: string) => void kv.set(k, v),
    },
    CLOCK: { getByName: () => ({ start: async () => void started++ }) },
  } as unknown as Env;
  vi.useFakeTimers({ now: T0, toFake: ["Date"] });
  vi.stubGlobal("fetch", async () =>
    typeof github === "number" ? new Response("no", { status: github }) : new Response(github),
  );
});

const hashOf = (text: string) => createHash("sha256").update(text).digest("hex");
const tick = async (text: string | number, at: number) => {
  vi.setSystemTime(at);
  github = text;
  await refresh(env.BASES);
};
const ctx = { waitUntil: () => {} } as unknown as ExecutionContext;
const ask = (base: string, seen?: string | null) =>
  worker.fetch!(
    new Request(`http://worker/v1/news/${hashOf(base)}`, { headers: seen ? { "If-Modified-Since": seen } : {} }) as never,
    env,
    ctx,
  );

it("reads the base as the app does (the example of core_test.c)", async () => {
  const entries = await parseBase(
    "\uFEFF# comment\r\n\r\n1305-5628-2027|liza\r\n  2204 1225 1663 | vaflik  \n0096-2444-4374\nnot a code\n" +
      "2204-1225-1664|bad checksum\n1305-5628-2027|dupe\n3274-3533-0296|Олександрович-Довге\n3274-3533-029",
  );
  expect(entries).toEqual([
    { code: "130556282027", name: "liza" },
    { code: "220412251663", name: "vaflik" },
    { code: "009624444374", name: "" },
    { code: "327435330296", name: "Олександро" },
  ]);
});

it("finds a code added in the middle, and ignores a removed or renamed one", async () => {
  const before = await parseBase(LIZA + VAFLIK);
  expect(addedCodes(before, await parseBase(LIZA + NAMELESS + VAFLIK)).map((e) => e.code)).toEqual(["009624444374"]);
  expect(addedCodes(before, await parseBase("1305-5628-2027|Ліза\n"))).toEqual([]);
});

it("names the newest ten first and breaks lines between words", () => {
  const added = Array.from({ length: 12 }, (_, i) => ({ code: "009624444374", name: i === 11 ? "" : `Ім'я${i}` }));
  const message = newCodesMessage(added);
  expect(message).toMatch(/^Нових кодів: 12\.\n0096-2444-4374, Ім'я10,/);
  expect(message.replaceAll("\n", " ")).toContain("Ім'я2 та ще 2");
  expect(message).not.toContain("Ім'я1,");
  for (const line of message.split("\n")) expect(line.length).toBeLessThanOrEqual(28);
  expect(wrap("a b")).toBe("a b");
});

it("tells a console once about each addition, and nothing when it is up to date", async () => {
  await tick(LIZA, T0);
  expect((await ask(LIZA)).status).toBe(304);

  await tick(LIZA + VAFLIK, T0 + 60_000);
  const first = await ask(LIZA);
  expect(first.status).toBe(200);
  const seen = first.headers.get("Last-Modified");
  expect(seen).toBe("Fri, 01 Jan 2027 10:01:00 GMT");
  expect((await ask(LIZA, seen)).status).toBe(304);
  expect((await ask(LIZA + VAFLIK)).status).toBe(304);

  // another code the same day waits until a day has passed
  await tick(LIZA + VAFLIK + NAMELESS, T0 + 120_000);
  expect((await ask(LIZA, seen)).status).toBe(304);
  vi.setSystemTime(T0 + 60_000 + 24 * 3600_000);
  expect((await ask(LIZA, seen)).status).toBe(200);
});

it("does not repeat itself after a rename, a comment or a removal", async () => {
  await tick(LIZA, T0);
  await tick(LIZA + VAFLIK, T0 + 60_000);
  const seen = (await ask(LIZA)).headers.get("Last-Modified");
  await tick("# hi\n" + LIZA + "2204-1225-1663|Вафлик\n", T0 + 120_000);
  expect((await ask(LIZA, seen)).status).toBe(304);
  await tick(VAFLIK, T0 + 180_000);
  expect((await ask(LIZA, seen)).status).toBe(304);
});

it("tells a console with an unknown base once, without numbers, and never asks GitHub for it", async () => {
  expect((await ask(NAMELESS)).status).toBe(304); // before the first tick
  await tick(LIZA, T0);
  github = 500;
  const unknown = await ask(NAMELESS);
  expect(unknown.status).toBe(200);
  expect((await ask(NAMELESS, unknown.headers.get("Last-Modified"))).status).toBe(304);
});

it.each([500, "", "no codes here", "x".repeat(65 * 1024)])("keeps the old base when GitHub gives %.20s", async (bad) => {
  await tick(LIZA, T0);
  const before = new Map(kv);
  await expect(tick(bad, T0 + 60_000)).rejects.toThrow();
  expect(kv).toEqual(before);
  expect((await ask(LIZA)).status).toBe(304);
});

it("answers 404 to anything else", async () => {
  const get = (path: string) => worker.fetch!(new Request(`http://worker${path}`) as never, env, ctx);
  for (const path of ["/", "/spike/1", "/v1/news/", "/v1/news/xyz"]) expect((await get(path)).status).toBe(404);
});

it("keeps its own time: each request starts the clock, and GitHub being down does not stop it", async () => {
  await ask(LIZA);
  expect(started).toBe(1);

  let alarm: number | null = null;
  const storage = { getAlarm: async () => alarm, setAlarm: async (at: number) => void (alarm = at) };
  const clock = new Clock({ storage } as unknown as DurableObjectState, env);
  await clock.start();
  expect(alarm).toBe(T0);
  github = 500;
  await clock.alarm();
  expect(alarm).toBe(T0 + 15 * 60_000);
  await clock.start(); // running already: left alone
  expect(alarm).toBe(T0 + 15 * 60_000);
  github = LIZA;
  await clock.alarm();
  expect((await ask(LIZA)).status).toBe(304);
  expect(kv.has("current")).toBe(true);
});
