import { DurableObject } from "cloudflare:workers";
import { Engine, EngineError, newGame, type EngineIO, type GameState, type RecordKind } from "../shared/engine";
import { searchRecent, XApiError } from "../shared/xsearch";
import { DemoPilot } from "../shared/demo-pilot";
import { CHEERS } from "../seed/event";
import { MAX_PHOTO_BYTES, type ClientMessage, type MeResponse, type PhotoItem, type PublicPlayer, type ServerMessage } from "../shared/types";
import type { Env } from "./env";
type MeTalk = import("../shared/types").Talk;

interface Attachment {
  playerId: string | null;
  host: boolean;
}

export type ErrorStatus = 400 | 401 | 404 | 409;

/** RPC越しでは独自例外のプロパティが失われるため、結果を値で返す */
export type Result<T> = { ok: true; data: T } | { ok: false; status: ErrorStatus; error: string };

async function wrap<T>(fn: () => Promise<T> | T): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof EngineError) return { ok: false, status: e.status, error: e.message };
    throw e;
  }
}

// 1接続あたりのレート制限: WINDOW ms の間に RATE_MAX 件まで
const RATE_WINDOW = 5000;
const RATE_MAX = 10; // コメント・応援・スパチャ
const STAMP_RATE_MAX = 30; // スタンプは連打OK(1人 毎秒6回まで)
const X_POLL_MS = 30000;
export const SLIDE_CHUNK = 1024 * 1024;
export const MAX_SLIDE_CHUNKS = 40; // 40MB まで

/**
 * イベントで1つだけ使う Durable Object。データは内蔵の SQLite に保存する。
 *  - state:        進行状態(JSON)
 *  - events:       集計用の出来事ログ(チェックイン・応援・コメント・スタンプ・ポイント…)
 *  - participants: 参加者(シード + チェックイン時刻・ポイント)
 *  - photos:       投稿された写真
 */
