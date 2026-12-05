/**
 * X(旧Twitter)アカウント入力を正規化してユーザー名だけを取り出す。
 * 受け付ける形式:
 *   - https://x.com/name, https://twitter.com/name, x.com/name (クエリ・パス付きも可)
 *   - @name
 *   - name
 * X のユーザー名は英数字とアンダースコアで 1〜15 文字。
 */
export function parseXHandle(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim();
  if (!s) return null;

  const urlMatch = s.match(
    /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:#!\/)?@?([^/?#\s]+)/i,
  );
  if (urlMatch) s = urlMatch[1];

  s = s.replace(/^@/, "");
  if (!/^[A-Za-z0-9_]{1,15}$/.test(s)) return null;

  // プロフィールではない予約パス
  const reserved = ["home", "explore", "i", "intent", "search", "settings", "messages", "notifications", "share"];
  if (reserved.includes(s.toLowerCase())) return null;
  return s;
}

/** X のプロフィール画像URL(unavatar.io 経由) */
export function xAvatarUrl(handle: string): string {
  return `https://unavatar.io/x/${encodeURIComponent(handle)}`;
}
