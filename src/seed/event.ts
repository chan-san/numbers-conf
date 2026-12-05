/**
 * ナンバーズカンファレンス2026 のシードデータ。
 * 参加者・景品・スポンサー・LT は本番データが届いたらここを差し替える。
 * (リセットしてもシードデータは消えない)
 */

export const EVENT = {
  title: "ナンバーズカンファレンス2026",
  date: "2026-12-02",
  hashtag: "#ナンバーズカンファレンス",
};

/** タイムテーブル(日本時間) */
export const SCHEDULE: { time: string; title: string; scene?: string }[] = [
  { time: "18:00", title: "開場・受付（ドリンクあり）" },
  { time: "18:30", title: "オープニングLT", scene: "lt" },
  { time: "18:35", title: "会場スポンサーLT", scene: "lt" },
  { time: "18:40", title: "ドリンクスポンサーLT", scene: "lt" },
  { time: "18:45", title: "乾杯 🍻・フード開始・歓談", scene: "kanpai" },
  { time: "19:00", title: "スポンサーLT", scene: "lt" },
  { time: "19:10", title: "キーノートLT", scene: "lt" },
  { time: "19:15", title: "休憩", scene: "break" },
  { time: "19:25", title: "LT（5分 × 4本）", scene: "lt" },
  { time: "19:45", title: "休憩", scene: "break" },
  { time: "19:55", title: "LT（5分 × 3本）", scene: "lt" },
  { time: "20:10", title: "歓談" },
  { time: "21:45", title: "締め、集合写真📷️", scene: "ending" },
  { time: "22:00", title: "撤収" },
];

export interface SeedParticipant {
  id: string;
  /** connpass の表示名 */
  name: string;
  /** connpass のユーザーID(大きいプロフィール画像を取るのに使う) */
  connpass?: string;
  /** ナンバー(Tシャツの番号) */
  number?: string;
  /** メインのアイコン(ナンバーのアイコン: /members/…)。なければ写真 */
  icon: string;
  /** connpass のプロフィール写真(本人が自分を見つけやすいように) */
  photo?: string;
}