export class Room extends DurableObject<Env> {
  private engine!: Engine;
  private rate = new Map<WebSocket, number[]>();
  private stampRate = new Map<WebSocket, number[]>();
  private drawAt: number | null = null;
  private xNextAt: number | null = null;
  private demoNextAt: number | null = null;
  private pilot!: DemoPilot;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private dirtyPlayers = new Set<string>();
  private lastMirror = 0;
  private alarmAt: number | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // ping には DO を起こさずに自動で pong を返す(接続の生存確認用)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}'));
    ctx.blockConcurrencyWhile(async () => {
      const sql = ctx.storage.sql;
      sql.exec(`CREATE TABLE IF NOT EXISTS state (k TEXT PRIMARY KEY, v TEXT NOT NULL)`);
      // AUTOINCREMENT は連番表(sqlite_sequence)への書き込みが毎回増えるので使わない(旧テーブルは作り直す)
      const old = sql.exec<{ sql: string }>(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'events'`).toArray()[0];
      if (old?.sql.includes("AUTOINCREMENT")) sql.exec(`DROP TABLE events`);
      sql.exec(`CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, player_id TEXT, value TEXT, num INTEGER)`);
      // インデックスは書き込み行数が倍になるので作らない(無料枠: 1日10万行)
      sql.exec(`DROP INDEX IF EXISTS events_kind`);
      sql.exec(`CREATE TABLE IF NOT EXISTS participants (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT, checked_in_at INTEGER, points INTEGER NOT NULL DEFAULT 0)`);
      sql.exec(`CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, data TEXT NOT NULL)`);
      sql.exec(`CREATE TABLE IF NOT EXISTS slides (lt TEXT NOT NULL, upload TEXT NOT NULL, i INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (lt, upload, i))`);
      const row = sql.exec<{ v: string }>(`SELECT v FROM state WHERE k = 'game'`).toArray()[0];
      let state: GameState | null = null;
      try {
        state = row ? (JSON.parse(row.v) as GameState) : null;
      } catch {
        state = null;
      }
      if (!state || state.version !== 2) state = newGame(Date.now());
      this.engine = new Engine(state, this.io());
      this.pilot = new DemoPilot(this.engine, () => this.liveIds());
      this.drawAt = state.phase === "playing" && !state.hold ? state.nextDrawAt : null;
      // 起動のたび(休止からの復帰を含む)に書き込むと行数がかさむので、変化があったときだけ保存
      if (!row || JSON.stringify(this.engine.state) !== row.v) this.flush(true);
    });
  }

  private io(): EngineIO {
    return {
      now: () => Date.now(),
      broadcast: (msg) => this.broadcast(msg),
      toHost: (msg) => this.broadcast(msg, true),
      schedule: (at) => {
        this.drawAt = at;
        this.arm();
      },
      iconUrl: (path) => path,
      photoUrl: (id) => `/api/rooms/main/photos/${id}`,
      xConfigured: () => !!this.env.X_BEARER_TOKEN,
      record: (kind, playerId, value, num) => this.record(kind, playerId, value, num),
    };
  }

  /** 書き込み(行数を数える: 無料枠は1日10万行) */
  private write(query: string, ...args: (string | number | null | ArrayBuffer)[]) {
    try {
      const c = this.ctx.storage.sql.exec(query, ...args);
      c.toArray();
      this.usage.rows += c.rowsWritten;
    } catch (err) {
      // 無料枠の上限などで書き込めなくても、画面の進行(スタンプ・ビンゴ等)は止めない
      this.usage.errors++;
      this.usage.lastError = err instanceof Error ? err.message : String(err);
      console.error("write failed", err);
    }
  }
  private usage = { since: Date.now(), rows: 0, alarms: 0, messages: 0, errors: 0, lastError: "" };

  private record(kind: RecordKind, playerId: string | null, value: string, num?: number) {
    if (playerId && (kind === "points" || kind === "checkin")) this.dirtyPlayers.add(playerId);
    // ポイントは参加者テーブル、スタンプは種類ごとの回数(state)に持つので、ログには残さない(書き込み行数の節約)
    if (kind === "points" || kind === "stamp") return;
    this.write(`INSERT INTO events (at, kind, player_id, value, num) VALUES (?, ?, ?, ?, ?)`, Date.now(), kind, playerId, value, num ?? null);
  }

  /** 状態の保存(連打されても書き込みは3秒に1回までに間引く) */
  private save() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.flush(), 3000);
  }

  private flush(allPlayers = false) {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const sql = this.ctx.storage.sql;
    const s = this.engine.state;
    this.write(`INSERT INTO state (k, v) VALUES ('game', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, JSON.stringify(s));
    // 参加者テーブル(ポイント)の反映は60秒に1回まで。進行状態は state に毎回入っている
    const now = Date.now();
    if (!allPlayers && now - this.lastMirror < 60000) return;
    this.lastMirror = now;
    const ids = allPlayers ? Object.keys(s.players) : [...this.dirtyPlayers];
    for (const id of ids) {
      const p = s.players[id];
      if (!p) continue;
      this.write(
        `INSERT INTO participants (id, name, icon, checked_in_at, points) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, icon = excluded.icon, checked_in_at = excluded.checked_in_at, points = excluded.points`,
        p.id,
        p.name,
        p.icon,
        p.checkedInAt,
        p.points,
      );
    }
    if (allPlayers) {
      const keep = Object.keys(s.players);
      for (const r of sql.exec<{ id: string }>(`SELECT id FROM participants`).toArray()) if (!keep.includes(r.id)) this.write(`DELETE FROM participants WHERE id = ?`, r.id);
    }
    this.dirtyPlayers.clear();
  }

  // ---------- RPC ----------

  players(): Promise<Result<PublicPlayer[]>> {
    return wrap(() => this.engine.publicPlayers());
  }

  checkin(playerId: unknown): Promise<Result<MeResponse>> {
    return wrap(() => {
      const r = this.engine.checkin(playerId);
      this.lastMirror = 0; // チェックインはすぐ参加者テーブルへ
      this.flush();
      return r;
    });
  }

