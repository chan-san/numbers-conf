import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { Env } from "./env";
import { MAX_SLIDE_CHUNKS, Room, SLIDE_CHUNK, type Result } from "./room";

export { Room };

const app = new Hono<{ Bindings: Env }>();

/** このイベント専用なのでルームは1つ */
const ROOM = "main";
const room = (env: Env) => env.ROOM.get(env.ROOM.idFromName(ROOM));

const COOKIE = "numbers2026";

function reply<T>(c: Context, r: Result<T>) {
  return r.ok ? c.json(r.data as object) : c.json({ error: r.error }, r.status);
}

/** Authorization ヘッダー、なければ Cookie のトークン */
function tokenOf(c: Context): string {
  return c.req.header("Authorization")?.replace(/^Bearer\s+/i, "") || getCookie(c, COOKIE) || "";
}

/** 端末の保存領域が消えても戻れるよう、トークンを Cookie にも持たせる */
function rememberToken(c: Context, token: string) {
  setCookie(c, COOKIE, token, { path: "/", maxAge: 60 * 60 * 24 * 3, sameSite: "Lax", secure: true, httpOnly: true });
}

function isHost(c: Context<{ Bindings: Env }>): boolean {
  const key = c.req.query("key") || c.req.header("X-Host-Key") || "";
  // HOST_KEY 未設定なら主催者機能は使えない(既定値は持たない)
  return !!c.env.HOST_KEY && key === c.env.HOST_KEY;
}

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "サーバーエラーが発生しました" }, 500);
});

// ---- 版(新しいデプロイを検知して画面を自動で読み直す) ----
app.get("/api/version", (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ v: c.env.CF_VERSION_METADATA?.id || "dev" });
});

// ---- 参加者 ----
const api = new Hono<{ Bindings: Env }>();

api.get("/players", async (c) => {
  const r = await room(c.env).players();
  return r.ok ? c.json({ players: r.data }) : reply(c, r);
});

api.post("/checkin", async (c) => {
  const body = await c.req.json<{ playerId?: unknown }>().catch(() => ({}) as { playerId?: unknown });
  const r = await room(c.env).checkin(body.playerId);
  if (r.ok) rememberToken(c, r.data.token);
  return reply(c, r);
});

api.get("/me", async (c) => {
  const r = await room(c.env).me(tokenOf(c));
  if (r.ok) rememberToken(c, r.data.token);
  return reply(c, r);
});

api.post("/logout", (c) => {
  setCookie(c, COOKIE, "", { path: "/", maxAge: 0 });
  return c.json({ ok: true });
});

api.post("/card", async (c) => {
  const body = await c.req.json<{ index?: unknown }>().catch(() => ({}) as { index?: unknown });
  return reply(c, await room(c.env).selectCard(tokenOf(c), body.index));
});

api.post("/photos", async (c) => {
  const body = await c.req.json<{ data?: unknown }>().catch(() => ({}) as { data?: unknown });
  return reply(c, await room(c.env).postPhoto(tokenOf(c), body.data));
});

api.get("/photos/:id", async (c) => {
  const dataUrl = await room(c.env).photo(c.req.param("id"));
  const m = dataUrl?.match(/^data:(image\/[a-z]+);base64,(.*)$/);
  if (!m) return c.notFound();
  const bin = Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0));
  return c.body(bin, 200, { "Content-Type": m[1], "Cache-Control": "public, max-age=31536000, immutable" });
});

api.get("/ws", async (c) => {
  if (c.req.header("Upgrade") !== "websocket") return c.text("Expected websocket", 426);
  return room(c.env).fetch(c.req.raw);
});


// ---- 登壇者: LT準備(自分のスライド) ----
api.get("/talk", async (c) => reply(c, await room(c.env).getTalk(tokenOf(c))));

api.post("/talk", async (c) => {
  const b = await c.req.json<{ title?: string; embed?: string | null; clear?: boolean }>().catch(() => ({}) as { title?: string; embed?: string | null; clear?: boolean });
  let embed: string | null | undefined = undefined;
  if (typeof b.embed === "string") {
    const id = googleId(b.embed);
    embed = id ? `https://docs.google.com/presentation/d/${id}/embed?start=false&loop=false&delayms=60000` : /^https:\/\//.test(b.embed) ? b.embed : null;
    if (!embed) return c.json({ error: "URLを入れてください" }, 400);
  }
  return reply(c, await room(c.env).updateTalk(tokenOf(c), { title: b.title, embed, clear: !!b.clear }));
});

