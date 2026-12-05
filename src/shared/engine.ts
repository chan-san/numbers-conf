/**
 * ナンバーズカンファレンス2026 の進行エンジン。
 * Durable Object(本番)とブラウザ内の疑似サーバー(デモ)の両方で使う。
 * 状態は JSON で保存できる形で持ち、集計したい出来事は io.record() で DB に記録する。
 */
import { cardStatus } from "./bingo";
import { resolveSlide, slidePagesOf } from "./lt";
import { generateCards, randomId, randomToken } from "./card";
import { CHEERS, EVENT, LTS, PARTICIPANTS, POINTS, PRIZES } from "../seed/event";
import {
  CARD_CHOICES,
  MAX_COMMENT,
  MAX_PRIZES,
  MAX_SUPERCHAT,
  SCENES,
  STAMPS,
  SUPERCHAT_TIERS,
  type Card,
  type FeedItem,
  type MeResponse,
  type Phase,
  type PhotoItem,
  type PrizeInput,
  type PublicGame,
  type PublicPlayer,
  type Scene,
  type ServerMessage,
  type Tone,
  type Totals,
  type DemoMode,
  type SlideOverride,
  type LtEntry,
  type Talk,
  type XPost,
  type XStatus,
} from "./types";

export interface XState {
  query: string;
  enabled: boolean;
  ng: string[];
  sinceId: string | null;
  hidden: string[];
  posts: XPost[];
  lastPollAt: number | null;
  lastError: string | null;
  lastCount: number;
}

/** 最初からイベントのハッシュタグを取り込む(トークンが設定されていれば、何もしなくても流れる) */
const newXState = (): XState => ({ query: EVENT.hashtag, enabled: true, ng: [], sinceId: null, hidden: [], posts: [], lastPollAt: null, lastError: null, lastCount: 0 });

export interface PlayerState {
  id: string;
  token: string;
  name: string;
  icon: string;
  checkedInAt: number | null;
  points: number;
  choices: Card[] | null;
  card: Card | null;
  manual: number[];
  prizePref: string | null;
  prizeId: string | null;
  reach: boolean;
  bingoAt: number | null;
  /** ビンゴ後、景品を選ぶまで進行を止める対象か */
  waiting: boolean;
}

export interface PrizeState {
  id: string;
  name: string;
  emoji: string;
  total: number;
  tier?: string;
  image?: string;
  note?: string;
  winners: string[];
}

export interface GameState {
  version: 2;
  createdAt: number;
  scene: Scene;
  sceneAt: number;
  lt: { index: number; slide: number; timerEndsAt: number | null };
  breakEndsAt: number | null;
  kanpaiAt: number | null;
  totals: Totals;
  // ビンゴ
  phase: Phase;
  intervalMs: number;
  drawn: number[];
  nextDrawAt: number | null;
  hold: boolean;
  allowManual: boolean;
  prizes: PrizeState[];
  winners: string[];
  players: Record<string, PlayerState>;
  feed: FeedItem[];
  photos: { id: string; playerId: string; at: number }[];
  x: XState;
  /** 投影画面の景品紹介 */
  prizeShow?: { open: boolean; index: number | null };
  /** LTの順番 */
  lineup?: LtEntry[];
  /** 登壇者が準備した発表(参加者ID → 発表) */
  talks?: Record<string, Talk>;
  /** 当日差し替えたスライド(LTのid → 差し替え) */
  slides?: Record<string, SlideOverride>;
  /** デモモード: auto=シーンも自動で進める / crowd=にぎやかしだけ */
  demo?: { mode: DemoMode; step: number; stepAt: number; speed?: number };
}

/** DB に記録する出来事 */
export type RecordKind = "checkin" | "stamp" | "comment" | "cheer" | "superchat" | "photo" | "points" | "reach" | "bingo" | "claim" | "draw" | "scene";

export interface EngineIO {
  now(): number;
  broadcast(msg: ServerMessage): void;
  /** 主催者の接続だけに送る */
  toHost(msg: ServerMessage): void;
  /** 次に tick() を呼んでほしい時刻(null なら不要) */
  schedule(at: number | null): void;
  /** シードのアイコンパスを表示用URLに */
  iconUrl(path: string): string;
  photoUrl(id: string): string;
  /** Xのトークンが設定されているか */
  xConfigured(): boolean;
  /** 集計用に DB へ記録 */
  record(kind: RecordKind, playerId: string | null, value: string, num?: number): void;
}

