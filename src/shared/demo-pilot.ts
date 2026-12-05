/**
 * デモモード(自動操縦)。本番の Durable Object の中で動き、ボットが参加者として
 * チェックイン・コメント・スタンプ・応援・スパチャ・ビンゴをする。
 * mode=auto ではシーンも台本どおりに自動で進める。
 * 実際に画面を開いている人(live)にはボットは成りすまさない。
 */
import { CHEERS, LTS, PARTICIPANTS } from "../seed/event";
import { STAMPS, SUPERCHAT_TIERS, type DemoMode, type Scene } from "./types";
import type { Engine, PlayerState } from "./engine";

type Step = { scene: Scene; sec: number; lt?: number; minutes?: number };

/** 台本(だいたい10分で一周) */
export const DEMO_SCRIPT: Step[] = [
  { scene: "idle", sec: 50 },
  { scene: "lt", sec: 45, lt: 0 },
  { scene: "kanpai", sec: 15 },
  { scene: "idle", sec: 35 },
  { scene: "lt", sec: 35, lt: 1 },
  { scene: "break", sec: 20, minutes: 1 },
  { scene: "bingo", sec: 300 },
  { scene: "ending", sec: 60 },
];

const COMMENTS: Record<string, string[]> = {
  idle: ["こんばんは〜！", "受付すぐ終わった", "ドリンクどこ？", "今日たのしみ！", "はじめまして🙌", "会場きれい", "ビールもらった🍺", "知り合いいた！", "LT何時から？", "グッズかわいい"],
  lt: ["わかる〜", "それな", "めっちゃ良い", "なるほど！", "笑った😂", "スライドきれい", "メモった", "神LT", "拍手👏", "続き聞きたい"],
  kanpai: ["かんぱーい！", "🍻🍻🍻", "乾杯！！", "うまい！", "おつかれさま〜"],
  break: ["トイレ行こ", "ドリンクおかわり", "さっきのLT良かった", "フードうまい"],
  bingo: ["リーチほしい", "あと1つ…！", "その数字ちょうだい", "全然開かない😱", "ゲーム機ほしい", "神引き来い", "きたー！"],
  ending: ["ありがとうございました！", "来年も来ます！", "楽しかった〜", "おつかれさまでした🙏", "集合写真！"],
};
const SC_TEXTS = ["最高！", "ありがとう！", "次も聞きたい！", "🔥🔥🔥", "", "応援してます！"];

