/** Stands in for "cloudflare:workers", which exists only in the Workers runtime. */
export class DurableObject {
  constructor(
    protected ctx: unknown,
    protected env: unknown,
  ) {}
}
