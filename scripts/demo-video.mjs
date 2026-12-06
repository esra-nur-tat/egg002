#!/usr/bin/env node
// ~1 dakikalik demo videosu: gercek uygulamayi Chrome'da otomatik gezer, ustune efekt katmani
// (giris/cikis kartlari, alt yazilar, yakinlasma, imlec + tiklama, sayfa gecisleri) ekler,
// kareleri CDP screencast ile yakalar ve ffmpeg ile MP4'e cevirir.
//
//   node scripts/demo-video.mjs [donem] [sohbet.json] [cikti.mp4]
//   varsayilan: 2025H1  /tmp/egg2-demo/chat.json  ~/Desktop/my-eras-demo.mp4
//
// sohbet.json: [{kind:"opener", reply, opener}, {kind:"reply", q, reply}, ...] — modelden
// onceden alinmis GERCEK cevaplar; kayit sirasinda /api/chat bunlarla yanitlanir ki
// bekleme suresi videoyu uzatmasin. Sunucu (npm run serve) acik olmali.

import { mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";

const PERIOD = process.argv[2] ?? "2025H1";
const CHAT = JSON.parse(readFileSync(process.argv[3] ?? "/tmp/egg2-demo/chat.json", "utf8"));
const OUT = process.argv[4] ?? join(homedir(), "Desktop", "my-eras-demo.mp4");
const BASE = "http://127.0.0.1:8787";
const FR = "/tmp/egg2-demo/frames";
// 1280x720 duzen, 1.5x piksel yogunlugu -> arayuz buyuk ve keskin 1920x1080 kareler
const W = 1280, H = 720, DPR = 1.5;

rmSync(FR, { recursive: true, force: true });
mkdirSync(FR, { recursive: true });

// ---------- efekt katmani (sayfaya enjekte edilir) ----------
const FX = () => {
  const css = `
  #fx-scan{position:fixed;inset:0;pointer-events:none;z-index:9990;opacity:.07;background:repeating-linear-gradient(0deg,#000 0 1px,transparent 1px 3px)}
  #fx-vig{position:fixed;inset:0;pointer-events:none;z-index:9991;background:radial-gradient(ellipse at center,transparent 60%,rgba(18,7,36,.28) 100%)}
  #fx-flash{position:fixed;inset:0;pointer-events:none;z-index:9995;background:#fff8f1;opacity:0;transition:opacity .32s ease}
  #fx-card{position:fixed;inset:0;z-index:9996;background:#120724;color:#FFFCF8;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .8s ease;pointer-events:none;font-family:"Space Mono",monospace}
  #fx-card::before{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(255,255,255,.04) 0 1px,transparent 1px 3px)}
  #fx-card .in{position:relative;text-align:center}
  #fx-card .term{color:#A8CFC0;font-size:18px;text-align:left;min-height:84px;white-space:pre}
  #fx-card .t{font-size:84px;font-weight:700;color:#FFD8E6;letter-spacing:-2px;line-height:1;opacity:0;transform:translateY(24px) scale(.96);transition:all 1s cubic-bezier(.2,.8,.2,1);text-shadow:4px 4px 0 #671144}
  #fx-card .s{font-size:22px;color:#E87CB0;margin-top:18px;opacity:0;transition:opacity 1s ease .4s}
  #fx-card .m{font-size:16px;color:#A8CFC0;margin-top:28px;opacity:0;transition:opacity 1s ease .9s}
  #fx-card.on .t{opacity:1;transform:none} #fx-card.on .s,#fx-card.on .m{opacity:1}
  #fx-cap{position:fixed;left:50%;bottom:64px;z-index:9994;transform:translate(-50%,30px);opacity:0;transition:all .55s cubic-bezier(.2,.8,.2,1);
    background:#120724;color:#FFD8E6;font-family:"Space Mono",monospace;font-size:21px;font-weight:700;padding:12px 22px;border-left:5px solid #E87CB0;border-radius:8px;box-shadow:4px 4px 0 #0A0318;white-space:nowrap;pointer-events:none}
  #fx-cap .l{display:block;font-size:11px;color:#A8CFC0;font-weight:400;letter-spacing:2px;margin-bottom:4px}
  #fx-cap.on{opacity:1;transform:translate(-50%,0)}
  #fx-cap.top{bottom:auto;top:132px} #fx-cap.right{left:auto;right:36px;transform:translate(0,30px)} #fx-cap.right.on{transform:none} #fx-cap.light{background:#FFD8E6;color:#120724;box-shadow:6px 6px 0 #671144} #fx-cap.light .l{color:#9a3c6d}
  #fx-cur{position:fixed;left:0;top:0;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;border:4px solid #E87CB0;background:rgba(232,124,176,.18);z-index:9997;pointer-events:none;
    transition:transform 1s cubic-bezier(.65,0,.35,1),opacity .4s;opacity:0;box-shadow:0 0 0 3px rgba(255,255,255,.7)}
  .fx-rip{position:fixed;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;border:4px solid #E87CB0;z-index:9997;pointer-events:none;animation:fxrip .7s ease-out forwards}
  @keyframes fxrip{to{transform:scale(3.2);opacity:0}}
  main{transition:transform 2.6s cubic-bezier(.33,0,.2,1);will-change:transform}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  for (const id of ["fx-scan", "fx-vig", "fx-flash", "fx-cap", "fx-cur"]) { const d = document.createElement("div"); d.id = id; document.body.appendChild(d); }
  const card = document.createElement("div"); card.id = "fx-card"; card.innerHTML = '<div class="in"></div>'; document.body.appendChild(card);
  const $ = (s) => document.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let cx = innerWidth / 2, cy = innerHeight / 2;
  window.fx = {
    async card(term, title, sub, meta) {
      const c = $("#fx-card"); c.classList.remove("on");
      c.querySelector(".in").innerHTML = `<div class="term"></div><div class="t">${title}</div><div class="s">${sub}</div><div class="m">${meta ?? ""}</div>`;
      c.style.opacity = 1; await sleep(500);
      const t = c.querySelector(".term");
      for (const line of term) { for (const ch of line) { t.textContent += ch; await sleep(28); } t.textContent += "\n"; await sleep(180); }
      c.classList.add("on");
    },
    async cardHide() { $("#fx-card").style.opacity = 0; await sleep(850); },
    cap(label, text, opts = {}) { const c = $("#fx-cap"); c.className = ""; c.innerHTML = `<span class="l">${label}</span>${text}`; void c.offsetWidth; c.className = ["on", opts.top && "top", opts.right && "right", opts.light && "light"].filter(Boolean).join(" "); },
    capHide() { $("#fx-cap").classList.remove("on"); },
    async flash(fn) { $("#fx-flash").style.opacity = 1; await sleep(340); await fn?.(); await sleep(450); $("#fx-flash").style.opacity = 0; await sleep(340); },
    cursorShow(x, y) { const c = $("#fx-cur"); c.style.transition = "none"; cx = x; cy = y; c.style.transform = `translate(${x}px,${y}px)`; void c.offsetWidth; c.style.transition = ""; c.style.opacity = 1; },
    async cursorTo(x, y) { const c = $("#fx-cur"); c.style.opacity = 1; c.style.transform = `translate(${x}px,${y}px)`; cx = x; cy = y; await sleep(1050); },
    async ripple() { const r = document.createElement("div"); r.className = "fx-rip"; r.style.left = cx + "px"; r.style.top = cy + "px"; document.body.appendChild(r); await sleep(260); setTimeout(() => r.remove(), 800); },
    cursorHide() { $("#fx-cur").style.opacity = 0; },
    center(sel) { const el = typeof sel === "string" ? document.querySelector(sel) : sel; const b = el.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; },
    zoom(sel, scale, ms = 2600) {
      const m = $("main"), el = document.querySelector(sel);
      m.style.transitionDuration = ms + "ms";
      if (!el) { m.style.transform = ""; return; }
      const b = el.getBoundingClientRect(), mb = m.getBoundingClientRect();
      m.style.transformOrigin = `${b.left + b.width / 2 - mb.left}px ${b.top + b.height / 2 - mb.top}px`;
      m.style.transform = `scale(${scale})`;
    },
    unzoom(ms = 1200) { const m = $("main"); m.style.transitionDuration = ms + "ms"; m.style.transform = ""; },
    async scrollTo(y, ms = 1400) {
      const y0 = scrollY, t0 = performance.now(), ease = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
      await new Promise((res) => { const step = (now) => { const t = Math.min(1, (now - t0) / ms); scrollTo(0, y0 + (y - y0) * ease(t)); t < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
    },
    elY(sel, offset = 120) { const el = [...document.querySelectorAll(sel.split("|")[0])].find((e) => !sel.includes("|") || e.textContent.includes(sel.split("|")[1])); return el ? el.getBoundingClientRect().top + scrollY - offset : scrollY; },
  };
};

// ---------- kayit ----------
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--hide-scrollbars", "--force-color-profile=srgb"] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR, locale: "tr-TR", timezoneId: "Europe/Istanbul" });
await ctx.addInitScript(() => localStorage.setItem("dka-muted", "1"));
const page = await ctx.newPage();

// /api/chat: onceden alinmis gercek cevaplar, kisa "yaziyor" beklemesiyle
let turn = 0;
await page.route("**/api/chat", async (route) => {
  const c = CHAT[Math.min(turn++, CHAT.length - 1)];
  await new Promise((r) => setTimeout(r, 2300));
  await route.fulfill({ contentType: "application/json", body: JSON.stringify({ reply: c.reply, provider: "opencode-go", persona: true, ...(c.opener && { opener: c.opener }) }) });
});

await page.goto(`${BASE}/#/`);
await page.waitForSelector(`main a[href="#/${PERIOD}"]`);
await page.evaluate(() => document.fonts.ready);
await page.evaluate(FX);
await page.evaluate(() => fx.card([], "", "", "")); // kayit baslamadan siyah kart
await page.waitForTimeout(600);

const cdp = await ctx.newCDPSession(page);
const frames = [];
let n = 0;
cdp.on("Page.screencastFrame", async ({ data, metadata, sessionId }) => {
  const f = join(FR, `f${String(n++).padStart(6, "0")}.jpg`);
  writeFileSync(f, Buffer.from(data, "base64"));
  frames.push({ f, t: metadata.timestamp });
  try { await cdp.send("Page.screencastFrameAck", { sessionId }); } catch { /* kapanis */ }
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W * DPR, maxHeight: H * DPR, everyNthFrame: 1 });

const fx = (fn, ...a) => page.evaluate(fn, ...a);
const wait = (ms) => page.waitForTimeout(ms);
const clickAt = async (sel) => {
  const [x, y] = await page.evaluate((s) => fx.center(s), sel);
  await fx(([x, y]) => fx.cursorTo(x, y), [x, y]);
  await fx(() => fx.ripple());
  return [x, y];
};
const go = (hash) => fx((h) => fx.flash(() => { location.hash = h; return new Promise((r) => setTimeout(r, 250)); }), hash);
const meta = await page.evaluate(async (p) => {
  const list = (await (await fetch("/api/periods")).json()).filter((e) => e.ready).sort((a, b) => a.period.localeCompare(b.period));
  const i = list.findIndex((e) => e.period === p);
  const R = (n) => [["X", 10], ["IX", 9], ["V", 5], ["IV", 4], ["I", 1]].reduce((s, [r, v]) => { while (n >= v) { s += r; n -= v; } return s; }, "");
  return { roman: R(i + 1), ago: list[i].ago, label: list[i].label };
}, PERIOD);
const LBL = `BÖLÜM ${meta.roman} · ${meta.ago.toLocaleUpperCase("tr")}`;

// 1) giris karti
await fx(() => fx.card(["> dka.exe --arşiv", "> 4 platform · 12 bölüm · 6'şar ay", "> arşiv kilidi açılıyor… ✦"], "MY ERAS", "geçmiş versiyonlarınla konuş", "Dijital Kişilik Arşivi"));
await wait(1800);
await fx(() => fx.cardHide());

// 2) bolumler
await fx(() => fx.cap("DİJİTAL KİŞİLİK ARŞİVİ", "Her bölüm, hayatının altı ayı"));
await fx(() => fx.cursorShow(1000, 600));
await fx(() => fx.zoom("main", 1.04, 4200));
await wait(1600);
await fx(() => fx.unzoom(600));
await wait(300);
await clickAt(`main a[href="#/${PERIOD}"]`);
await fx(() => fx.capHide());
await go(`#/${PERIOD}`);

// 3) kapak
await fx(() => fx.cursorHide());
await fx((l) => fx.cap(l, "Bölümün kapağı: o dönemden kendi fotoğrafın"), LBL);
await fx(() => fx.zoom("main h1", 1.07, 3600));
await wait(3200);
await fx(() => fx.unzoom(700));
await wait(500);
await fx(([x, y]) => fx.cursorShow(x, y), [930, 640]);
await clickAt('main a[href$="/recap"].min-w-\\[240px\\]');
await fx(() => fx.capHide());
await go(`#/${PERIOD}/recap`);

// 4) recap
await fx(() => fx.cursorHide());
await fx(() => fx.scrollTo(fx.elY("main section h2|Zafer", 150), 900));
await fx((l) => fx.cap(l, "Büyük anlar — kendi yazdıklarından"), LBL);
await fx(() => fx.zoom("main section", 1.22, 2600));
await wait(2800);
await fx(() => fx.unzoom(800));
await fx(() => fx.cap("DÖNEMİN İNSANI", "En çok yazıştığın kişi, o dönemki halinizle"));
await wait(400);
await fx(() => { const h = [...document.querySelectorAll("main h3")].find((e) => e.textContent.includes("Dönemin İnsanı")); h.closest("div.rounded-xl").id = "fx-person"; });
await fx(() => fx.zoom("#fx-person", 1.3, 2200));
await wait(2600);
await fx(() => fx.unzoom(700));
await wait(300);
await fx(() => fx.scrollTo(fx.elY("main section h2|O Zaman", 110), 1500));
await fx(() => fx.cap("O ZAMAN → ŞİMDİ", "1,5 yıl önceki sen ile bugünkü sen"));
await wait(3000);
await fx(() => fx.capHide());
await go(`#/${PERIOD}/odak`);

// 5) donemin odagi
await fx(() => fx.cap("DÖNEMİN ODAĞI", "Dinlediklerin, ruh hâlin, hedeflerin"));
await wait(1700);
await fx(() => { document.querySelector(".animate-bob").closest("section").id = "fx-mood"; document.querySelector(".animate-bob").parentElement.id = "fx-ava"; });
await fx(() => fx.zoom("#fx-ava", 2.2, 2400));
await fx(() => fx.cap("TERS YÜZ AVATARI", "Baskın duygundan çizilen piksel-art sen", { light: true }));
await wait(3000);
await fx(() => fx.unzoom(900));
await wait(400);
await fx(() => fx.zoom('#fx-mood svg[viewBox="0 0 680 270"]', 1.45, 2000));
await fx(() => fx.cap("RUH HÂLİ GRAFİĞİ", "Altı ayın inişleri ve çıkışları"));
await wait(2400);
await fx(() => fx.unzoom(600));
await fx(() => fx.capHide());
await go(`#/${PERIOD}/sohbet`);

// 6) sohbet
await fx(() => fx.cap("GEÇMİŞİMLE SOHBET", "Ve o zamanki kendinle konuş", { top: true, light: true }));
await page.waitForSelector("#feed .msg", { timeout: 15000 });
await wait(2600);
await fx(() => fx.capHide());
const questions = CHAT.filter((c) => c.kind === "reply");
for (const [i, q] of questions.entries()) {
  await page.locator("#chatIn").click();
  await page.locator("#chatIn").pressSequentially(q.q, { delay: 34 });
  await wait(250);
  await page.locator("#chatForm button[type=submit]").click();
  await page.waitForFunction((k) => document.querySelectorAll("#feed .msg").length >= k, 2 * (i + 2) - 1, { timeout: 20000 });
  if (i === questions.length - 1) await fx(() => fx.cap("SONRASINI BİLMEZ", "…ama merak eder", { top: true, right: true, light: true }));
  await wait(i === questions.length - 1 ? 4200 : 3200);
}
await fx(() => fx.capHide());

// 7) cikis karti
await fx(() => fx.card([], "MY ERAS", "veri senin cihazında kalır", "github.com/esra-nur-tat/egg002"));
await wait(3600);

await cdp.send("Page.stopScreencast");
await wait(300);
await browser.close();

// ---------- MP4 ----------
frames.sort((a, b) => a.t - b.t);
const list = frames.map((fr, i) => `file '${fr.f}'\nduration ${Math.max(0.001, ((frames[i + 1]?.t ?? fr.t + 0.5) - fr.t)).toFixed(4)}`).join("\n") + `\nfile '${frames.at(-1).f}'\n`;
writeFileSync(join(FR, "list.txt"), list);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(FR, "list.txt"),
  "-vf", "fps=30,scale=1920:1080:flags=lanczos,format=yuv420p,fade=t=in:st=0:d=0.6",
  "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-movflags", "+faststart", OUT], { stdio: "inherit" });
const dur = frames.at(-1).t - frames[0].t;
console.log(`tamam: ${OUT} · ${frames.length} kare · ${dur.toFixed(1)} sn`);
