# ナンバーズカンファレンス2026

2026-12-02 のイベント専用アプリ。開場からずっと使う。Cloudflare Workers + Hono + Durable Objects (TypeScript)。

## URL
- 参加者(スマホ): `/` … 自分のアイコンを選ぶだけで入る(ログインなし)。ブラウザを閉じても自動で戻る / 戻れなければ選び直すだけ
- 投影画面: `/host#key=主催者キー` … 一度開けばキーは端末に保存される
- リモコン(操作だけ): `/host#remote`(スマホなどで。投影PCと同時に開ける)
- 集計: `/api/admin/stats?key=主催者キー` / CSV: `/api/admin/export?kind=all&key=主催者キー`(kind: cheer, comment, stamp, superchat, points, checkin …)

主催者キーは Workers のシークレット `HOST_KEY`。**未設定だと主催者画面・管理APIは使えない**ので必ず設定する:
```bash
npx wrangler secret put HOST_KEY
```
ローカル(`npx wrangler dev`)では `.dev.vars` に `HOST_KEY=好きな文字列` を書く。

## シードデータ(`src/seed/event.ts`)
参加者・景品・スポンサー・タイムテーブル・LT・応援メッセージ・ポイント。差し替えて push するだけで反映(進行中のデータは残る)。
- 参加者アイコンは `public/icons/` に置き、`icon: "/icons/ファイル名"` で指定
- **LT登壇者**: 参加者画面の「🎤 LT準備」から、タイトル・PDFアップロード・Googleスライド取り込み/埋め込み・動作確認(保存は自動)
- **主催者**: ⚙ → LT →「LTの順番と登壇者」で枠ごとに参加者を割り当てて保存 →「このLTを映す」。
  割り当てた人のスマホが**発表モード**(大きい ◀ 戻る / 進む ▶・残り時間・今のページのプレビュー・タイマー開始)になる
- LTスライドはシードに `{ type: "pdf", url: "/slides/x.pdf" }` / `{ type: "images", ... }` / `{ type: "embed", url }` で書けるほか、
  **当日は投影画面の ⚙ → LT →「スライドを差し替える」から**(デプロイ不要):
  - 📄 PDFをアップロード(40MBまで。DBに保存されるのでどの端末から上げてもOK)
  - Googleスライドの URL →「取り込む」: サーバーが PDF に書き出して保存(共有を「リンクを知っている全員」に)
  - Googleスライドの URL →「埋め込みで使う」: アニメーション・動画を使う場合(ページ送りはスライド側をクリックして操作)
  - 取り込んだ PDF は ← → / PageUp PageDown(プレゼン用リモコン)でページ送り。リセットしても消えない

## シーン(投影画面の ⚙ / リモコンで切替)
| シーン | 投影画面 | 参加者画面 |
|---|---|---|
| 🏙️ 歓談 | QR・タイムテーブル・応援ランキング、チェックインした人のアイコンがふわふわ漂い、コメント/応援は吹き出しで出る。写真・Xの投稿も流れる | チャット・写真投稿 |
| 🎤 LT | スライド(← → / PageUp PageDown でページ送り)・タイマー・スタンプ・スパチャ・コメントが流れる | 大きいスタンプボタン・スパチャ |
| 🍻 乾杯 | 5秒カウントダウン → かんぱーい！ | カウントダウン・乾杯スタンプ |
| ☕ 休憩 | 休憩タイマー | タイマー |
| 🎰 ビンゴ | 抽選(効果音つき)・リーチ/ビンゴ演出・景品 | カード選択・自動で穴あき・景品GET |
| 📷 締め | 合計・応援ランキング・ポイントTOP10 | 自分のポイントと順位 |

- チェックインすると投影画面で大きく紹介 → 群衆に加わる
- 応援メッセージ(ビールうますぎ！など)はスマホにときどきふわっと出てきて、押すと投稿＆DBに記録
- スタンプ・コメント・応援・スパチャ・写真・リーチ・ビンゴでポイント(意味はないけどドパドパ)
- 音は投影PCで ⚙ →「音を出す」を押してから鳴る(ブラウザの制約)
- ⚙ →「デモモード」: ボットが参加者としてチェックイン・コメント・スタンプ・応援・スパチャ・ビンゴ(景品取得まで)をする。「シーンも自動」は約10分で歓談→LT→乾杯→歓談→LT→休憩→ビンゴ→締めと進む。画面を開いている人には成りすまさない
- ⚙ →「練習データをリセット」で、シード以外(チェックイン・ポイント・投稿・ビンゴ)を全消去