export class EngineError extends Error {
  constructor(
    public status: 400 | 401 | 404 | 409,
    message: string,
  ) {
    super(message);
  }
}

const FEED_LIMIT = 100;
const PHOTO_LIMIT = 30;
const FIRST_DRAW_DELAY = 4000; // スタート演出のぶん
const RESUME_DELAY = 5000; // 景品選び後、再開までの間
const KANPAI_COUNTDOWN = 5000;
export const MIN_INTERVAL = 4000;
export const MAX_INTERVAL = 30000;
export const DEFAULT_INTERVAL = 9000;

const emptyTotals = (): Totals => ({ checkins: 0, stamps: 0, comments: 0, superchats: 0, cheers: {} });

export function newGame(now: number, opts: { allowManual?: boolean } = {}): GameState {
  return {
    version: 2,
    createdAt: now,
    scene: "idle",
    sceneAt: now,
    lt: { index: 0, slide: 1, timerEndsAt: null },
    breakEndsAt: null,
    kanpaiAt: null,
    totals: emptyTotals(),
    phase: "lobby",
    intervalMs: DEFAULT_INTERVAL,
    drawn: [],
    nextDrawAt: null,
    hold: false,
    allowManual: opts.allowManual ?? false,
    prizes: [],
    winners: [],
    players: {},
    feed: [],
    photos: [],
    x: newXState(),
  };
}

export class Engine {
  private tokens = new Map<string, string>();

  constructor(
    public state: GameState,
    private io: EngineIO,
  ) {
    state.x ??= newXState();
    // 一度も設定していない(クエリが空)ならハッシュタグで取り込みを始める
    if (!state.x.query.trim() && !state.x.enabled) Object.assign(state.x, { query: EVENT.hashtag, enabled: true });
    this.syncSeed();
  }

  /** シードデータ(参加者・景品)を状態に反映。進行中のデータは残す */
  syncSeed() {
    const s = this.state;
    s.lineup ??= LTS.map((l) => ({ id: l.id, title: l.title, speaker: l.speaker, playerId: null, minutes: l.minutes }));
    // 当日追加したLTは、すでにある順番表の最後に足す
    for (const id of ["suzuri"]) {
      const l = LTS.find((x) => x.id === id);
      if (l && !s.lineup.some((e) => e.id === id)) s.lineup.push({ id: l.id, title: l.title, speaker: l.speaker, playerId: null, minutes: l.minutes });
    }
    s.talks ??= {};
    const seedIds = new Set(PARTICIPANTS.map((p) => p.id));
    for (const sp of PARTICIPANTS) {
      const p = s.players[sp.id];
      if (p) {
        p.name = sp.name;
        p.icon = sp.icon;
      } else s.players[sp.id] = this.newPlayer(sp.id, sp.name, sp.icon);
    }
    for (const id of Object.keys(s.players)) if (!seedIds.has(id)) delete s.players[id];
    s.prizes = s.prizes.filter((x) => x.winners.length || PRIZES.some((z) => z.id === x.id));
    for (const z of PRIZES) {
      const cur = s.prizes.find((x) => x.id === z.id);
      if (cur) {
        if (!cur.winners.length) Object.assign(cur, { name: z.name, emoji: z.emoji, total: z.total });
        Object.assign(cur, { tier: z.tier, image: z.image, note: z.note });
      } else s.prizes.push({ id: z.id, name: z.name, emoji: z.emoji, total: z.total, tier: z.tier, image: z.image, note: z.note, winners: [] });
    }
    this.tokens.clear();
    for (const p of Object.values(s.players)) this.tokens.set(p.token, p.id);
  }

  private newPlayer(id: string, name: string, icon: string): PlayerState {
    return {
      id,
      token: randomToken(),
      name,
      icon,
      checkedInAt: null,
      points: 0,
      choices: generateCards(CARD_CHOICES),
      card: null,
      manual: [],
      prizePref: null,
      prizeId: null,
      reach: false,
      bingoAt: null,
      waiting: false,
    };
  }

  // ================= 参照 =================

  player(token: string): PlayerState {
    const id = this.tokens.get(token);
    const p = id ? this.state.players[id] : undefined;
    if (!p) throw new EngineError(401, "参加情報が見つかりません");
    return p;
  }

  playerIdByToken(token: string): string | null {
    return this.tokens.get(token) ?? null;
  }