api.post("/talk/chunk", async (c) => {
  const stub = room(c.env);
  const key = await stub.talkKey(tokenOf(c));
  if (!key) return c.json({ error: "参加情報が見つかりません" }, 401);
  await stub.putSlideChunk(key, c.req.query("upload") ?? "", Number(c.req.query("i")), await c.req.arrayBuffer());
  return c.json({ ok: true });
});

api.post("/talk/commit", async (c) => {
  const b = await c.req.json<{ upload?: string; name?: string; chunks?: number; pages?: number }>().catch(() => ({}) as { upload?: string; name?: string; chunks?: number; pages?: number });
  return reply(c, await room(c.env).commitTalk(tokenOf(c), String(b.upload ?? ""), String(b.name ?? "slides.pdf"), Number(b.chunks), Number(b.pages) || undefined));
});

api.post("/talk/google", async (c) => {
  const stub = room(c.env);
  const token = tokenOf(c);
  const key = await stub.talkKey(token);
  if (!key) return c.json({ error: "参加情報が見つかりません" }, 401);
  const b = await c.req.json<{ url?: string }>().catch(() => ({}) as { url?: string });
  const r = await importGoogle(c.env, key, String(b.url ?? ""));
  if ("error" in r) return c.json({ error: r.error }, 400);
  return reply(c, await stub.commitTalk(token, r.upload, r.name, r.chunks));
});

app.route(`/api/rooms/${ROOM}`, api);

// ---- 主催者: 集計 ----
app.get("/api/admin/stats", async (c) => {
  if (!isHost(c)) return c.json({ error: "unauthorized" }, 401);
  return c.json(await room(c.env).stats());
});

