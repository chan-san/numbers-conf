/** 5x5 のビンゴカード。cells[row][col]、中央(2,2)は 0 = FREE */
export type Card = number[][];

export const CARD_CHOICES = 5;
export const MAX_COMMENT = 100;
export const MAX_SUPERCHAT = 60;
export const MAX_PHOTO_BYTES = 1500 * 1024;
export const MAX_PRIZES = 30;
export const PRESET_ICON_COUNT = 42;

export const STAMPS = ["🎉", "👏", "😂", "😍", "🔥", "🙏", "😱", "💯", "🥳", "👀", "🍺", "❤️"] as const;

/** 投影画面のシーン */
export type Scene = "idle" | "lt" | "bingo" | "break" | "kanpai" | "ending" | "photo";
export const SCENES: { id: Scene; label: string }[] = [
  { id: "idle", label: "🏙️ 歓談" },
  { id: "lt", label: "🎤 LT" },
  { id: "kanpai", label: "🍻 乾杯" },
  { id: "break", label: "☕ 休憩" },
  { id: "bingo", label: "🎰 ビンゴ" },
  { id: "ending", label: "🎉 締め" },
  { id: "photo", label: "📷 写真撮影" },
];

export type Phase = "lobby" | "playing" | "finished";

/** スパチャの段階(見た目だけ) */
export const SUPERCHAT_TIERS = [
  { tier: 1, label: "¥100", color: "#1e88e5" },
  { tier: 2, label: "¥500", color: "#00bfa5" },
  { tier: 3, label: "¥1,000", color: "#ffb300" },
  { tier: 4, label: "¥5,000", color: "#e91e63" },
  { tier: 5, label: "¥10,000", color: "#d50000" },
] as const;

export interface PublicPlayer {
  id: string;
  name: string;
  /** 表示用アイコンURL */
  icon: string | null;
  /** connpass の写真 */
  photo?: string | null;
  /** ナンバー */
  number?: string | null;
  checkedIn: boolean;
  points: number;
  hasCard: boolean;
}

export interface PublicPrize {
  id: string;
  name: string;
  emoji: string;
  total: number;
  remaining: number;
  tier?: string;
  image?: string;
  note?: string;
  /** 獲得したプレイヤーID(獲得順) */
  winners: string[];
}

export interface Totals {
  checkins: number;
  stamps: number;
  /** スタンプの種類ごとの回数 */
  stampKinds?: Record<string, number>;
  comments: number;
  superchats: number;
  cheers: Record<string, number>;
}

/** 当日差し替えたスライド(シードより優先) */
export type SlideOverride = { kind: "pdf"; upload: string; name: string; chunks: number; pages?: number } | { kind: "embed"; url: string };

/** LTの順番(主催者が参加者を割り当てる) */
export interface LtEntry {
  id: string;
  title: string;
  speaker: string;
  /** 登壇する参加者(この人のスマホが発表モードになり、準備したスライドが映る) */
  playerId: string | null;
  minutes: number;
}

/** 登壇者が準備画面で用意した発表 */
export interface Talk {
  title: string;
  slide: SlideOverride | null;
  updatedAt: number;
}

export interface PublicGame {
  scene: Scene;
  /** 投影画面で景品を見せる(index: null=一覧 / 数字=その景品を大きく) */
  prizeShow: { open: boolean; index: number | null };
  lineup: LtEntry[];
  talks: Record<string, Talk>;
  slides: Record<string, SlideOverride>;
  sceneAt: number;
  lt: { index: number; slide: number; timerEndsAt: number | null };
  breakEndsAt: number | null;
  kanpaiAt: number | null;
  totals: Totals;
  // ---- ビンゴ ----
  phase: Phase;
  drawn: number[];
  /** 次の抽選予定時刻(ms)。止まっているときは null */
  nextDrawAt: number | null;
  intervalMs: number;
  prizes: PublicPrize[];
  /** ビンゴして景品を選んでいる最中の人(この人たちが選ぶまで止まる) */
  waiting: string[];
  /** リーチ中の人 */
  reach: string[];
  /** ビンゴした人(順番) */
  winners: string[];
  /** 主催者が手動で一時停止中 */
  hold: boolean;
  /** 自分でマスを開けられるか(プロトタイプ用) */
  allowManual: boolean;
  /** デモモード(ボットが自動で動く) */
  demo: DemoMode;
}

