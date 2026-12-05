import { engine, HOST_KEY, ROOM_ID, install, startBots, startXSamples } from "./mock";
import { placeholderIconDataUrl } from "../shared/icons";

(globalThis as { __BINGO__?: object }).__BINGO__ = { roomId: ROOM_ID, hostKey: HOST_KEY, joinUrl: "https://numbers-bingo.example/r/demo", presetIcon: placeholderIconDataUrl };
install();

async function boot() {
  const player = document.getElementById("player-view")!;
  const host = document.getElementById("host-view")!;

  // 各画面モジュールは読み込み時の #app に描画するので、順番に id を付け替えて読み込む
  player.id = "app";
  await import("../client/join");
  player.id = "player-view";
  host.id = "app";
  await import("../client/host");
  host.id = "host-view";

  const tabs = document.querySelectorAll<HTMLButtonElement>(".demo-switch [data-mode]");
  const show = (mode: string) => {
    player.hidden = mode !== "player";
    host.hidden = mode !== "host";
    document.body.classList.toggle("demo-host", mode === "host");
    document.body.classList.toggle("demo-player", mode === "player");
    tabs.forEach((t) => t.setAttribute("aria-pressed", String(t.dataset.mode === mode)));
    window.scrollTo(0, 0);
  };
  tabs.forEach((t) => t.addEventListener("click", () => show(t.dataset.mode!)));
  show(location.hash === "#host" ? "host" : "player");
  startBots();
  startXSamples();

  // デモ用のスタートボタン(本番では主催者画面の ⚙ から)
  const startBtn = document.getElementById("demo-start") as HTMLButtonElement;
  startBtn.addEventListener("click", () => engine.start());
  const sync = () => {
    startBtn.hidden = engine.state.phase !== "lobby";
    requestAnimationFrame(sync);
  };
  sync();
}
boot();