app.get("/api/admin/export", async (c) => {
  if (!isHost(c)) return c.text("unauthorized", 401);
  const kind = c.req.query("kind") || "all";
  const csv = await room(c.env).exportCsv(kind);
  return c.body(csv, 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="numbers2026-${kind}.csv"` });
});

// ---- 主催者: スライド(PDF アップロード / Googleスライド取り込み / 埋め込み) ----
const googleId = (url: string) => url.match(/\/presentation\/d\/(?:e\/)?([\w-]{10,})/)?.[1] ?? null;

app.post("/api/admin/slides/:lt/chunk", async (c) => {
  if (!isHost(c)) return c.json({ error: "unauthorized" }, 401);
  const upload = c.req.query("upload") ?? "";
  const i = Number(c.req.query("i"));
  const data = await c.req.arrayBuffer();
  await room(c.env).putSlideChunk(c.req.param("lt"), upload, i, data);
  return c.json({ ok: true });
});

app.post("/api/admin/slides/:lt/commit", async (c) => {
  if (!isHost(c)) return c.json({ error: "unauthorized" }, 401);
  const b = await c.req.json<{ upload?: string; name?: string; chunks?: number }>().catch(() => ({}) as { upload?: string; name?: string; chunks?: number });
  return reply(c, await room(c.env).commitSlide(c.req.param("lt"), String(b.upload ?? ""), String(b.name ?? "slides.pdf"), Number(b.chunks)));
});

/** Googleスライドを PDF に書き出して、1MB ずつ保存する(「リンクを知っている全員が閲覧可」にしておく) */
async function importGoogle(env: Env, key: string, url: string): Promise<{ upload: string; chunks: number; name: string } | { error: string }> {
  const id = googleId(url);
  if (!id) return { error: "GoogleスライドのURLを入れてください" };
  const res = await fetch(`https://docs.google.com/presentation/d/${id}/export/pdf`, { redirect: "follow" });
  const buf = res.ok ? await res.arrayBuffer() : null;
  const head = buf ? new TextDecoder().decode(buf.slice(0, 5)) : "";
  if (!buf || head !== "%PDF-") return { error: "取り込めませんでした。共有設定を「リンクを知っている全員」にしてください" };
  if (buf.byteLength > SLIDE_CHUNK * MAX_SLIDE_CHUNKS) return { error: "スライドが大きすぎます(40MBまで)" };
  const upload = `g${Date.now()}`;
  const stub = room(env);
  const chunks = Math.ceil(buf.byteLength / SLIDE_CHUNK);
  for (let i = 0; i < chunks; i++) await stub.putSlideChunk(key, upload, i, buf.slice(i * SLIDE_CHUNK, (i + 1) * SLIDE_CHUNK));
  return { upload, chunks, name: `Googleスライド ${id.slice(0, 8)}…` };
}

app.post("/api/admin/slides/:lt/google", async (c) => {
  if (!isHost(c)) return c.json({ error: "unauthorized" }, 401);
  const b = await c.req.json<{ url?: string }>().catch(() => ({}) as { url?: string });
  const lt = c.req.param("lt");
  const r = await importGoogle(c.env, lt, String(b.url ?? ""));
  if ("error" in r) return c.json({ error: r.error }, 400);
  return reply(c, await room(c.env).commitSlide(lt, r.upload, r.name, r.chunks));
});

/** Googleスライドをそのまま埋め込む(アニメーションや動画を使う場合。ページ送りはスライド側の操作) */
app.post("/api/admin/slides/:lt/embed", async (c) => {
  if (!isHost(c)) return c.json({ error: "unauthorized" }, 401);
  const b = await c.req.json<{ url?: string }>().catch(() => ({}) as { url?: string });
  const raw = String(b.url ?? "").trim();
  const id = googleId(raw);
  const url = id ? `https://docs.google.com/presentation/d/${id}/embed?start=false&loop=false&delayms=60000` : /^https:\/\//.test(raw) ? raw : "";
  if (!url) return c.json({ error: "URLを入れてください" }, 400);
  return reply(c, await room(c.env).setSlideEmbed(c.req.param("lt"), url));
});

/** 差し替えをやめてシードのスライドに戻す */
app.delete("/api/admin/slides/:lt", async (c) => {
  if (!isHost(c)) return c.json({ error: "unauthorized" }, 401);
  return reply(c, await room(c.env).setSlideEmbed(c.req.param("lt"), null));
});

app.get("/api/slides/:lt/:upload/:i", async (c) => {
  const data = await room(c.env).slideChunk(c.req.param("lt"), c.req.param("upload"), Number(c.req.param("i")));
  if (!data) return c.notFound();
  return c.body(data, 200, { "Content-Type": "application/octet-stream", "Cache-Control": "public, max-age=31536000, immutable" });
});

// ---- connpass の大きいプロフィール画像(ユーザーページから取って1日キャッシュ) ----
import { PARTICIPANTS } from "../seed/event";

app.get("/api/avatar/:user", async (c) => {
  const user = c.req.param("user");
  const debug = c.req.query("debug") === "1";
  const seed = PARTICIPANTS.find((p) => p.connpass === user);
  if (!seed) return c.notFound();
  const fallback = (why: string, extra: object = {}) => (debug ? c.json({ ok: false, why, ...extra }) : seed.photo ? c.redirect(seed.photo, 302) : c.notFound());
  const cache = caches.default;
  const key = new Request(new URL(`/api/avatar/v2/${user}`, c.req.url).toString());
  if (!debug) {
    const hit = await cache.match(key);
    if (hit) return hit;
  }
  try {
    const page = await fetch(`https://connpass.com/user/${encodeURIComponent(user)}/`, {
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", "Accept-Language": "ja" },
    });
    if (!page.ok) return fallback(`page ${page.status}`);
    const html = await page.text();
    // 候補: og:image と、ページ内の connpass 画像(幅つき)。参加者一覧の 36px サムネイルは除く
    const cands: { url: string; w: number; from: string }[] = [];
    const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ?? html.match(/content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
    if (og) cands.push({ url: og, w: 999, from: "og" });
    for (const m of html.matchAll(/<img[^>]+>/gi)) {
      const tag = m[0];
      const src = tag.match(/src=["']([^"']+)["']/i)?.[1];
      if (!src || !/^https:\/\/media\.connpass\.com\//.test(src)) continue;
      const w = Number(tag.match(/width=["']?(\d+)/i)?.[1] ?? 0);
      const alt = tag.match(/alt=["']([^"']*)["']/i)?.[1] ?? "";
      cands.push({ url: src, w: w || (alt === seed.name ? 500 : 1), from: `img alt=${alt}` });
    }
    const good = cands.filter((x) => /^https:\/\/media\.connpass\.com\//.test(x.url) && x.url !== seed.photo && !/static|ogp/i.test(x.url) && x.w > 40).sort((a, b) => b.w - a.w);
    if (debug) return c.json({ ok: good.length > 0, pick: good[0]?.url ?? null, cands: cands.slice(0, 20) });
    if (!good.length) return fallback("no image");
    const img = await fetch(good[0].url);
    const type = img.headers.get("Content-Type") ?? "";
    if (!img.ok || !type.startsWith("image/")) return fallback(`image ${img.status}`);
    const res = new Response(img.body, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=86400" } });
    c.executionCtx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (e) {
    return fallback(`error ${e instanceof Error ? e.message : e}`);
  }
});

// ---- ページ ----
app.get("/r/*", (c) => c.redirect("/"));

export default app;