export type DemoMode = "off" | "auto" | "crowd";

export interface FeedItem {
  id: string;
  kind: "comment" | "system";
  playerId: string | null;
  text: string;
  at: number;
}

export interface PhotoItem {
  id: string;
  playerId: string;
  url: string;
  at: number;
}

/** 投影画面に流すXの投稿 */
export interface XPost {
  id: string;
  text: string;
  name: string;
  username: string;
  avatar: string | null;
  media: string | null;
  at: number;
  url: string;
}

/** 主催者向け: Xの取り込み設定と状態 */
export interface XStatus {
  query: string;
  enabled: boolean;
  ng: string[];
  /** サーバーに X のトークンが設定されているか */
  configured: boolean;
  lastPollAt: number | null;
  lastError: string | null;
  lastCount: number;
}

export interface MeResponse {
  player: PublicPlayer;
  /** カード未選択時の候補(5枚) */
  choices: Card[] | null;
  /** 選択済みカード */
  card: Card | null;
  /** 自分で開けたマス(プロトタイプ用) */
  manual: number[];
  /** 狙っている景品 */
  prizePref: string | null;
  /** 獲得した景品 */
  prizeId: string | null;
  /** 認証トークン */
  token: string;
}

export type Tone = "info" | "hot" | "fire";

/** サーバ -> クライアント */
export type ServerMessage =
  | { type: "snapshot"; players: PublicPlayer[]; feed: FeedItem[]; game: PublicGame; photos: PhotoItem[]; xposts: XPost[]; now: number }
  | { type: "player"; player: PublicPlayer }
  | { type: "checkin"; playerId: string }
  | { type: "points"; playerId: string; points: number; delta: number; reason: string }
  | { type: "feed"; item: FeedItem }
  | { type: "stamp"; playerId: string; stamp: string }
  | { type: "cheer"; playerId: string; cheerId: string }
  | { type: "superchat"; playerId: string; tier: number; text: string }
  | { type: "pong" }
  | { type: "game"; game: PublicGame; now: number }
  | { type: "draw"; number: number; hype: { text: string; tone: Tone }[] }
  | { type: "reach"; playerIds: string[] }
  | { type: "bingo"; playerIds: string[] }
  | { type: "prize"; playerId: string; prizeId: string }
  | { type: "photo"; photo: PhotoItem }
  | { type: "announce"; text: string; tone: Tone }
  | { type: "xposts"; posts: XPost[] }
  | { type: "xhide"; id: string }
  /** 主催者だけに届く */
  | { type: "xstatus"; x: XStatus }
  /** データをリセットした(画面を読み直す) */
  | { type: "reset" }
  | { type: "error"; message: string };

export interface PrizeInput {
  id?: string;
  name: string;
  emoji?: string;
  total: number;
}

/** クライアント -> サーバ */
export type ClientMessage =
  | { type: "stamp"; stamp: string }
  | { type: "comment"; text: string }
  | { type: "cheer"; cheerId: string }
  | { type: "superchat"; tier: number; text: string }
  | { type: "ping" }
  | { type: "mark"; number: number; on: boolean }
  | { type: "prizePref"; prizeId: string | null }
  | { type: "claim"; prizeId: string }
  // 主催者のみ
  | { type: "host:scene"; scene: Scene }
  | { type: "host:lt"; index?: number; slide?: number; timer?: "start" | "stop" }
  | { type: "host:break"; minutes: number }
  | { type: "host:kanpai" }
  | { type: "host:start" }
  | { type: "host:hold"; hold: boolean }
  | { type: "host:release" }
  | { type: "host:interval"; ms: number }
  | { type: "host:prizes"; prizes: PrizeInput[] }
  | { type: "host:x"; query: string; enabled: boolean; ng: string[] }
  | { type: "host:xhide"; id: string }
  | { type: "host:reset"; confirm: string }
  | { type: "host:demo"; mode: DemoMode; speed?: number }
  | { type: "host:ltpages"; id: string; pages: number }
  | { type: "host:lineup"; lineup: LtEntry[] }
  | { type: "host:prizeshow"; open: boolean; index: number | null }
  // 登壇者(発表中だけ)
  | { type: "lt:nav"; slide?: number; timer?: "start" | "stop" };
