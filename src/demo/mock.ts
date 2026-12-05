/**
 * デモ版: サーバー(Workers / Durable Object)の代わりにブラウザ内で動く疑似サーバー。
 * 本番と同じ Engine を使い、fetch と WebSocket を差し替える。ボット参加者つき。
 */
import { Engine, EngineError, newGame, type EngineIO } from "../shared/engine";
import { placeholderIconDataUrl, PRESET_ICON_IDS } from "../shared/icons";
import { xAvatarUrl } from "../shared/x";
import { STAMPS, type ServerMessage } from "../shared/types";

export const ROOM_ID = "demo";

const sockets = new Set<FakeSocket>();
const icons = new Map<string, string>();
const photos = new Map<string, string>();
let pendingImage = "";
let timer: number | undefined;
const listeners: ((msg: ServerMessage) => void)[] = [];

const io: EngineIO = {
  now: () => Date.now(),
  broadcast(msg) {
    const data = JSON.stringify(msg);
    for (const s of sockets) s.deliver(data);
    for (const l of listeners) setTimeout(() => l(msg), 0);
  },
  toHost(msg) {
    const data = JSON.stringify(msg);
    for (const s of sockets) if (s.isHost) s.deliver(data);
  },
  schedule(at) {
    clearTimeout(timer);
    if (at !== null) timer = window.setTimeout(() => engine.tick(), Math.max(0, at - Date.now()));
  },
  uploadIconUrl: (pid) => icons.get(pid) ?? pendingImage,
  presetIconUrl: (id) => placeholderIconDataUrl(id),
  xIconUrl: (h) => xAvatarUrl(h),
  photoUrl: (id) => photos.get(id) ?? pendingImage,
  xConfigured: () => true,
};

const state = newGame(ROOM_ID, Date.now(), { allowManual: true });
state.intervalMs = 6000;
export const engine = new Engine(state, io);
export const HOST_KEY = state.hostKey;
engine.setPrizes([
  { name: "最新ゲーム機", emoji: "🎮", total: 1 },
  { name: "高級寿司ペア券", emoji: "🍣", total: 1 },
  { name: "ワイヤレスイヤホン", emoji: "🎧", total: 2 },
  { name: "クラフトビール箱", emoji: "🍺", total: 1 },
  { name: "お菓子どっさり", emoji: "🧸", total: 2 },
]);

// ---------- fetch ----------

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
const realFetch = globalThis.fetch?.bind(globalThis);

async function fakeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, location.href);
  if (!url.pathname.startsWith("/api/")) return realFetch(input, init);
  await new Promise((r) => setTimeout(r, 120)); // それっぽい待ち時間
  const method = (init.method ?? "GET").toUpperCase();
  const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
  const token = new Headers(init.headers).get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const path = url.pathname.replace(`/api/rooms/${ROOM_ID}`, "");
  try {
    if (method === "POST" && url.pathname === "/api/rooms") return json({ roomId: ROOM_ID, hostKey: HOST_KEY });
    if (method === "GET" && path === "") return json({ ok: true });
    if (method === "POST" && path === "/join") {
      const parsed = Engine.parseIcon(body.icon);
      if (parsed === "upload") pendingImage = String(body.icon.data ?? "");
      const res = engine.join({ name: body.name, icon: parsed === "upload" ? { kind: "upload", v: Date.now() } : parsed });
      if (parsed === "upload") icons.set(res.playerId, pendingImage);
      return json({ playerId: res.playerId, token: res.token });
    }
    if (method === "GET" && path === "/players") return json({ players: engine.publicPlayers() });
    if (method === "POST" && path === "/recover") return json(engine.recover(body.playerId, body.code));
    if (method === "GET" && path === "/me") return json(engine.me(token));
    if (method === "POST" && path === "/card") return json(engine.selectCard(token, body.index));
    if (method === "POST" && path === "/photos") {
      const p = engine.player(token);
      pendingImage = String(body.data ?? "");
      const ph = engine.addPhoto(p.id);
      photos.set(ph.id, pendingImage);
      return json(ph);
    }
    return json({ error: "not found" }, 404);
  } catch (e) {
    if (e instanceof EngineError) return json({ error: e.message }, e.status);
    throw e;
  }
}