## データ
Durable Object 内蔵の SQLite に保存。
- `state` 進行状態 / `participants` 参加者(チェックイン時刻・ポイント) / `events` 出来事ログ(集計用) / `photos` 写真

## 構成

```
src/seed/event.ts     シードデータ
src/server/index.ts   Hono ルーティング(API)
src/server/room.ts    Durable Object「Room」: SQLite 保存・アラーム・WebSocket(Hibernation API)
src/shared/engine.ts  進行(シーン・チェックイン・ポイント・応援・LT・ビンゴ・リセット)
src/client/app.ts     参加者画面 / host.ts 投影画面 / crowd.ts 群衆 / sound.ts 効果音
src/shared/           そのほか共通の型・カード生成・ライン判定・アイコン定義・Xアカウント解析
src/demo/             デモ用の疑似サーバー(fetch / WebSocket を差し替え)
src/client/           画面のTS(esbuild で public/assets/ にバンドル)
public/               HTML / CSS(Workers Static Assets)
```

- ルームごとに1つの Durable Object(SQLite backend)。アイコン画像も DO ストレージに保存するので R2 などの追加設定は不要
- Xのアイコンは [unavatar.io](https://unavatar.io) 経由で表示(取得できない場合は頭文字アイコン)

## 開発

```bash
npm install
npm run dev        # http://localhost:8787
npm run typecheck
```

## デプロイ

### GitHub 連携(Workers Builds)
Cloudflare ダッシュボード → Workers & Pages → このリポジトリを接続すると、本番ブランチへの push で自動デプロイされる。
- Worker 名は `bingo`(wrangler.jsonc の `name` と一致させる)
- ビルドコマンドは不要(`wrangler deploy` が `npm run build:client` を実行する)
- デプロイコマンド: `npx wrangler deploy`
- Durable Objects を使っているため、ブランチごとのプレビューURLは使えない。本番ブランチに入れて確認する

### 手元から
```bash
npx wrangler login
npm run deploy
```

## デザインメモ

- 数字と B/I/N/G/O は `src/client/numfont.ts` に「Numbers」書体を参考に起こした SVG グリフ(フォントファイルは未使用)。CSS mask で切り抜くので、ホロ・グリッター・Tシャツ風の斜め差し色などを CSS だけで塗れる
- 見出しの和文は Dela Gothic One(@fontsource で自前配信、SIL OFL)

## アイコンの差し替え

`public/icons/p01.svg` 〜 `p42.svg` は仮の画像(`node scripts/gen-icons.mjs` で生成)。
本番の画像に差し替えるときは同じファイル名で置く。PNG などにする場合は `src/shared/icons.ts` の `ICON_EXT` を変更。

## 数字の書体

`src/client/numfont.ts`。0・1・4・8 は提供画像からトレースした字形、ほかの数字と B/I/N/G/O はその寸法に合わせて作図。

## Xの投稿を流す(X API)

X API v2 の最近の投稿検索(`GET /2/tweets/search/recent`)を使う。X API は従量課金(取得した投稿の件数ぶん)なので、
主催者画面を開いている間だけ30秒ごとに、前回より新しい投稿(`since_id`)だけを取りにいく。

1. [X Developer Console](https://console.x.com/) でアプリを作り、クレジットを購入して Bearer Token を発行
2. Workers にシークレットとして登録

```bash
npx wrangler secret put X_BEARER_TOKEN
```

ローカル開発では `.dev.vars` に `X_BEARER_TOKEN=...` を書く(コミットしない)。
3. 主催者画面の ⚙ →「Xの投稿を流す」で検索語(`#LTK` など)を入れて「流す」にチェックして保存

- リポスト・センシティブ判定の投稿は除外、NGワードを含む投稿も除外
- 投影画面のカードにマウスを乗せると出る × で、その投稿を流さないようにできる
- 投稿者名・@ユーザー名・アイコン・Xロゴを表示し、本文は改変しない(末尾の画像URLだけ省略)