  publicPlayer(p: PlayerState): PublicPlayer {
    const seed = PARTICIPANTS.find((x) => x.id === p.id);
    // 写真は connpass のユーザーページの大きい画像
    const photo = seed?.photo ?? null;
    const icon = p.icon || photo || "";
    return { id: p.id, name: p.name, icon: icon ? this.io.iconUrl(icon) : null, photo, number: seed?.number ?? null, checkedIn: p.checkedInAt !== null, points: p.points, hasCard: p.card !== null };
  }

  publicPlayers(): PublicPlayer[] {
    return PARTICIPANTS.map((sp) => this.state.players[sp.id])
      .filter(Boolean)
      .map((p) => this.publicPlayer(p));
  }

  publicGame(): PublicGame {
    const s = this.state;
    const players = Object.values(s.players);
    return {
      scene: s.scene,
      slides: s.slides ?? {},
      prizeShow: s.prizeShow ?? { open: false, index: null },
      lineup: s.lineup ?? [],
      talks: s.talks ?? {},
      sceneAt: s.sceneAt,
      lt: s.lt,
      breakEndsAt: s.breakEndsAt,
      kanpaiAt: s.kanpaiAt,
      totals: s.totals,
      phase: s.phase,
      drawn: s.drawn,
      nextDrawAt: s.nextDrawAt,
      intervalMs: s.intervalMs,
      prizes: s.prizes.map((z) => ({ id: z.id, name: z.name, emoji: z.emoji, total: z.total, tier: z.tier, image: z.image, note: z.note, remaining: z.total - z.winners.length, winners: z.winners })),
      waiting: players.filter((p) => p.waiting).map((p) => p.id),
      reach: players.filter((p) => p.reach && !p.bingoAt).map((p) => p.id),
      winners: s.winners,
      hold: s.hold,
      allowManual: s.allowManual,
      demo: s.demo?.mode ?? "off",
    };
  }

  snapshot(): ServerMessage {
    return {
      type: "snapshot",
      players: this.publicPlayers(),
      feed: this.state.feed,
      game: this.publicGame(),
      photos: this.photoItems(),
      xposts: this.state.x.posts.slice(-10),
      now: this.io.now(),
    };
  }

  me(token: string): MeResponse {
    const p = this.player(token);
    return {
      player: this.publicPlayer(p),
      choices: p.card ? null : p.choices,
      card: p.card,
      manual: p.manual,
      prizePref: p.prizePref,
      prizeId: p.prizeId,
      token: p.token,
    };
  }

  // ================= 参加者 =================

  /** 自分のアイコンを選んで入る(ログインはなし) */
  checkin(playerId: unknown): MeResponse {
    const p = typeof playerId === "string" ? this.state.players[playerId] : undefined;
    if (!p) throw new EngineError(404, "参加者が見つかりません");
    if (p.checkedInAt === null) {
      p.checkedInAt = this.io.now();
      this.state.totals.checkins++;
      this.io.record("checkin", p.id, "");
      this.io.broadcast({ type: "checkin", playerId: p.id });
      this.pushFeed({ kind: "system", playerId: p.id, text: `${p.name} さんがチェックイン！` });
      this.addPoints(p, POINTS.checkin, "チェックイン");
      this.io.broadcast({ type: "player", player: this.publicPlayer(p) });
      this.broadcastGame();
    }
    return this.me(p.token);
  }

  private addPoints(p: PlayerState, delta: number, reason: string) {
    p.points += delta;
    this.io.record("points", p.id, reason, delta);
    this.io.broadcast({ type: "points", playerId: p.id, points: p.points, delta, reason });
  }

  selectCard(token: string, index: unknown): MeResponse {
    const p = this.player(token);
    if (p.card) throw new EngineError(409, "カードは選択済みです");
    if (typeof index !== "number" || !Number.isInteger(index) || !p.choices?.[index]) throw new EngineError(400, "カードの指定が正しくありません");
    p.card = p.choices[index];
    p.choices = null;
    this.io.broadcast({ type: "player", player: this.publicPlayer(p) });
    // 途中参加でもすでに出た数字は開いた状態から
    if (this.state.phase === "playing") this.evaluate([p]);
    return this.me(token);
  }

  setPrizePref(playerId: string, prizeId: string | null) {
    const p = this.state.players[playerId];
    if (!p) return;
    p.prizePref = prizeId && this.state.prizes.some((z) => z.id === prizeId) ? prizeId : null;
  }

  mark(playerId: string, n: number, on: boolean) {
    const p = this.state.players[playerId];
    if (!p?.card || !this.state.allowManual || this.state.phase !== "playing") return;
    if (!p.card.flat().includes(n)) return;
    p.manual = on ? [...new Set([...p.manual, n])] : p.manual.filter((x) => x !== n);
    this.evaluate([p]);
  }