// ---------- WebSocket ----------

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 0;
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  private playerId: string | null;
  private host: boolean;
  get isHost() {
    return this.host;
  }

  constructor(url: string) {
    const u = new URL(url, location.href);
    const token = u.searchParams.get("token");
    this.playerId = token ? engine.playerIdByToken(token) : null;
    this.host = engine.isHost(u.searchParams.get("host"));
    setTimeout(() => {
      this.readyState = 1;
      sockets.add(this);
      this.onopen?.(new Event("open"));
      this.deliver(JSON.stringify(engine.snapshot()));
      if (this.host) {
        this.deliver(JSON.stringify({ type: "codes", codes: engine.codes() }));
        this.deliver(JSON.stringify({ type: "xstatus", x: engine.xStatus() }));
      }
    }, 150);
  }

  deliver(data: string) {
    if (this.readyState !== 1) return;
    setTimeout(() => this.onmessage?.(new MessageEvent("message", { data })), 0);
  }

  send(raw: string) {
    const msg = JSON.parse(raw);
    if (msg.type === "ping") return this.deliver('{"type":"pong"}');
    try {
      if (this.host) {
        if (msg.type === "host:start") engine.start();
        else if (msg.type === "host:hold") engine.setHold(!!msg.hold);
        else if (msg.type === "host:release") engine.release();
        else if (msg.type === "host:interval") engine.setInterval(msg.ms);
        else if (msg.type === "host:prizes") engine.setPrizes(msg.prizes);
        else if (msg.type === "host:x") engine.setX(msg.query, msg.enabled, msg.ng);
        else if (msg.type === "host:xhide") engine.hideX(msg.id);
        return;
      }
      const pid = this.playerId;
      if (!pid) return;
      if (msg.type === "stamp") engine.stamp(pid, msg.stamp);
      else if (msg.type === "comment") engine.comment(pid, msg.text);
      else if (msg.type === "mark") engine.mark(pid, Number(msg.number), !!msg.on);
      else if (msg.type === "prizePref") engine.setPrizePref(pid, msg.prizeId);
      else if (msg.type === "claim") engine.claim(pid, String(msg.prizeId));
    } catch (e) {
      if (e instanceof EngineError) this.deliver(JSON.stringify({ type: "error", message: e.message }));
      else throw e;
    }
  }

  close() {
    this.readyState = 3;
    sockets.delete(this);
  }
}

export function install() {
  globalThis.fetch = fakeFetch as typeof fetch;
  (globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeSocket;
}

// ---------- ボット ----------

const BOT_NAMES = ["みゆ", "けんた", "Rin", "ゆうき", "ぽん", "Sora"];
const COMMENTS = ["よろしく〜！", "その数字ちょうだい🙏", "このカード強そう", "うおおお", "ドキドキしてきた", "まだ0個…", "FREEだけ光ってる", "次こそ！", "盛り上がってる〜", "神引き来い", "リーチ欲しい", "景品なに狙ってる？"];
const LOBBY_COMMENTS = ["乾杯〜🍻", "まだ始まらない？", "写真撮ったよ！", "今日の景品やばい", "絶対ゲーム機とる"];
const PHOTO_CAPTIONS: [string, string, string][] = [
  ["🍻", "かんぱーい", "#ff2bd6"],
  ["🎂", "おめでとう！", "#00c2ff"],
  ["📸", "集合写真", "#8a5bff"],
];

const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];

function fakePhoto([emoji, text, color]: [string, string, string]): string {
  try {
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 480;
    const g = c.getContext("2d")!;
    const grad = g.createLinearGradient(0, 0, 640, 480);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "#ffe600");
    g.fillStyle = grad;
    g.fillRect(0, 0, 640, 480);
    g.font = "200px serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(emoji, 320, 210);
    g.font = "bold 56px sans-serif";
    g.fillStyle = "#000";
    g.fillText(text, 320, 400);
    return c.toDataURL("image/jpeg", 0.8);
  } catch {
    return "";
  }
}

