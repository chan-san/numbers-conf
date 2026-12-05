import type { Room } from "./room";

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
  /** 主催者画面のキー(wrangler secret put HOST_KEY)。未設定なら主催者機能は無効 */
  HOST_KEY?: string;
  /** X API の Bearer トークン(wrangler secret put X_BEARER_TOKEN) */
  X_BEARER_TOKEN?: string;
  /** テスト用に X API の向き先を変える */
  X_API_BASE?: string;
  /** デプロイごとに変わるバージョン情報(自動更新の判定に使う) */
  CF_VERSION_METADATA?: { id: string; tag?: string; timestamp?: string };
}
