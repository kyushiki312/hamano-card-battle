const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store"
};

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: cors });
    const url = new URL(request.url);
    if (url.pathname !== "/api/rank") return new Response("Not Found", { status: 404, headers: cors });
    const id = env.MATCHMAKER.idFromName("hamano-global-queue");
    return env.MATCHMAKER.get(id).fetch(request);
  }
};

export class Matchmaker {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.store = ctx.storage;
  }

  async fetch(request) {
    try {
      const body = await request.json();
      const result = await this.handle(body);
      return Response.json(result, { headers: cors });
    } catch (error) {
      return Response.json({ error: "対戦サーバーでエラーが発生しました。時間をおいて再試行してください。" }, { status: 500, headers: cors });
    }
  }

  async handle(b) {
    const action = b.action;
    const token = typeof b.q === "string" ? b.q : "";
    const now = Date.now();

    if (action === "create") return { q: crypto.randomUUID() };
    if (!token) throw new Error("missing player token");

    if (action === "join") return this.join(token, now);
    if (action === "poll") {
      let player = await this.store.get("player:" + token);
      if (!player) {
        const joined = await this.join(token, now);
        if (joined.status === "waiting") return joined;
        player = await this.store.get("player:" + token);
      }
      const match = await this.store.get("match:" + player.mid);
      if (!match || match.ended) return { status: "ended", messages: [], cursor: Number(b.cursor) || 0 };
      const side = player.role;
      match.last[side] = now;
      await this.store.put("match:" + player.mid, match);
      const inbox = match.messages[side] || [];
      const cursor = Math.max(0, Number(b.cursor) || 0);
      const messages = inbox.filter(m => m.seq > cursor);
      const next = messages.reduce((n, m) => Math.max(n, m.seq), cursor);
      return {
        status: "active",
        match: { id: player.mid, role: side, transport: "relay" },
        messages,
        cursor: next
      };
    }

    if (action === "data" || action === "signal") {
      const player = await this.store.get("player:" + token);
      if (!player || (b.match && b.match !== player.mid)) throw new Error("match not found");
      const key = typeof b.key === "string" ? b.key : "";
      const match = await this.store.get("match:" + player.mid);
      if (!match || match.ended) throw new Error("match ended");
      if (key && match.keys.includes(key)) return { ok: true };
      const other = player.role === "h" ? "g" : "h";
      const seq = (match.seq[other] || 0) + 1;
      match.seq[other] = seq;
      match.messages[other].push({ seq, kind: action, data: b.data || {} });
      if (match.messages[other].length > 500) match.messages[other] = match.messages[other].slice(-500);
      if (key) match.keys = [...match.keys.slice(-199), key];
      await this.store.put("match:" + player.mid, match);
      return { ok: true };
    }

    if (action === "leave") {
      const player = await this.store.get("player:" + token);
      const queue = (await this.store.get("queue")) || [];
      await this.store.put("queue", queue.filter(x => x.id !== token));
      if (player) {
        const match = await this.store.get("match:" + player.mid);
        if (match && !match.ended) {
          match.ended = true;
          await this.store.put("match:" + player.mid, match);
        }
        await this.store.delete("player:" + token);
      }
      return { ok: true };
    }
    throw new Error("unknown action");
  }

  async join(token, now) {
    const existing = await this.store.get("player:" + token);
    if (existing) {
      return { status: "active", match: { id: existing.mid, role: existing.role, transport: "relay" } };
    }

    let queue = (await this.store.get("queue")) || [];
    queue = queue.filter(x => now - x.at < 60000 && x.id !== token);
    const opponent = queue.shift();

    if (!opponent) {
      queue.push({ id: token, at: now });
      await this.store.put("queue", queue);
      return { status: "waiting", waiting: queue.length };
    }

    const mid = crypto.randomUUID();
    const match = {
      id: mid,
      h: opponent.id,
      g: token,
      ended: false,
      created: now,
      last: { h: now, g: now },
      seq: { h: 0, g: 0 },
      messages: { h: [], g: [] },
      keys: []
    };
    await this.store.put("match:" + mid, match);
    await this.store.put("player:" + opponent.id, { mid, role: "h" });
    await this.store.put("player:" + token, { mid, role: "g" });
    await this.store.put("queue", queue);
    return { status: "active", match: { id: mid, role: "g", transport: "relay" } };
  }
}