// ---------- Xの投稿(デモではサンプルを生成。本番は X API で検索) ----------

const X_SAMPLES: [string, string, string][] = [
  ["LT太郎", "lt_taro", "{q} はじまった！会場あったまってる🔥"],
  ["ゆるエンジニア", "yuru_eng", "ビンゴのカード、数字のフォントかっこよすぎん？ {q}"],
  ["もちこ", "mochiko_dev", "景品ゲーム機ほしい〜〜 {q}"],
  ["Kazu", "kazu_ltk", "スタンプ連打してたら指つった {q}"],
  ["はるか", "haruka_pm", "リーチから3回連続でハズれてる… {q}"],
  ["たけし", "takeshi_sre", "写真あげといた📸 {q}"],
  ["Mina", "mina_design", "投影画面のホログラムきれい✨ {q}"],
];

export function startXSamples() {
  engine.setX("#LTK", true, []);
  let i = 0;
  const tick = () => {
    const x = engine.state.x;
    if (x.enabled && x.query && engine.state.phase !== "finished") {
      const n = 1 + Math.floor(Math.random() * 2);
      const posts = Array.from({ length: n }, () => {
        const [name, username, text] = X_SAMPLES[i % X_SAMPLES.length];
        const id = `sample-${Date.now()}-${i++}`;
        return {
          id,
          text: text.replace("{q}", x.query),
          name: `${name}(サンプル)`,
          username,
          avatar: placeholderIconDataUrl(1 + ((i * 5) % 42)),
          media: i % 4 === 0 ? fakePhoto(PHOTO_CAPTIONS[i % PHOTO_CAPTIONS.length]) : null,
          at: Date.now(),
          url: `https://x.com/${username}`,
        };
      });
      engine.addXPosts(posts, null);
    }
    setTimeout(tick, 12000);
  };
  setTimeout(tick, 5000);
}

export function startBots() {
  const bots: { id: string; token: string }[] = [];
  const icons = [...PRESET_ICON_IDS].sort(() => Math.random() - 0.5);
  BOT_NAMES.forEach((name, i) => {
    setTimeout(() => {
      const res = engine.join({ name, icon: { kind: "preset", id: icons[i] } });
      bots.push({ id: res.playerId, token: res.token });
      setTimeout(() => {
        engine.selectCard(res.token, Math.floor(Math.random() * 5));
        const prizes = engine.state.prizes;
        if (prizes.length) engine.setPrizePref(res.playerId, pick(prizes).id);
      }, 1200 + Math.random() * 2500);
      // 開始前に写真を投稿するボット
      if (i < PHOTO_CAPTIONS.length) {
        setTimeout(() => {
          if (engine.state.phase !== "lobby") return;
          pendingImage = fakePhoto(PHOTO_CAPTIONS[i]);
          const ph = engine.addPhoto(res.playerId);
          photos.set(ph.id, pendingImage);
        }, 4000 + i * 9000);
      }
    }, 500 + i * 1500);
  });

  // スタンプ・コメント
  const chatter = () => {
    if (bots.length && engine.state.phase !== "finished") {
      const b = pick(bots);
      const r = Math.random();
      if (r < 0.3) engine.comment(b.id, pick(engine.state.phase === "lobby" ? LOBBY_COMMENTS : COMMENTS));
      else engine.stamp(b.id, pick(STAMPS));
    }
    setTimeout(chatter, 1800 + Math.random() * 3000);
  };
  setTimeout(chatter, 3000);

  // ビンゴしたボットは少し迷ってから景品を取る
  listeners.push((msg) => {
    if (msg.type !== "bingo") return;
    for (const id of msg.playerIds) {
      const bot = bots.find((b) => b.id === id);
      if (!bot) continue;
      setTimeout(() => {
        const p = engine.state.players[id];
        const avail = engine.state.prizes.filter((z) => z.winners.length < z.total);
        if (!avail.length || p.prizeId) return;
        const want = avail.find((z) => z.id === p.prizePref) ?? pick(avail);
        try {
          engine.claim(id, want.id);
        } catch {
          /* 先を越された */
        }
      }, 3500 + Math.random() * 4000);
    }
  });
}
