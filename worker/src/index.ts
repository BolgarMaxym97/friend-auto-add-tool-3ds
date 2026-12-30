/**
 * SpotPass notifications about new codes in db/friend_code.txt.
 *
 * GET /v1/news/<SHA-256 of the console's friend_code.txt>: a BOSS file naming the codes that
 * console lacks, or 304. The console asks by itself, over plain HTTP, with the app closed.
 */
import { bossNotification } from "./boss";
import { newsFor, type News } from "./news";
import { TITLE } from "./text";

export { Clock } from "./clock";

const TITLE_ID = 0x000400000fe04000n; // app/cia.rsf

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const hash = /^\/v1\/news\/([0-9a-f]{64})$/.exec(new URL(request.url).pathname)?.[1];
    if (!hash || request.method !== "GET") return new Response(null, { status: 404 });

    ctx.waitUntil(env.CLOCK.getByName("base").start());

    const seenAt = Date.parse(request.headers.get("If-Modified-Since") ?? "") || 0;
    let news: News | null = null;
    try {
      news = await newsFor(env.BASES, hash, seenAt);
    } catch (e) {
      console.error("no news:", e); // KV is down: the console asks again on its next turn
    }
    if (!news) return new Response(null, { status: 304 });

    const file = await bossNotification({ titleId: TITLE_ID, title: TITLE, message: news.message, version: news.addedAt / 1000 }, env.BOSS_AES_KEY);
    return new Response(file, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Last-Modified": new Date(news.addedAt).toUTCString(),
        "Cache-Control": "no-store",
      },
    });
  },
} satisfies ExportedHandler<Env>;
