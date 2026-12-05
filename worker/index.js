const corsHeaders = {
  "Access-Control-Allow-Origin": "https://kyushiki312.github.io",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin"
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" }
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const allowed = !origin || origin === "https://kyushiki312.github.io" ||
      origin === "http://localhost:8787" || origin === "http://127.0.0.1:8787";
    if (!allowed) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
    if (request.method !== "POST" || new URL(request.url).pathname !== "/api/rank") {
      return new Response("Not found", { status: 404, headers: corsHeaders });
    }
    const id = env.MATCHMAKER.idFromName("hamano-global-queue");
    const stub = env.MATCHMAKER.get(id);
    const upstream = await stub.fetch("https://matchmaker.internal/api/rank", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: await request.text()
    });
    const headers = new Headers(upstream.headers);
    for (const [key, value] of Object.entries(corsHeaders)) headers.set(key, value);
    return new Response(upstream.body, { status: upstream.status, headers });
  }
};

export class Matchmaker {
  constructor(state) {
    this.state = state;
    this.storage = state.storage;
    this.serial = Promise.resolve();
  }

  fetch(request) {
    const task = this.serial.then(() => this.handle(request));
    this.serial = task.catch(() => {});
    return task;
  }

  async handle(request) {
    let body;
    try { body = await request.json(); }
    catch { return json({ error: "Invalid JSON" }, 400); }

    const action = String(body.action || "");
    const token = String(body.token || "");
    const now = Date.now();
    const readMatch = async id => id ? await this.storage.get("match:" + id) : null;
    const matchView = (m, role) => ({ id: m.id, role, transport: "relay" });

    if (action === "create") {
      return json({ token: crypto.randomUUID() });
    }
    if (!token || token.length > 80) return json({ error: "認証情報がありません。検索し直してください。" }, 401);

    const queued = (await this.storage.get("waiting")) || [];
    const ownMatchId = await this.storage.get("player:" + token);
    if (action === "join") {
      if (ownMatchId) {
        const existing = await readMatch(ownMatchId);
        if (existing && !existing.ended) {
          const role = existing.players.h === token ? "h" : "g";
          return json({ status: "active", match: matchView(existing, role) });
        }
      }
      const fresh = queued.filter(x => now - x.at < 120000 && x.token !== token);
      const peer = fresh.shift();
      if (peer) {
        const id = crypto.randomUUID();
        const m = {
          id, players: { h: peer.token, g: token }, createdAt: now,
          seq: 0, messages: [], ended: false
        };
        await this.storage.put("match:" + id, m);
        await this.storage.put("player:" + peer.token, id);
        await this.storage.put("player:" + token, id);
        await this.storage.put("waiting", fresh.filter(x => x.token !== token));
        return json({ status: "active", match: matchView(m, "g") });
      }
      const waiting = fresh.filter(x => x.token !== token);
      waiting.push({ token, at: now });
      await this.storage.put("waiting", waiting);
      return json({ status: "waiting", waiting: waiting.length });
    }

    if (action === "poll") {
      const matchId = await this.storage.get("player:" + token);
      if (matchId) {
        const m = await readMatch(matchId);
        if (m) {
          const role = m.players.h === token ? "h" : "g";
          const cursor = Math.max(0, Number(body.cursor) || 0);
          const messages = m.messages.filter(x => x.seq > cursor && x.from !== role)
            .map(x => ({ seq: x.seq, kind: x.kind, data: x.data }));
          return json({
            status: m.ended ? "ended" : "active",
            match: matchView(m, role),
            messages,
            cursor: m.seq
          });
        }
      }
      const waiting = (await this.storage.get("waiting")) || [];
      const mine = waiting.find(x => x.token === token);
      if (!mine || now - mine.at > 120000) {
        await this.storage.put("waiting", waiting.filter(x => x.token !== token));
        return json({ status: "idle" });
      }
      mine.at = now;
      await this.storage.put("waiting", waiting);
      return json({ status: "waiting", waiting: waiting.length });
    }

    if (action === "data" || action === "signal") {
      const matchId = await this.storage.get("player:" + token);
      const m = await readMatch(matchId);
      if (!m || m.ended || !m.players.h && !m.players.g) return json({ error: "対戦が終了しました。" }, 409);
      const role = m.players.h === token ? "h" : m.players.g === token ? "g" : "";
      if (!role) return json({ error: "この対戦に参加していません。" }, 403);
      const key = String(body.key || "");
      if (key && m.messages.some(x => x.key === key && x.from === role)) return json({ ok: true });
      m.seq += 1;
      m.messages.push({
        seq: m.seq, from: role, kind: action === "signal" ? "signal" : "data",
        data: body.data, key, at: now
      });
      if (m.messages.length > 500) m.messages.splice(0, m.messages.length - 500);
      await this.storage.put("match:" + matchId, m);
      return json({ ok: true, cursor: m.seq });
    }

    if (action === "connected" || action === "fallback") {
      return json({ transport: "relay" });
    }

    if (action === "leave") {
      const matchId = await this.storage.get("player:" + token);
      const m = await readMatch(matchId);
      if (m && !m.ended) {
        m.ended = true;
        m.endedAt = now;
        await this.storage.put("match:" + matchId, m);
      }
      await this.storage.put("waiting", queued.filter(x => x.token !== token));
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  }
}

// redeploy trigger: retry after Cloudflare credentials were configured
