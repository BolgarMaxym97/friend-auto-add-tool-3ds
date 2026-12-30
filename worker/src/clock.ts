/**
 * Runs refresh() every 15 minutes. An alarm and not a cron trigger: the Workers Free plan allows
 * five cron triggers for the whole account, and they are taken.
 */
import { DurableObject } from "cloudflare:workers";
import { refresh } from "./news";

const EVERY_MS = 15 * 60 * 1000;

export class Clock extends DurableObject<Env> {
  /** Called with every console's request, so the clock starts by itself and cannot stay stopped. */
  async start(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now());
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.setAlarm(Date.now() + EVERY_MS); // first: a failure must not stop the clock
    try {
      await refresh(this.env.BASES);
    } catch (e) {
      console.error("the base is not refreshed:", e);
    }
  }
}
