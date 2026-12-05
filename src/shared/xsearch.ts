/**
 * X API v2 の最近の投稿検索(GET /2/tweets/search/recent)。
 * 料金は返ってきた投稿の件数ぶんかかるため、since_id で新着だけを取りにいく。
 */
import type { XPost } from "./types";

export const X_API_BASE = "https://api.x.com";

interface ApiTweet {
  id: string;
  text: string;
  author_id?: string;
  created_at?: string;
  possibly_sensitive?: boolean;
  attachments?: { media_keys?: string[] };
  referenced_tweets?: { type: string; id: string }[];
}
interface ApiUser {
  id: string;
  name: string;
  username: string;
  profile_image_url?: string;
}
interface ApiMedia {
  media_key: string;
  type: string;
  url?: string;
  preview_image_url?: string;
}
interface ApiResponse {
  data?: ApiTweet[];
  includes?: { users?: ApiUser[]; media?: ApiMedia[] };
  meta?: { newest_id?: string; result_count?: number };
  errors?: { message?: string; detail?: string }[];
  title?: string;
  detail?: string;
}

export interface SearchResult {
  posts: XPost[];
  newestId: string | null;
}

export class XApiError extends Error {}

/** 検索クエリ: リポストとセンシティブを除外し、新しい順 */
export function buildQuery(query: string): string {
  const q = query.trim();
  return `${q} -is:retweet`;
}

export async function searchRecent(opts: { token: string; query: string; sinceId: string | null; base?: string; fetcher?: typeof fetch }): Promise<SearchResult> {
  const url = new URL("/2/tweets/search/recent", opts.base ?? X_API_BASE);
  url.searchParams.set("query", buildQuery(opts.query));
  url.searchParams.set("max_results", "10");
  if (opts.sinceId) url.searchParams.set("since_id", opts.sinceId);
  url.searchParams.set("tweet.fields", "created_at,possibly_sensitive,attachments,referenced_tweets");
  url.searchParams.set("expansions", "author_id,attachments.media_keys");
  url.searchParams.set("user.fields", "name,username,profile_image_url");
  url.searchParams.set("media.fields", "type,url,preview_image_url");

  const res = await (opts.fetcher ?? fetch)(url.toString(), { headers: { Authorization: `Bearer ${opts.token}` } });
  const body = (await res.json().catch(() => ({}))) as ApiResponse;
  if (!res.ok) {
    if (res.status === 401) throw new XApiError("Xのトークンが無効です");
    if (res.status === 402 || res.status === 403) throw new XApiError("Xのクレジット不足か、検索の権限がありません");
    if (res.status === 429) throw new XApiError("Xの取得回数の上限です。少し待ちます");
    throw new XApiError(`Xの取得に失敗しました (${res.status}) ${body.detail ?? body.title ?? ""}`.trim());
  }
  return { posts: parseResponse(body), newestId: body.meta?.newest_id ?? null };
}

export function parseResponse(body: ApiResponse): XPost[] {
  const users = new Map((body.includes?.users ?? []).map((u) => [u.id, u]));
  const media = new Map((body.includes?.media ?? []).map((m) => [m.media_key, m]));
  const posts: XPost[] = [];
  for (const t of body.data ?? []) {
    if (t.possibly_sensitive) continue;
    if (t.referenced_tweets?.some((r) => r.type === "retweeted")) continue;
    const u = t.author_id ? users.get(t.author_id) : undefined;
    if (!u) continue;
    const m = (t.attachments?.media_keys ?? []).map((k) => media.get(k)).find((x) => x && (x.url || x.preview_image_url));
    posts.push({
      id: t.id,
      // 末尾の t.co リンク(画像URL)は表示しない
      text: t.text.replace(/\s*https:\/\/t\.co\/\w+\s*$/g, "").trim(),
      name: u.name,
      username: u.username,
      // 大きめのアイコンを使う
      avatar: u.profile_image_url?.replace("_normal.", "_bigger.") ?? null,
      media: m ? (m.url ?? m.preview_image_url ?? null) : null,
      at: t.created_at ? Date.parse(t.created_at) : Date.now(),
      url: `https://x.com/${u.username}/status/${t.id}`,
    });
  }
  // 古い順に流す
  return posts.sort((a, b) => a.at - b.at);
}