  claim(playerId: string, prizeId: string): { ok: true } {
    const s = this.state;
    const p = s.players[playerId];
    if (!p) throw new EngineError(401, "参加情報が見つかりません");
    if (!p.bingoAt) throw new EngineError(409, "ビンゴしていません");
    if (p.prizeId) throw new EngineError(409, "景品は獲得済みです");
    const z = s.prizes.find((x) => x.id === prizeId);
    if (!z) throw new EngineError(404, "景品が見つかりません");
    if (z.winners.length >= z.total) throw new EngineError(409, `「${z.name}」はなくなりました。ほかの景品を選んでください`);
    z.winners.push(p.id);
    p.prizeId = z.id;
    p.waiting = false;
    this.io.record("claim", p.id, z.id);
    this.io.broadcast({ type: "prize", playerId: p.id, prizeId: z.id });
    this.pushFeed({ kind: "system", playerId: p.id, text: `${p.name} さんが ${z.emoji} ${z.name} をGET！` });
    this.afterClaim();
    return { ok: true };
  }

  stamp(playerId: string, stamp: string) {
    const p = this.state.players[playerId];
    if (!p || !(STAMPS as readonly string[]).includes(stamp)) return;
    const t = this.state.totals;
    t.stamps++;
    t.stampKinds = t.stampKinds ?? {};
    t.stampKinds[stamp] = (t.stampKinds[stamp] ?? 0) + 1;
    this.io.record("stamp", playerId, stamp);
    // スタンプは流すだけで履歴(みんなの声)には残さない
    this.io.broadcast({ type: "stamp", playerId, stamp });
    this.addPoints(p, POINTS.stamp, "スタンプ");
  }