  me(token: string): Promise<Result<MeResponse>> {
    return wrap(() => this.engine.me(token));
  }

  selectCard(token: string, index: unknown): Promise<Result<MeResponse>> {
    return wrap(() => {
      const r = this.engine.selectCard(token, index);
      this.flush();
      return r;
    });
  }

  postPhoto(token: string, data: unknown): Promise<Result<PhotoItem>> {
    return wrap(() => {
      const engine = this.engine;
      const p = engine.player(token);
      const img = validateImage(data, MAX_PHOTO_BYTES, "写真");
      const before = engine.state.photos.map((x) => x.id);
      const photo = engine.addPhoto(p.id);
      const sql = this.ctx.storage.sql;
      this.write(`INSERT INTO photos (id, data) VALUES (?, ?)`, photo.id, img);
      for (const id of engine.droppedPhotos(before)) this.write(`DELETE FROM photos WHERE id = ?`, id);
      this.save();
      return photo;
    });
  }

  // ---------- スライド(PDF を 1MB ずつ分けて保存) ----------

  async putSlideChunk(lt: string, upload: string, i: number, data: ArrayBuffer): Promise<void> {
    if (!/^[\w-]{1,40}$/.test(upload) || !(i >= 0 && i < MAX_SLIDE_CHUNKS) || data.byteLength > SLIDE_CHUNK) throw new Error("bad chunk");
    this.write(`INSERT OR REPLACE INTO slides (lt, upload, i, data) VALUES (?, ?, ?, ?)`, lt, upload, i, data);
  }

