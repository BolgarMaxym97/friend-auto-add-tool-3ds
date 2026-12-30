import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { bossNotification } from "../src/boss";

// boss-crypto takes only the real key, told by its MD5; the tests must not need it.
const KEY = "000102030405060708090a0b0c0d0e0f";
const REAL_MD5 = "86fbc2bb4cb703b2a4c6cc9961319926";
vi.mock("node:crypto", async (original) => {
  const real = await original<typeof import("node:crypto")>();
  const hash = (name: string) =>
    name === "md5" ? { update: () => ({ digest: () => Buffer.from(REAL_MD5, "hex") }) } : real.createHash(name);
  return { ...real, createHash: hash, default: { ...real, createHash: hash } };
});

const NOTE = { version: 7, titleId: 0x000400000fe04000n, title: "Нові коди друзів", message: "Нових кодів: 2.\nІван, Ґанна" };

const utf16 = (b: Buffer) => b.toString("utf16le").replace(/\0+$/, "");

it("is a container Pretendo's own reader accepts, addressed to the news module", async () => {
  const { decrypt3DS } = await import("@pretendonetwork/boss-crypto");
  const file = Buffer.from(await bossNotification(NOTE, KEY));
  const { payload_contents } = decrypt3DS(file, KEY); // checks both SHA-256 hashes
  expect(file.readUInt32BE(8)).toBe(file.length);
  expect(payload_contents).toHaveLength(2);
  expect(payload_contents[1]).toMatchObject({ program_id: NOTE.titleId, content_datatype: 0x00010001, ns_data_id: 1, version: 7 });
  const p = payload_contents[0]!;
  expect(p.program_id).toBe(0x0004013000003502n);
  expect(p.content_datatype).toBe(0x00020001);
  expect(p.content.readBigUInt64LE(8)).toBe(NOTE.titleId);
  expect(utf16(p.content.subarray(0x20, 0x60))).toBe(NOTE.title);
  expect(utf16(p.content.subarray(0x60))).toBe(NOTE.message);
});

it("gives the same file for the same text, and another data ID for another text", async () => {
  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  const a = sha(await bossNotification(NOTE, KEY));
  expect(sha(await bossNotification(NOTE, KEY))).toBe(a);
  expect(sha(await bossNotification({ ...NOTE, message: "інше" }, KEY))).not.toBe(a);
});

it("cuts a title that is too long, leaving its terminating zero", async () => {
  const { decrypt3DS } = await import("@pretendonetwork/boss-crypto");
  const file = Buffer.from(await bossNotification({ ...NOTE, title: "я".repeat(50) }, KEY));
  const content = decrypt3DS(file, KEY).payload_contents[0]!.content;
  expect(utf16(content.subarray(0x20, 0x60))).toBe("я".repeat(31));
});