const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export class DemoPilot {
  constructor(
    private engine: Engine,
    private liveIds: () => Set<string>,
  ) {}

  get mode(): DemoMode {
    return this.engine.state.demo?.mode ?? "off";
  }

  setMode(mode: DemoMode, now: number, speed = 1) {
    const s = this.engine.state;
    if (mode === "off") delete s.demo;
    else {
      s.demo = { mode, step: -1, stepAt: now, speed: Math.max(1, Math.min(10, speed)) };
      if (mode === "auto") this.goStep(0, now);
    }
    this.engine.touch();
  }

  /** 次に呼んでほしい時刻 */
  nextAt(now: number): number | null {
    return this.mode === "off" ? null : now + 900 + Math.random() * 1400;
  }

  private bots(): PlayerState[] {
    const live = this.liveIds();
    return Object.values(this.engine.state.players).filter((p) => !live.has(p.id));
  }

  private goStep(i: number, now: number) {
    const s = this.engine.state;
    const step = DEMO_SCRIPT[i];
    if (!s.demo || !step) return;
    s.demo.step = i;
    s.demo.stepAt = now;
    if (step.scene === "lt") {
      this.engine.lt({ index: Math.min(step.lt ?? 0, LTS.length - 1) });
      this.engine.lt({ timer: "start" });
      this.engine.setScene("lt");
    } else if (step.scene === "kanpai") this.engine.kanpai();
    else if (step.scene === "break") this.engine.startBreak(step.minutes ?? 1);
    else if (step.scene === "bingo") {
      this.engine.setScene("bingo");
      this.engine.setInterval(5000);
      // ボットはカードを選んで景品を狙う
      for (const p of this.bots()) {
        if (!p.checkedInAt) continue;
        if (!p.card) this.engine.selectCard(p.token, Math.floor(Math.random() * 5));
        const prizes = s.prizes;
        if (prizes.length) this.engine.setPrizePref(p.id, pick(prizes).id);
      }
    } else this.engine.setScene(step.scene);
  }

  tick(now: number) {
    const s = this.engine.state;
    const demo = s.demo;
    if (!demo) return;

    // ---- 台本 ----
    if (demo.mode === "auto") {
      const step = DEMO_SCRIPT[demo.step];
      const elapsed = ((now - demo.stepAt) / 1000) * (demo.speed ?? 1);
      if (step?.scene === "lt") {
        // スライドを自動でめくる
        const pages = this.engine.slidePages(s.lt.index);
        if (pages && elapsed > 4 && Math.floor(elapsed) % 8 === 0) this.engine.lt({ slide: (s.lt.slide % pages) + 1 });
      }
      if (step?.scene === "bingo") {
        if (s.phase === "lobby" && elapsed > 10) this.engine.start();
        // ビンゴしたボットは少し迷ってから景品を取る
        for (const p of this.bots()) {
          if (p.waiting && p.bingoAt && now - p.bingoAt > 3500 + (p.id.charCodeAt(p.id.length - 1) % 4) * 1000) {
            const avail = s.prizes.filter((z) => z.winners.length < z.total);
            const want = avail.find((z) => z.id === p.prizePref) ?? (avail.length ? pick(avail) : null);
            if (want) {
              try {
                this.engine.claim(p.id, want.id);
              } catch {
                /* 先を越された */
              }
            }
          }
        }
      }
      const done = step && (elapsed >= step.sec || (step.scene === "bingo" && s.phase === "finished" && elapsed > 20));
      if (done) {
        if (demo.step + 1 < DEMO_SCRIPT.length) this.goStep(demo.step + 1, now);
        else {
          // 台本おわり: にぎやかしだけ続ける
          demo.mode = "crowd";
          this.engine.touch();
        }
      }
    }

    // ---- にぎやかし ----
    const bots = this.bots();
    const outside = bots.filter((p) => !p.checkedInAt);
    const inside = bots.filter((p) => p.checkedInAt);
    const scene = s.scene;
    // 人が集まってくる(全体の8割くらいまで)
    const target = Math.ceil(PARTICIPANTS.length * 0.8);
    const checkedIn = Object.values(s.players).filter((p) => p.checkedInAt).length;
    if (outside.length && checkedIn < target && Math.random() < (scene === "idle" ? 0.45 : 0.15)) {
      this.engine.checkin(pick(outside).id);
      return;
    }
    if (!inside.length) return;
    const who = pick(inside);
    const r = Math.random();
    if (scene === "lt") {
      if (r < 0.5) this.engine.stamp(who.id, pick(STAMPS));
      else if (r < 0.62) this.engine.superchat(who.id, pick(SUPERCHAT_TIERS).tier, pick(SC_TEXTS));
      else if (r < 0.82) this.engine.comment(who.id, pick(COMMENTS.lt));
      else this.engine.cheer(who.id, "lt");
      // 連打感
      if (Math.random() < 0.5) this.engine.stamp(pick(inside).id, pick(STAMPS));
    } else if (scene === "bingo") {
      if (r < 0.45) this.engine.stamp(who.id, pick(STAMPS));
      else if (r < 0.75) this.engine.comment(who.id, pick(COMMENTS.bingo));
    } else {
      if (r < 0.35) this.engine.comment(who.id, pick(COMMENTS[scene] ?? COMMENTS.idle));
      else if (r < 0.65) this.engine.cheer(who.id, pick(CHEERS).id);
      else this.engine.stamp(who.id, scene === "kanpai" ? "🍺" : pick(STAMPS));
    }
  }
}