/** 参加者(connpass の参加者リスト + ナンバーの対応表) */
export const PARTICIPANTS: SeedParticipant[] = [
  { id: "u01", name: "すどう", connpass: "canly_aki", number: "410", icon: "/members/m24.png", photo: "https://media.connpass.com/thumbs/ed/84/ed84a9950c63c532860d355df482fdab.png" },
  { id: "u02", name: "さとだい", connpass: "dskst9", number: "310", icon: "/members/m18.png", photo: "https://media.connpass.com/thumbs/2f/7b/2f7b719f4a2054d70b033533ecff258d.png" },
  { id: "u03", name: "さの", connpass: "genki-sano", number: "36", icon: "/members/m20.png", photo: "https://media.connpass.com/thumbs/cb/6d/cb6def5933d2f3046c766d0d936c1c74.png" },
  { id: "u04", name: "ななうぇぶ", connpass: "77web", number: "77", icon: "/members/m32.png", photo: "https://media.connpass.com/thumbs/65/1e/651eb29d45091f1979a1d8701c8e146f.png" },
  { id: "u05", name: "もりけん", connpass: "molmolken", number: "301", icon: "/members/m17.png", photo: "https://media.connpass.com/thumbs/63/c6/63c66893a2743cb763853543a0b2a3a9.png" },
  { id: "u06", name: "senna15", connpass: "senna15", number: "1007", icon: "/members/m06.png", photo: "https://dijsur42hqnz1.cloudfront.net/assets/common/icon_default-9f0e3b96021ff9bf4eac8e49fc43366572d598fcc4732e9b29bbe6ce3a14c36d.jpg" },
  { id: "u07", name: "wako", connpass: "WakoSato", number: "05", icon: "/members/m02.png", photo: "https://media.connpass.com/thumbs/ee/88/ee883564214ca7fbf401c9c19e519836.png" },
  { id: "u08", name: "寺井 省吾", connpass: "krpk1900", number: "1200", icon: "/members/m09.png", photo: "https://media.connpass.com/thumbs/d6/c1/d6c1d291f767bff41f07110045524e19.png" },
  { id: "u09", name: "ふみふみ", connpass: "FumiShibata", number: "2323", icon: "/members/m14.png", photo: "https://media.connpass.com/thumbs/19/33/1933473674b3366ffc924dd1c66acef3.png" },
  { id: "u10", name: "いくお", connpass: "IkuoOdanaka", number: "190", icon: "/members/m12.png", photo: "https://pbs.twimg.com/profile_images/2062650242047299585/OfXymAwP_400x400.jpg" },
  { id: "u11", name: "sora", connpass: "fujitani_sora", number: "ソラ", icon: "/members/m41.png", photo: "https://media.connpass.com/thumbs/8f/21/8f217b37fbc08cb213498aafd6e22da6.png" },
  { id: "u12", name: "ちゃん", connpass: "chanibarin", number: "1884", icon: "/members/m11.png", photo: "https://media.connpass.com/thumbs/23/1c/231c975aa409dc7536204f53f744e044.png" },
  { id: "u13", name: "mitz", connpass: "bufferings", number: "418", icon: "/members/m25.png", photo: "https://media.connpass.com/thumbs/39/d1/39d1b32596c25f835a6ee543f63b4a76.png" },
  { id: "u14", name: "youhei", connpass: "youhei", number: "40", icon: "/members/m22.png", photo: "https://media.connpass.com/thumbs/e0/ce/e0ce2c0eb11a9986f4cba8d42d0f6a69.png" },
  { id: "u15", name: "ヤノ", connpass: "ynndino88", number: "46", icon: "/members/m26.png", photo: "https://media.connpass.com/thumbs/51/36/513612ae7ccf69c21eec3ddc2efb62cd.png" },
  { id: "u17", name: "ogijun", connpass: "ogijun", number: "10.8ニャン", icon: "/members/m05.png", photo: "https://pbs.twimg.com/profile_images/1365310834381967365/YAdPPXf8_400x400.jpg" },
  { id: "u18", name: "tsumichan", connpass: "NatsumiIchioka", number: "23", icon: "/members/m13.png", photo: "https://media.connpass.com/thumbs/64/ac/64acf31eed41cefdd96bb920c29cf6d3.png" },
  { id: "u19", name: "青ごへいもち", connpass: "blue_goheimochi", number: "084", icon: "/members/m04.png", photo: "https://pbs.twimg.com/profile_images/2039466308765691904/lYdXdr5a_400x400.jpg" },
  { id: "u20", name: "スー", connpass: "SuguruOki", number: "4", icon: "/members/m21.png", photo: "https://media.connpass.com/thumbs/7b/29/7b296cd4f38f283b2c7730f3ddaf5456.png" },
  { id: "u21", name: "joy", connpass: "joooy100", number: "109", icon: "/members/m08.png", photo: "https://media.connpass.com/thumbs/80/9d/809d7b24af6a315b1668c7157acd03f9.png" },
  { id: "u22", name: "あらたま", connpass: "ar_tama", number: "0510", icon: "/members/m03.png", photo: "https://pbs.twimg.com/profile_images/1051297842763988992/50v2bvYw_400x400.jpg" },
  { id: "u23", name: "かっぱ", connpass: "kwappa", number: "408", icon: "/members/m23.png", photo: "https://media.connpass.com/thumbs/d1/67/d167131642a19013dfbf301c8f5efc15.png" },
  { id: "u24", name: "KojiKa", connpass: "noah0x00", number: "52", icon: "/members/m28.png", photo: "https://media.connpass.com/thumbs/0c/5b/0c5befa45b0b411aee33502ac4fd7d1e.png" },
  { id: "u25", name: "辻井　耀", connpass: "lettuce65", number: "241", icon: "/members/m15.png", photo: "https://media.connpass.com/thumbs/41/83/4183736add53a30aa13d78e0e777ee12.png" },
  { id: "u26", name: "inao", connpass: "inao", number: "170", icon: "/members/m10.png", photo: "https://media.connpass.com/thumbs/0d/98/0d9859b0e250680b1e55746e7d9d26c7.png" },
  { id: "u27", name: "研ちゃんくん鑽", connpass: "kenchan", number: "けんちゃん", icon: "/members/m37.png", photo: "https://media.connpass.com/thumbs/6e/8b/6e8b3d3fd2b606c2dc3b94ed72fa789e.png" },
  { id: "u28", name: "ゆかち", connpass: "ukanin", number: "0371", icon: "/members/m01.png", photo: "https://media.connpass.com/thumbs/3a/6b/3a6bf3740f70d0cc72a569489536c9ca.png" },
  { id: "u29", name: "takepro", connpass: "takeuchitakumi", number: "25", icon: "/members/m16.png", photo: "https://pbs.twimg.com/profile_images/378800000566942435/cbeadddecacea708ecc49bd03cf254ec_400x400.jpeg" },
  { id: "u30", name: "natty", connpass: "Natty44", number: "7", icon: "/members/m31.png", photo: "https://media.connpass.com/thumbs/57/e7/57e7bc3f4ce9524b2942703b86bf7892.png" },
  { id: "u31", name: "えび", connpass: "yasuda_haruna", number: "えび", icon: "/members/m36.png", photo: "https://pbs.twimg.com/profile_images/1834826146246279168/Q2HoQ5c8_400x400.jpg" },
  { id: "u32", name: "magnoliak", connpass: "magnolia_k_", number: "575", icon: "/members/m29.png", photo: "https://pbs.twimg.com/profile_images/899636153900441600/eqN8BrRZ_400x400.jpg" },
  { id: "u33", name: "もっち", connpass: "mottyzzz", number: "605", icon: "/members/m30.png", photo: "https://media.connpass.com/thumbs/e3/b2/e3b2c4c2c28275ed3012b9b09d5ea36f.png" },
  { id: "u35", name: "941", connpass: "941", number: "941", icon: "/members/m34.png", photo: "https://media.connpass.com/thumbs/b3/51/b3513807ce43b0da25cedd3d581e15a8.png" },
  { id: "u36", name: "ばばしお", connpass: "shiori_baba", number: "8840", icon: "/members/m33.png", photo: "https://media.connpass.com/thumbs/f2/5d/f25d4f098faf7b47ff5d236f57052d45.png" },
  { id: "u37", name: "みーた", connpass: "mikimhk", number: "みーた", icon: "/members/m40.png", photo: "https://media.connpass.com/thumbs/39/fb/39fb17e616c55f80a90af6ff570605f5.png" },
  { id: "u38", name: "みきてぃ", connpass: "mikiyakitahara", number: "みきてぃ", icon: "/members/m39.png", photo: "https://media.connpass.com/thumbs/a1/95/a195a2f4a0d266adf8d7bc8381af979c.png" },
  { id: "u39", name: "ことみん", connpass: "kotomi1338", number: "5103", icon: "/members/n5103.svg", photo: "https://media.connpass.com/thumbs/18/27/1827b0b013f4f2fd794b07753a9880d9.png" },
  { id: "u40", name: "kanesin", icon: "/members/kanesin.jpg" },
];