  /** 分割アップロードの確定(target: LT枠のid か、登壇者 "p:参加者ID") */
  private commitChunks(key: string, upload: string, chunks: number) {
    const sql = this.ctx.storage.sql;
    const n = sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM slides WHERE lt = ? AND upload = ?`, key, upload).one().n;
    if (n !== chunks || n === 0) throw new EngineError(400, `アップロードが途中で切れました(${n}/${chunks})。もう一度試してください`);
    // 古いスライドは消す
    this.write(`DELETE FROM slides WHERE lt = ? AND upload != ?`, key, upload);
  }

  commitSlide(lt: string, upload: string, name: string, chunks: number, pages?: number): Promise<Result<{ ok: true }>> {
    return wrap(() => {
      this.commitChunks(lt, upload, chunks);
      this.engine.setSlide(lt, { kind: "pdf", upload, name: name.slice(0, 80), chunks, pages: pages && pages > 0 ? Math.floor(pages) : undefined });
      this.flush();
      return { ok: true as const };
    });
  }

  // ---------- 登壇者の準備 ----------

  /** トークン → 参加者ID(登壇者のアップロードの認可) */
  async talkKey(token: string): Promise<string | null> {
    const pid = this.engine.playerIdByToken(token);
    return pid ? `p:${pid}` : null;
  }

  commitTalk(token: string, upload: string, name: string, chunks: number, pages?: number): Promise<Result<MeTalk>> {
    return wrap(() => {
      const pid = this.engine.player(token).id;
      this.commitChunks(`p:${pid}`, upload, chunks);
      const t = this.engine.setTalk(pid, { slide: { kind: "pdf", upload, name: name.slice(0, 80), chunks, pages: pages && pages > 0 ? Math.floor(pages) : undefined } });
      this.flush();
      return t;
    });
  }

  updateTalk(token: string, patch: { title?: string; embed?: string | null; clear?: boolean }): Promise<Result<MeTalk>> {
    return wrap(() => {
      const pid = this.engine.player(token).id;
      if (patch.clear) this.write(`DELETE FROM slides WHERE lt = ?`, `p:${pid}`);
      const t = this.engine.setTalk(pid, {
        title: patch.title,
        slide: patch.clear ? null : patch.embed ? { kind: "embed", url: patch.embed } : undefined,
      });
      this.flush();
      return t;
    });
  }

  getTalk(token: string): Promise<Result<MeTalk>> {
    return wrap(() => {
      const pid = this.engine.player(token).id;
      return this.engine.state.talks?.[pid] ?? { title: "", slide: null, updatedAt: 0 };
    });
  }

  async slideChunk(lt: string, upload: string, i: number): Promise<ArrayBuffer | null> {
    const row = this.ctx.storage.sql.exec<{ data: ArrayBuffer }>(`SELECT data FROM slides WHERE lt = ? AND upload = ? AND i = ?`, lt, upload, i).toArray()[0];
    return row?.data ?? null;
  }

  setSlideEmbed(lt: string, url: string | null): Promise<Result<{ ok: true }>> {
    return wrap(() => {
      if (url === null) this.write(`DELETE FROM slides WHERE lt = ?`, lt);
      this.engine.setSlide(lt, url ? { kind: "embed", url } : null);
      this.flush();
      return { ok: true as const };
    });
  }

  async photo(id: string): Promise<string | null> {
    return this.ctx.storage.sql.exec<{ data: string }>(`SELECT data FROM photos WHERE id = ?`, id).toArray()[0]?.data ?? null;
  }

  /** 集計(主催者用) */
  async stats(): Promise<unknown> {
    const sql = this.ctx.storage.sql;
    const count = (kind: string) => sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM events WHERE kind = ?`, kind).one().n;
    const byValue = (kind: string) =>
      sql.exec<{ value: string; n: number; people: number }>(`SELECT value, COUNT(*) AS n, COUNT(DISTINCT player_id) AS people FROM events WHERE kind = ? GROUP BY value ORDER BY n DESC`, kind).toArray();
    const cheerText = new Map(CHEERS.map((c) => [c.id, `${c.emoji} ${c.text}`]));
    return {
      generatedAt: new Date().toISOString(),
      // このサーバー起動以降の目安(無料枠: 書き込み 10万行/日・リクエスト 10万/日、UTC 0時=日本9時にリセット)
      usage: {
        since: new Date(this.usage.since).toISOString(),
        rowsWritten: this.usage.rows,
        alarms: this.usage.alarms,
        wsMessages: this.usage.messages,
        writeErrors: this.usage.errors,
        lastWriteError: this.usage.lastError || null,
      },
      dbSizeBytes: this.ctx.storage.sql.databaseSize,
      participants: sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM participants`).one().n,
      checkins: sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM participants WHERE checked_in_at IS NOT NULL`).one().n,
      counts: { stamp: this.engine.state.totals.stamps, comment: count("comment"), cheer: count("cheer"), superchat: count("superchat"), photo: count("photo"), bingo: count("bingo") },
      cheers: byValue("cheer").map((r) => ({ id: r.value, text: cheerText.get(r.value) ?? r.value, count: r.n, people: r.people })),
      stamps: Object.entries(this.engine.state.totals.stampKinds ?? {})
        .map(([value, n]) => ({ value, n }))
        .sort((a, b) => b.n - a.n),
      ranking: sql.exec(`SELECT id, name, points FROM participants ORDER BY points DESC LIMIT 20`).toArray(),
    };
  }

  /** CSV 出力(主催者用) */
  async exportCsv(kind: string): Promise<string> {
    const rows = this.ctx.storage.sql
      .exec<{ at: number; kind: string; player_id: string | null; name: string | null; value: string | null; num: number | null }>(
        `SELECT e.at, e.kind, e.player_id, p.name, e.value, e.num FROM events e LEFT JOIN participants p ON p.id = e.player_id
         WHERE (? = 'all' OR e.kind = ?) ORDER BY e.id`,
        kind,
        kind,
      )
      .toArray();
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = ["time,kind,player_id,name,value,num", ...rows.map((r) => [new Date(r.at).toISOString(), r.kind, r.player_id, r.name, r.value, r.num].map(esc).join(","))];
    return "﻿" + lines.join("\n");
  }

  async alarm(): Promise<void> {
    const e = this.engine;
    const now = Date.now();
    this.usage.alarms++;
    if (this.drawAt === null) this.drawAt = e.state.nextDrawAt;
    if (this.xNextAt !== null && now >= this.xNextAt - 50) {
      this.xNextAt = null;
      await this.pollX();
    }
    if (this.demoNextAt !== null && now >= this.demoNextAt - 50) {
      this.demoNextAt = null;
      this.pilot.tick(now);
    }
    e.tick();
    this.alarmAt = null; // 発火したアラームは消えている
    this.arm();
    this.save();
  }

  /** 実際に画面を開いている参加者(デモのボットはこの人たちに成りすまさない) */
  private liveIds(): Set<string> {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a?.playerId) ids.add(a.playerId);
    }
    return ids;
  }

  private hostConnected(): boolean {
    return this.ctx.getWebSockets().some((ws) => (ws.deserializeAttachment() as Attachment | null)?.host);
  }

  /** 主催者画面が開いている間だけ X を取りにいく(料金は取得件数ぶん) */
  private async pollX() {
    const e = this.engine;
    if (!e.xActive() || !this.hostConnected()) return;
    const x = e.state.x;
    try {
      const r = await searchRecent({ token: this.env.X_BEARER_TOKEN!, query: x.query, sinceId: x.sinceId, base: this.env.X_API_BASE });
      e.addXPosts(r.posts, r.newestId);
    } catch (err) {
      e.xError(err instanceof XApiError ? err.message : "Xの取得に失敗しました");
    }
    this.xNextAt = Date.now() + X_POLL_MS;
  }

  private arm() {
    if (this.engine?.xActive() && this.hostConnected()) this.xNextAt ??= Date.now() + 500;
    else this.xNextAt = null;
    if (this.pilot && this.pilot.mode !== "off") this.demoNextAt ??= this.pilot.nextAt(Date.now());
    else this.demoNextAt = null;
    const at = [this.drawAt, this.xNextAt, this.demoNextAt].filter((v): v is number => v !== null);
    // setAlarm も1回=1行の書き込みとして数えられるので、同じ時刻なら設定し直さない
    const next = at.length ? Math.min(...at) : null;
    if (next === this.alarmAt) return;
    this.alarmAt = next;
    this.usage.rows++;
    const fail = (err: unknown) => {
      this.usage.errors++;
      this.usage.lastError = err instanceof Error ? err.message : String(err);
      this.alarmAt = null;
    };
    if (next !== null) this.ctx.storage.setAlarm(next).catch(fail);
    else this.ctx.storage.deleteAlarm().catch(fail);
  }

  // ---------- WebSocket ----------

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected websocket", { status: 426 });
    const engine = this.engine;
    const url = new URL(request.url);
    const token = url.searchParams.get("token");
    const hostKey = url.searchParams.get("host");

    let attachment: Attachment;
    const pid = token ? engine.playerIdByToken(token) : null;
    if (pid) attachment = { playerId: pid, host: false };
    else if (hostKey && this.env.HOST_KEY && hostKey === this.env.HOST_KEY) attachment = { playerId: null, host: true };
    else return new Response("Unauthorized", { status: 401 });

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);
    server.send(JSON.stringify(engine.snapshot()));
    if (attachment.host) {
      server.send(JSON.stringify({ type: "xstatus", x: engine.xStatus() } satisfies ServerMessage));
      this.arm(); // X の取得を再開
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string" || raw.length > 20000) return;
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att) return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    this.usage.messages++;
    if (msg.type === "ping") return;
    const e = this.engine;

    try {
      if (att.host) {
        switch (msg.type) {
          case "host:scene":
            e.setScene(msg.scene);
            break;
          case "host:lt":
            e.lt(msg);
            break;
          case "host:break":
            e.startBreak(msg.minutes);
            break;
          case "host:kanpai":
            e.kanpai();
            break;
          case "host:start":
            e.start();
            break;
          case "host:hold":
            e.setHold(!!msg.hold);
            break;
          case "host:release":
            e.release();
            break;
          case "host:interval":
            e.setInterval(msg.ms);
            break;
          case "host:prizes":
            e.setPrizes(msg.prizes);
            break;
          case "host:x":
            e.setX(msg.query, msg.enabled, msg.ng);
            this.xNextAt = null;
            this.arm();
            break;
          case "host:xhide":
            e.hideX(msg.id);
            break;
          case "host:demo":
            this.pilot.setMode(msg.mode, Date.now(), Number(msg.speed) || 1);
            this.demoNextAt = null;
            this.arm();
            break;
          case "host:prizeshow":
            e.setPrizeShow(!!msg.open, msg.index);
            break;
          case "host:lineup":
            e.setLineup(msg.lineup);
            break;
          case "host:ltpages":
            e.setPages(String(msg.id), msg.pages);
            break;
          case "host:reset":
            if (msg.confirm !== "RESET") return;
            this.resetData();
            return;
        }
        this.save();
        return;
      }
      const pid = att.playerId;
      if (!pid || !e.state.players[pid]) return;
      switch (msg.type) {
        case "stamp":
        case "comment":
        case "cheer":
        case "superchat":
          if (!(msg.type === "stamp" ? this.allow(ws, this.stampRate, STAMP_RATE_MAX) : this.allow(ws, this.rate, RATE_MAX))) {
            // スタンプの上限超えは黙って捨てる(連打中にエラー表示を出し続けない)
            if (msg.type !== "stamp") this.send(ws, { type: "error", message: "送信が速すぎます。少し待ってください" });
            return;
          }
          if (msg.type === "stamp") e.stamp(pid, msg.stamp);
          else if (msg.type === "comment") e.comment(pid, msg.text);
          else if (msg.type === "cheer") e.cheer(pid, msg.cheerId);
          else e.superchat(pid, msg.tier, msg.text);
          break;
        case "mark":
          e.mark(pid, Number(msg.number), !!msg.on);
          break;
        case "prizePref":
          e.setPrizePref(pid, msg.prizeId);
          break;
        case "lt:nav":
          e.ltNav(pid, msg);
          break;
        case "claim":
          e.claim(pid, String(msg.prizeId));
          break;
      }
      this.save();
    } catch (err) {
      if (err instanceof EngineError) this.send(ws, { type: "error", message: err.message });
      else throw err;
    }
  }

  /** 練習用リセット: シード以外を消す */
  private resetData() {
    const sql = this.ctx.storage.sql;
    this.write(`DELETE FROM events`);
    this.write(`DELETE FROM photos`);
    this.write(`DELETE FROM participants`);
    this.engine.reset();
    this.drawAt = null;
    this.xNextAt = null;
    this.arm();
    this.flush(true);
    // 参加者の接続は切って選び直してもらう
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (!a?.host) {
        try {
          ws.close(4000, "reset");
        } catch {
          /* ignore */
        }
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    this.rate.delete(ws);
    this.stampRate.delete(ws);
    try {
      ws.close(code, "bye");
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.rate.delete(ws);
    this.stampRate.delete(ws);
  }

  // ---------- helpers ----------

  private allow(ws: WebSocket, map: Map<WebSocket, number[]>, max: number): boolean {
    const now = Date.now();
    const times = (map.get(ws) ?? []).filter((t) => now - t < RATE_WINDOW);
    const ok = times.length < max;
    if (ok) times.push(now);
    map.set(ws, times);
    return ok;
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* ignore */
    }
  }

  private broadcast(msg: ServerMessage, hostOnly = false): void {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (hostOnly && !(ws.deserializeAttachment() as Attachment | null)?.host) continue;
      try {
        ws.send(data);
      } catch {
        /* ignore */
      }
    }
  }
}

function validateImage(data: unknown, max: number, label: string): string {
  if (typeof data !== "string") throw new EngineError(400, `${label}が不正です`);
  if (data.length > max) throw new EngineError(400, `${label}が大きすぎます`);
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data)) throw new EngineError(400, `${label}の形式が不正です`);
  return data;
}