  comment(playerId: string, text: string) {
    const p = this.state.players[playerId];
    const t = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, MAX_COMMENT) : "";
    if (!p || !t) return;
    this.state.totals.comments++;
    this.io.record("comment", playerId, t);
    this.pushFeed({ kind: "comment", playerId, text: t });
    this.addPoints(p, POINTS.comment, "コメント");
  }

  cheer(playerId: string, cheerId: string) {
    const p = this.state.players[playerId];
    const c = CHEERS.find((x) => x.id === cheerId);
    if (!p || !c) return;
    const t = this.state.totals;
    t.cheers[c.id] = (t.cheers[c.id] ?? 0) + 1;
    this.io.record("cheer", playerId, c.id);
    this.io.broadcast({ type: "cheer", playerId, cheerId: c.id });
    this.addPoints(p, POINTS.cheer, "応援");
  }

  superchat(playerId: string, tier: number, text: string) {
    const p = this.state.players[playerId];
    const tt = SUPERCHAT_TIERS.find((x) => x.tier === Number(tier));
    const t = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, MAX_SUPERCHAT) : "";
    if (!p || !tt) return;
    this.state.totals.superchats++;
    this.io.record("superchat", playerId, t, tt.tier);
    this.io.broadcast({ type: "superchat", playerId, tier: tt.tier, text: t });
    this.addPoints(p, POINTS.superchat, "スパチャ");
  }

  /** 写真投稿。保存は呼び出し側で行い、ここでは登録と配信だけ */
  addPhoto(playerId: string): PhotoItem {
    const p = this.state.players[playerId];
    if (!p) throw new EngineError(401, "参加情報が見つかりません");
    if (this.state.scene === "bingo" && this.state.phase === "playing") throw new EngineError(409, "ビンゴ中は写真を投稿できません");
    const item = { id: randomId(12), playerId, at: this.io.now() };
    this.state.photos.push(item);
    if (this.state.photos.length > PHOTO_LIMIT) this.state.photos.shift();
    const photo = { ...item, url: this.io.photoUrl(item.id) };
    this.io.record("photo", playerId, item.id);
    this.io.broadcast({ type: "photo", photo });
    this.addPoints(p, POINTS.photo, "写真");
    return photo;
  }

  /** 古くなって参照されなくなった写真ID */
  droppedPhotos(before: string[]): string[] {
    const keep = new Set(this.state.photos.map((p) => p.id));
    return before.filter((id) => !keep.has(id));
  }

  // ================= 主催者: シーン =================

  setScene(scene: Scene) {
    if (!SCENES.some((x) => x.id === scene)) return;
    const s = this.state;
    s.scene = scene;
    s.sceneAt = this.io.now();
    this.io.record("scene", null, scene);
    this.broadcastGame();
  }

  lt(cmd: { index?: number; slide?: number; timer?: "start" | "stop" }) {
    const s = this.state;
    if (typeof cmd.index === "number" && s.lineup?.[cmd.index]) s.lt = { index: cmd.index, slide: 1, timerEndsAt: null };
    if (typeof cmd.slide === "number") {
      const max = this.slidePages(s.lt.index) ?? 999;
      s.lt.slide = Math.max(1, Math.min(max, Math.round(cmd.slide)));
    }
    if (cmd.timer === "start") s.lt.timerEndsAt = this.io.now() + (s.lineup?.[s.lt.index]?.minutes ?? 5) * 60000;
    if (cmd.timer === "stop") s.lt.timerEndsAt = null;
    this.broadcastGame();
  }

  /** そのLTのページ数(わかる場合) */
  slidePages(index: number): number | null {
    const g = this.publicGame();
    return slidePagesOf(resolveSlide(g, index));
  }

  /** 投影画面の景品紹介(主催者) */
  setPrizeShow(open: boolean, index: number | null) {
    const n = this.state.prizes.length;
    const i = typeof index === "number" && n ? ((Math.round(index) % n) + n) % n : null;
    this.state.prizeShow = { open: !!open, index: i };
    this.broadcastGame();
  }

  /** 発表中の登壇者だけがページ送り・タイマーを操作できる */
  ltNav(playerId: string, cmd: { slide?: number; timer?: "start" | "stop" }) {
    const s = this.state;
    if (s.scene !== "lt" || s.lineup?.[s.lt.index]?.playerId !== playerId) return;
    this.lt({ slide: typeof cmd.slide === "number" ? cmd.slide : undefined, timer: cmd.timer });
  }

  /** LTの順番を設定(主催者) */
  setLineup(list: LtEntry[]) {
    if (!Array.isArray(list)) return;
    const s = this.state;
    const cur = s.lineup?.[s.lt.index]?.id;
    s.lineup = list.slice(0, 40).map((e, i) => ({
      id: typeof e?.id === "string" && /^[\w-]{1,40}$/.test(e.id) ? e.id : `lt-${randomId(6)}`,
      title: String(e?.title ?? "").trim().slice(0, 60) || `LT ${i + 1}`,
      speaker: String(e?.speaker ?? "").trim().slice(0, 40),
      playerId: typeof e?.playerId === "string" && s.players[e.playerId] ? e.playerId : null,
      minutes: Math.max(1, Math.min(30, Math.round(Number(e?.minutes) || 5))),
    }));
    const idx = s.lineup.findIndex((e) => e.id === cur);
    s.lt.index = idx >= 0 ? idx : Math.min(s.lt.index, Math.max(0, s.lineup.length - 1));
    this.broadcastGame();
  }

  /** 登壇者の準備(タイトル・スライド) */
  setTalk(playerId: string, patch: { title?: string; slide?: SlideOverride | null }) {
    const s = this.state;
    if (!s.players[playerId]) throw new EngineError(401, "参加情報が見つかりません");
    s.talks = s.talks ?? {};
    const t = s.talks[playerId] ?? { title: "", slide: null, updatedAt: 0 };
    if (typeof patch.title === "string") t.title = patch.title.trim().slice(0, 60);
    if (patch.slide !== undefined) t.slide = patch.slide;
    t.updatedAt = this.io.now();
    s.talks[playerId] = t;
    if (s.scene === "lt" && s.lineup?.[s.lt.index]?.playerId === playerId && patch.slide !== undefined) s.lt.slide = 1;
    this.broadcastGame();
    return t;
  }

  /** スライドの差し替え(null でシードに戻す) */
  setSlide(id: string, override: SlideOverride | null) {
    if (!this.state.lineup?.some((l) => l.id === id)) throw new EngineError(404, "LTが見つかりません");
    const s = this.state;
    s.slides = s.slides ?? {};
    if (override) s.slides[id] = override;
    else delete s.slides[id];
    if (s.lineup?.[s.lt.index]?.id === id) s.lt.slide = 1;
    this.broadcastGame();
  }

  /** 投影画面が PDF を読み込んだらページ数を教えてもらう */
  setPages(id: string, pages: number) {
    const o = this.state.slides?.[id];
    const n = Math.floor(Number(pages));
    if (o?.kind !== "pdf" || !(n > 0) || o.pages === n) return;
    o.pages = n;
    this.broadcastGame();
  }

  startBreak(minutes: number) {
    const m = Math.max(0, Math.min(60, Number(minutes) || 10));
    this.state.breakEndsAt = m ? this.io.now() + m * 60000 : null;
    this.setScene("break");
  }

  kanpai() {
    this.state.kanpaiAt = this.io.now() + KANPAI_COUNTDOWN;
    this.setScene("kanpai");
  }

  /** 練習用: シード以外のデータをすべて消す */
  reset() {
    const s = this.state;
    const keepX = { query: s.x.query, enabled: s.x.enabled, ng: s.x.ng };
    const fresh = newGame(this.io.now(), { allowManual: s.allowManual });
    fresh.intervalMs = s.intervalMs;
    fresh.x = { ...newXState(), ...keepX };
    // 差し替えたスライド・LTの順番・登壇者の準備は準備物なので残す
    fresh.slides = s.slides;
    fresh.lineup = s.lineup;
    fresh.talks = s.talks;
    this.state = fresh;
    this.syncSeed();
    this.io.schedule(null);
    this.io.broadcast({ type: "reset" });
  }

  // ================= 主催者: ビンゴ =================

  setPrizes(list: PrizeInput[]) {
    const s = this.state;
    if (!Array.isArray(list)) return;
    const next: PrizeState[] = [];
    for (const it of list.slice(0, MAX_PRIZES)) {
      const name = typeof it?.name === "string" ? it.name.trim().slice(0, 30) : "";
      const total = Math.max(1, Math.min(99, Math.floor(Number(it?.total) || 1)));
      if (!name) continue;
      const old = it.id ? s.prizes.find((z) => z.id === it.id) : undefined;
      const emoji = typeof it.emoji === "string" && it.emoji.trim() ? [...it.emoji.trim()].slice(0, 2).join("") : "🎁";
      next.push({ id: old?.id ?? randomId(8), name, emoji, total: Math.max(total, old?.winners.length ?? 0), winners: old?.winners ?? [] });
    }
    // 獲得済みの景品は消さない
    for (const old of s.prizes) if (old.winners.length && !next.some((z) => z.id === old.id)) next.push(old);
    s.prizes = next;
    for (const p of Object.values(s.players)) if (p.prizePref && !next.some((z) => z.id === p.prizePref)) p.prizePref = null;
    this.broadcastGame();
  }

  setInterval(ms: number) {
    this.state.intervalMs = Math.max(MIN_INTERVAL, Math.min(MAX_INTERVAL, Math.round(Number(ms) || DEFAULT_INTERVAL)));
    this.broadcastGame();
  }

  start() {
    const s = this.state;
    if (s.phase !== "lobby") return;
    if (s.scene !== "bingo") {
      s.scene = "bingo";
      s.sceneAt = this.io.now();
    }
    s.phase = "playing";
    s.hold = false;
    s.nextDrawAt = this.io.now() + FIRST_DRAW_DELAY;
    this.announce("BINGO START!!", "fire");
    this.broadcastGame();
    this.reschedule();
  }

  setHold(hold: boolean) {
    const s = this.state;
    if (s.phase !== "playing" || s.hold === hold) return;
    s.hold = hold;
    if (hold) s.nextDrawAt = null;
    else if (!this.isWaiting()) s.nextDrawAt = this.io.now() + RESUME_DELAY;
    this.announce(hold ? "ちょっと一時停止中…" : "再開するよ！", "info");
    this.broadcastGame();
    this.reschedule();
  }

  /** 景品選びを待たずに再開(選んでいない人もあとから選べる) */
  release() {
    let any = false;
    for (const p of Object.values(this.state.players)) {
      if (p.waiting) {
        p.waiting = false;
        any = true;
      }
    }
    if (any) this.afterClaim();
  }

  // ================= X の投稿 =================

  xStatus(): XStatus {
    const x = this.state.x;
    return { query: x.query, enabled: x.enabled, ng: x.ng, configured: this.io.xConfigured(), lastPollAt: x.lastPollAt, lastError: x.lastError, lastCount: x.lastCount };
  }

  xActive(): boolean {
    const x = this.state.x;
    return x.enabled && !!x.query.trim() && this.io.xConfigured();
  }

  setX(query: unknown, enabled: unknown, ng: unknown) {
    const x = this.state.x;
    const q = typeof query === "string" ? query.trim().slice(0, 100) : "";
    if (q !== x.query) {
      x.sinceId = null;
      x.lastCount = 0;
    }
    x.query = q;
    x.enabled = !!enabled && !!q;
    x.ng = Array.isArray(ng)
      ? ng
          .map((w) => String(w).trim())
          .filter(Boolean)
          .slice(0, 50)
      : [];
    x.lastError = null;
    this.io.toHost({ type: "xstatus", x: this.xStatus() });
  }

  addXPosts(posts: XPost[], newestId: string | null) {
    const x = this.state.x;
    const seen = new Set([...x.posts.map((p) => p.id), ...x.hidden]);
    const ng = x.ng.map((w) => w.toLowerCase());
    const fresh = posts.filter((p) => !seen.has(p.id) && !ng.some((w) => `${p.text} ${p.name} ${p.username}`.toLowerCase().includes(w)));
    if (newestId) x.sinceId = newestId;
    x.lastPollAt = this.io.now();
    x.lastError = null;
    x.lastCount = fresh.length;
    if (fresh.length) {
      x.posts.push(...fresh);
      if (x.posts.length > 50) x.posts.splice(0, x.posts.length - 50);
      this.io.broadcast({ type: "xposts", posts: fresh });
    }
    this.io.toHost({ type: "xstatus", x: this.xStatus() });
  }

  xError(message: string) {
    this.state.x.lastError = message;
    this.state.x.lastPollAt = this.io.now();
    this.io.toHost({ type: "xstatus", x: this.xStatus() });
  }

  hideX(id: string) {
    const x = this.state.x;
    if (typeof id !== "string" || x.hidden.includes(id)) return;
    x.hidden.push(id);
    if (x.hidden.length > 500) x.hidden.shift();
    x.posts = x.posts.filter((p) => p.id !== id);
    this.io.broadcast({ type: "xhide", id });
  }

  // ================= ビンゴ進行 =================

  /** アラーム / タイマーから呼ばれる */
  tick() {
    const s = this.state;
    if (s.phase !== "playing" || s.nextDrawAt === null) return;
    if (this.io.now() < s.nextDrawAt - 50) return this.reschedule();
    this.draw();
  }

  private isWaiting() {
    return Object.values(this.state.players).some((p) => p.waiting);
  }

  private prizesLeft() {
    return this.state.prizes.reduce((n, z) => n + Math.max(0, z.total - z.winners.length), 0);
  }

  private draw() {
    const s = this.state;
    const rest: number[] = [];
    for (let n = 1; n <= 75; n++) if (!s.drawn.includes(n)) rest.push(n);
    if (!rest.length) return this.finish("75個ぜんぶ出ました！");
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const n = rest[buf[0] % rest.length];
    s.drawn.push(n);
    this.io.record("draw", null, String(n), s.drawn.length);

    const players = Object.values(s.players).filter((p) => p.card && !p.bingoAt);
    const hits = players.filter((p) => p.card!.flat().includes(n)).length;
    const reachBefore = new Set(players.filter((p) => p.reach).map((p) => p.id));
    const { newReach, newBingo } = this.evaluate(players, false);

    // ---- アオリ文句 ----
    const hype: { text: string; tone: Tone }[] = [];
    const count = s.drawn.length;
    if (count === 1) hype.push({ text: "1球目！いくぞー！", tone: "hot" });
    if (n % 11 === 0) hype.push({ text: `ゾロ目 ${n} キタ━━━！`, tone: "hot" });
    else if (String(n).includes("7")) hype.push({ text: "ラッキー7 入ってる！", tone: "hot" });
    if (hits > 0 && !newBingo.length) hype.push({ text: `${hits}人がヒット！`, tone: "info" });
    if (newReach.length === 1) hype.push({ text: `${s.players[newReach[0]].name} さん リーチ！！`, tone: "fire" });
    else if (newReach.length > 1) hype.push({ text: `${newReach.length}人が一気にリーチ！！`, tone: "fire" });
    const reachNow = Object.values(s.players).filter((p) => p.reach && !p.bingoAt).length;
    if (reachNow >= 3 && !newBingo.length && reachNow !== reachBefore.size) hype.push({ text: `リーチ ${reachNow}人！会場ざわざわ…`, tone: "hot" });
    if (!reachNow && !s.winners.length && count === 12) hype.push({ text: "まだ誰もリーチしてない…次で来る？", tone: "info" });
    if (count === 50) hype.push({ text: "残り25球！", tone: "info" });
    for (const id of newBingo) hype.push({ text: `${s.players[id].name} さん BINGO!!!`, tone: "fire" });

    this.io.broadcast({ type: "draw", number: n, hype });
    if (newReach.length) this.io.broadcast({ type: "reach", playerIds: newReach });
    for (const id of newReach) this.rewardReach(id);

    if (newBingo.length) this.onBingo(newBingo);
    else if (rest.length === 1) return this.finish("75個ぜんぶ出ました！");
    else s.nextDrawAt = this.io.now() + s.intervalMs;
    this.broadcastGame();
    this.reschedule();
  }

  private rewardReach(id: string) {
    const p = this.state.players[id];
    this.io.record("reach", id, "");
    this.addPoints(p, POINTS.reach, "リーチ");
  }

  /** リーチ・ビンゴ判定 */
  private evaluate(players: PlayerState[], emit = true): { newReach: string[]; newBingo: string[] } {
    const s = this.state;
    const drawn = new Set(s.drawn);
    const newReach: string[] = [];
    const newBingo: string[] = [];
    for (const p of players) {
      if (!p.card || p.bingoAt) continue;
      const manual = new Set(p.manual);
      const st = cardStatus(p.card, (n) => drawn.has(n) || (s.allowManual && manual.has(n)));
      if (st.bingoLines.length) newBingo.push(p.id);
      else if (st.reachLines.length && !p.reach) newReach.push(p.id);
      p.reach = st.reachLines.length > 0 || st.bingoLines.length > 0;
    }
    if (emit) {
      if (newReach.length) {
        this.io.broadcast({ type: "reach", playerIds: newReach });
        for (const id of newReach) {
          this.announce(`${s.players[id].name} さん リーチ！！`, "fire");
          this.rewardReach(id);
        }
      }
      if (newBingo.length) {
        for (const id of newBingo) this.announce(`${s.players[id].name} さん BINGO!!!`, "fire");
        this.onBingo(newBingo);
        this.broadcastGame();
        this.reschedule();
      } else if (newReach.length) this.broadcastGame();
    }
    return { newReach, newBingo };
  }

  private onBingo(ids: string[]) {
    const s = this.state;
    const now = this.io.now();
    const hasPrizes = this.prizesLeft() > 0;
    for (const id of ids) {
      const p = s.players[id];
      p.bingoAt = now;
      p.waiting = hasPrizes;
      s.winners.push(id);
      this.io.record("bingo", id, String(s.drawn.length));
      this.pushFeed({ kind: "system", playerId: id, text: `${p.name} さんが BINGO！` });
      this.addPoints(p, POINTS.bingo, "ビンゴ");
    }
    this.io.broadcast({ type: "bingo", playerIds: ids });
    if (hasPrizes) s.nextDrawAt = null;
    else if (s.prizes.length) return this.finish("景品がすべてなくなりました！");
    else s.nextDrawAt = now + s.intervalMs + RESUME_DELAY;
  }

  private afterClaim() {
    const s = this.state;
    if (s.phase !== "playing") return this.broadcastGame();
    if (s.prizes.length && this.prizesLeft() === 0) return this.finish("景品がすべてなくなりました！");
    if (!this.isWaiting() && !s.hold && s.nextDrawAt === null) {
      s.nextDrawAt = this.io.now() + RESUME_DELAY;
      this.announce("景品えらび完了！つぎいくよ！", "hot");
    }
    this.broadcastGame();
    this.reschedule();
  }

  private finish(reason: string) {
    const s = this.state;
    s.phase = "finished";
    s.nextDrawAt = null;
    for (const p of Object.values(s.players)) p.waiting = false;
    this.announce(`${reason} おつかれさまでした！`, "fire");
    this.broadcastGame();
    this.reschedule();
  }

  private reschedule() {
    const s = this.state;
    this.io.schedule(s.phase === "playing" && !s.hold ? s.nextDrawAt : null);
  }

  /** 状態を配り直す(デモの切り替えなど) */
  touch() {
    this.broadcastGame();
  }

  private broadcastGame() {
    this.io.broadcast({ type: "game", game: this.publicGame(), now: this.io.now() });
  }

  private announce(text: string, tone: Tone) {
    this.io.broadcast({ type: "announce", text, tone });
  }

  private photoItems(): PhotoItem[] {
    return this.state.photos.map((p) => ({ ...p, url: this.io.photoUrl(p.id) }));
  }

  private pushFeed(item: Omit<FeedItem, "id" | "at">) {
    const full: FeedItem = { ...item, id: randomId(12), at: this.io.now() };
    this.state.feed.push(full);
    if (this.state.feed.length > FEED_LIMIT) this.state.feed.splice(0, this.state.feed.length - FEED_LIMIT);
    this.io.broadcast({ type: "feed", item: full });
  }
}