/** 景品(全40個)。image は public/prizes/ に置く(なければ絵文字) */
export const PRIZES: { id: string; name: string; emoji: string; total: number; tier: string; note?: string; image?: string }[] = [
  { id: "z1", tier: "上位賞", name: "くるりとデイリーバッグ", note: "チャコールブラック", emoji: "👜", total: 4, image: "/prizes/z1.png" },
  { id: "z2", tier: "上位賞", name: "ポーチ付きポケッタブルトート M", note: "ブラック", emoji: "👝", total: 4, image: "/prizes/z2.png" },
  { id: "z3", tier: "中位賞", name: "メッシュポケットサコッシュ", note: "ブラック", emoji: "🎒", total: 5, image: "/prizes/z3.png" },
  { id: "z4", tier: "中位賞", name: "フェアトレードキャンバスジップポーチ S", note: "ナイトブラック", emoji: "👛", total: 5, image: "/prizes/z4.png" },
  { id: "z5", tier: "中位賞", name: "クラブキャップ", note: "ブラック", emoji: "🧢", total: 5, image: "/prizes/z5.png" },
  { id: "z6", tier: "下位賞", name: "コットンフリル巾着 S", note: "ブラック", emoji: "🎁", total: 5, image: "/prizes/z6.png" },
  { id: "z7", tier: "下位賞", name: "メッシュフラットポリポーチ S", note: "チャコールブラック", emoji: "👝", total: 5, image: "/prizes/z7.png" },
  { id: "z8", tier: "下位賞", name: "タオルハンカチ S", note: "ホワイト", emoji: "🧻", total: 7, image: "/prizes/z8.png" },
];

/** スポンサー(仮) */
export const SPONSORS: { id: string; name: string; kind: string }[] = [
  { id: "s-venue", name: "KINTOテクノロジーズ", kind: "会場スポンサー" },
  { id: "s-941", name: "941", kind: "フード・ドリンクスポンサー" },
  { id: "s-310", name: "310", kind: "フード・ドリンクスポンサー" },
  { id: "s-beer", name: "RIKRI BREWING", kind: "ビールスポンサー" },
  { id: "s-goods", name: "SUZURI by GMOペパボ", kind: "グッズスポンサー" },
  { id: "s-take", name: "竹プロ", kind: "Special Thanks" },
];

/** 応援メッセージ(ふわふわ出てきて、押すと投稿・集計される) */
export const CHEERS: { id: string; text: string; emoji: string }[] = [
  { id: "beer", text: "ビールうますぎ！", emoji: "🍺" },
  { id: "food", text: "フード最高！", emoji: "🍕" },
  { id: "fun", text: "めっちゃ楽しい！", emoji: "🤩" },
  { id: "again", text: "来年もやりたい！", emoji: "🔁" },
  { id: "goods", text: "グッズ最高！", emoji: "🎁" },
  { id: "venue", text: "会場素敵！", emoji: "🏙️" },
  { id: "lt", text: "LTおもしろい！", emoji: "🎤" },
  { id: "thanks-org", text: "主催ありがとう！", emoji: "🙏" },
  ...SPONSORS.map((s) => ({ id: `thanks-${s.id}`, text: `${s.name}さんありがとう！`, emoji: "💐" })),
];

/**
 * LT。slides は次のいずれか(当日は投影画面の ⚙ から PDF アップロード / Googleスライド取り込みで差し替えもできる):
 *  - { type: "images", base: "/slides/opening/", count: 10, ext: "png" } → base + "1.png" 〜
 *  - { type: "pdf", url: "/slides/opening.pdf" }  (public/ に置いた PDF)
 *  - { type: "embed", url: "https://docs.google.com/presentation/d/.../embed" }
 */
export type Slides =
  | { type: "images"; base: string; count: number; ext: string }
  | { type: "pdf"; url: string }
  /** このアプリ内の HTML デッキ(#N でステップが進み、ぬるぬる動く) */
  | { type: "deck"; url: string; steps: number }
  | { type: "embed"; url: string }
  | null;
export const LTS: { id: string; title: string; speaker: string; minutes: number; slides: Slides }[] = [
  { id: "opening", title: "オープニング", speaker: "主催", minutes: 5, slides: { type: "deck", url: "/slides/opening/", steps: 26 } },
  { id: "venue", title: "会場スポンサーLT", speaker: "会場スポンサー株式会社", minutes: 5, slides: null },
  { id: "drink", title: "ドリンクスポンサーLT", speaker: "ドリンクスポンサー株式会社", minutes: 5, slides: null },
  { id: "sponsor", title: "スポンサーLT", speaker: "スポンサーA", minutes: 5, slides: null },
  { id: "keynote", title: "キーノートLT", speaker: "ゲスト", minutes: 5, slides: null },
  { id: "lt1", title: "LT 1", speaker: "登壇者1", minutes: 5, slides: null },
  { id: "lt2", title: "LT 2", speaker: "登壇者2", minutes: 5, slides: null },
  { id: "lt3", title: "LT 3", speaker: "登壇者3", minutes: 5, slides: null },
  { id: "lt4", title: "LT 4", speaker: "登壇者4", minutes: 5, slides: null },
  { id: "lt5", title: "LT 5", speaker: "登壇者5", minutes: 5, slides: null },
  { id: "lt6", title: "LT 6", speaker: "登壇者6", minutes: 5, slides: null },
  { id: "lt7", title: "LT 7", speaker: "登壇者7", minutes: 5, slides: null },
  { id: "suzuri", title: "SUZURIのグッズが良すぎる件", speaker: "たぶしょ", minutes: 3, slides: { type: "deck", url: "/slides/suzuri/", steps: 18 } },
];

/** ポイント(意味はないけどドパドパ) */
export const POINTS = {
  checkin: 100,
  stamp: 1,
  comment: 5,
  cheer: 10,
  photo: 20,
  superchat: 15,
  reach: 50,
  bingo: 300,
};
