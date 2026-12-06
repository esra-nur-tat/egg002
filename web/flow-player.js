// Akış oynatıcısı (klasik script, bağımlılık yok): hem web uygulamasında hem de my-data/_flow/<dönem>/index.html
// içine gömülü tek dosya olarak kullanılır. Kareler 320x180'e indirilip büyütülür (piksel kilidi).
//   FlowPlayer.mount(kök, [{ story, manifest, base }], { theme: "noel", snow: true, title: {h, t}, endCard: [[h, t], …], credits: true })
//   story: { baslik, anlatici, kapanis, gorev, kareler: [{ay, puan, altyazi}], ekler?: kapanis_ekleri }
//   manifest: { frames: [dosya], clips: [{to, file}] } — boşsa düz renk kareler (fal.ai'siz önizleme)
// Metinler yalnızca textContent ile yazılır. Dış istek yapmaz: yalnızca verilen base altındaki dosyalar.
(function (g) {
  const W = 320, H = 180;
  let styled = false;
  const CSS = `
.fp{width:100%;max-width:1100px;margin:0 auto;color:#f4e9d8;font-family:"Space Mono",monospace;display:flex;flex-direction:column;align-items:center}
.fp-stage{width:100%;aspect-ratio:16/9;background:#000;position:relative;overflow:hidden;border-radius:8px}
.fp-noel .fp-stage{box-shadow:0 0 0 4px #b3122b,0 0 0 8px #d9b44a,0 8px 30px #0008}
.fp-c,.fp-snow{position:absolute;inset:0;width:100%;height:100%;display:block}
.fp-c{image-rendering:pixelated}.fp-snow{pointer-events:none}
.fp-ay{position:absolute;left:3%;top:4%;background:#000c;border:2px solid #ff8c69;color:#ff8c69;padding:4px 10px;font-size:clamp(11px,1.6vw,16px);display:none}
.fp-cap{position:absolute;left:3%;right:3%;bottom:4%;background:#000c;border:2px solid #f4e9d8;padding:10px 14px;font-size:clamp(11px,1.6vw,16px);line-height:1.4}
.fp-title{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;background:#000d;padding:6%}
.fp-title b{font-size:clamp(22px,5vw,54px);letter-spacing:.08em}.fp-title span{margin-top:12px;font-size:clamp(11px,1.8vw,18px);opacity:.9}
.fp-noel .fp-title b{color:#d9b44a}
.fp-line{width:100%;height:70px;margin:12px 0}
.fp-play{background:#f4e9d8;color:#0d0d12;border:0;padding:8px 18px;font:inherit;cursor:pointer;border-radius:6px}
.fp-play:disabled{opacity:.5;cursor:default}
.fp-exp{position:absolute;right:3%;top:4%;z-index:3;background:#000c;color:#f4e9d8;border:2px solid #f4e9d8;border-radius:6px;padding:2px 8px;font:inherit;font-size:clamp(11px,1.6vw,16px);cursor:pointer}
.fp-root:fullscreen,.fp-theatre{background:#000;display:flex;align-items:center;justify-content:center;padding:0!important;border-radius:0!important}
.fp-theatre{position:fixed;inset:0;z-index:9999}
.fp-root:fullscreen .fp,.fp-theatre .fp{max-width:min(100vw,calc(100vh * 16 / 9 - 6vh))}
`;
  const STOP = { stop: true };

  function mount(root, chapters, opts = {}) {
    if (!styled) { const s = document.createElement("style"); s.textContent = CSS; document.head.appendChild(s); styled = true; }
    const allK = chapters.flatMap((c) => c.story.kareler), offs = [];
    let o = 0;
    chapters.forEach((c) => { offs.push(o); o += c.story.kareler.length; });
    root.classList.add("fp-root");
    root.innerHTML = '<div class="fp' + (opts.theme === "noel" ? " fp-noel" : "") + '"><div class="fp-stage"><canvas class="fp-c" width="' + W + '" height="' + H + '"></canvas><canvas class="fp-snow" width="640" height="360"></canvas><div class="fp-title"><b></b><span></span></div><div class="fp-ay"></div><div class="fp-cap"></div><button class="fp-exp" title="Büyüt / küçült" aria-label="Büyüt">⛶</button></div><svg class="fp-line" viewBox="0 0 600 70" preserveAspectRatio="none"></svg><div><button class="fp-play">Oynat</button></div></div>';
    const q = (s) => root.querySelector(s);
    const cv = q(".fp-c"), cx = cv.getContext("2d"), snow = q(".fp-snow"), sx = snow.getContext("2d");
    const expBtn = q(".fp-exp"), ayEl = q(".fp-ay"), cap = q(".fp-cap"), line = q(".fp-line"), btn = q(".fp-play"), ttl = q(".fp-title");
    cx.imageSmoothingEnabled = false;
    let alive = true, running = false;

    const wait = (ms) => new Promise((r, j) => setTimeout(() => (alive ? r() : j(STOP)), ms));
    const NS = "http://www.w3.org/2000/svg";
    function curve(active) {
      const n = allK.length;
      line.textContent = "";
      const pts = allK.map((k, i) => [30 + i * (540 / Math.max(1, n - 1)), 65 - (k.puan - 1) * 6.4]);
      const pl = document.createElementNS(NS, "polyline");
      pl.setAttribute("fill", "none"); pl.setAttribute("stroke", "#f4e9d8"); pl.setAttribute("stroke-width", "2");
      pl.setAttribute("points", pts.map((p) => p.join(",")).join(" "));
      line.appendChild(pl);
      pts.forEach((p, i) => {
        const c = document.createElementNS(NS, "circle");
        c.setAttribute("cx", p[0]); c.setAttribute("cy", p[1]); c.setAttribute("r", i === active ? 7 : 4);
        c.setAttribute("fill", i === active ? "#ff8c69" : "#f4e9d8");
        line.appendChild(c);
        const t = document.createElementNS(NS, "text");
        t.setAttribute("x", p[0]); t.setAttribute("y", 68); t.setAttribute("font-size", n > 8 ? 7 : 9); t.setAttribute("fill", "#f4e9d8"); t.setAttribute("text-anchor", "middle");
        t.textContent = allK[i].ay;
        line.appendChild(t);
      });
    }
    const badge = (t) => { if (t) { ayEl.style.display = "block"; ayEl.textContent = t; } else ayEl.style.display = "none"; };
    const title = async (h, t, ms = 2800) => { ttl.firstChild.textContent = h; ttl.lastChild.textContent = t || ""; ttl.style.display = "flex"; await wait(ms); ttl.style.display = "none"; };
    const img = (src) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });

    function placeholder(ch, i) {
      const l = 20 + ch.story.kareler[i].puan * 5;
      cx.fillStyle = "hsl(" + (opts.theme === "noel" ? 215 : 28) + ",45%," + l + "%)"; cx.fillRect(0, 0, W, H);
      cx.fillStyle = "#0006"; cx.fillRect(0, 130, W, 50);
    }
    async function frame(ch, i) {
      const f = ch.manifest && ch.manifest.frames && ch.manifest.frames[i];
      if (!f) { placeholder(ch, i); return; }
      const im = await img(ch.base + f);
      if (im) cx.drawImage(im, 0, 0, W, H); else placeholder(ch, i);
    }
    function playClip(ch, c) {
      return new Promise((res) => {
        const v = document.createElement("video");
        v.muted = true; v.playsInline = true; v.src = ch.base + c.file;
        let raf;
        const draw = () => { cx.drawImage(v, 0, 0, W, H); raf = requestAnimationFrame(draw); };
        v.onplay = draw; v.onended = () => { cancelAnimationFrame(raf); res(); }; v.onerror = () => res();
        v.play().catch(() => res());
      });
    }
    async function fade(ch, i, ms = 900) {
      const f = ch.manifest && ch.manifest.frames && ch.manifest.frames[i];
      if (!f) { await wait(ms); return; }
      const im = await img(ch.base + f);
      if (!im) { await wait(ms); return; }
      const a = cx.getImageData(0, 0, W, H), t0 = performance.now();
      const tmp = document.createElement("canvas"); tmp.width = W; tmp.height = H;
      const tc = tmp.getContext("2d"); tc.imageSmoothingEnabled = false; tc.drawImage(im, 0, 0, W, H);
      await new Promise((r) => { const step = () => { const p = Math.min(1, (performance.now() - t0) / ms); cx.putImageData(a, 0, 0); cx.globalAlpha = p; cx.drawImage(tmp, 0, 0); cx.globalAlpha = 1; p < 1 ? requestAnimationFrame(step) : r(); }; step(); });
    }

    // kar (yalnızca noel teması)
    const flakes = Array.from({ length: opts.snow ? 70 : 0 }, () => ({ x: Math.random() * 640, y: Math.random() * 360, r: 1 + Math.random() * 2.5, v: 0.4 + Math.random() * 1.1 }));
    function snowLoop() {
      if (!alive) return;
      sx.clearRect(0, 0, 640, 360);
      sx.fillStyle = "#fff";
      for (const f of flakes) { f.y += f.v; f.x += Math.sin(f.y / 30) * 0.4; if (f.y > 360) { f.y = -4; f.x = Math.random() * 640; } sx.globalAlpha = 0.85; sx.beginPath(); sx.arc(f.x, f.y, f.r, 0, 6.283); sx.fill(); }
      requestAnimationFrame(snowLoop);
    }
    if (flakes.length) snowLoop();

    async function runChapter(ci) {
      const ch = chapters[ci], K = ch.story.kareler, off = offs[ci], E = ch.story.ekler;
      if (chapters.length > 1) await title("BÖLÜM " + (ci + 1), ch.story.baslik);
      badge(); curve(off);
      cap.textContent = chapters.length > 1 ? ch.story.anlatici : ch.story.baslik + " — " + ch.story.anlatici;
      await frame(ch, 0); await wait(3500);
      badge(K[0].ay); cap.textContent = K[0].altyazi || ch.story.gorev || ""; await wait(2500);
      for (let i = 1; i < K.length; i++) {
        const c = ch.manifest && ch.manifest.clips && ch.manifest.clips.find((x) => x.to === i);
        badge(K[i].ay); cap.textContent = K[i].altyazi || ((i === 1 && ch.story.gorev ? ch.story.gorev + " — " : "") + K[i].ay); curve(off + i);
        if (c) await playClip(ch, c); else await fade(ch, i);
        await frame(ch, i); await wait(700);
        if (!alive) throw STOP;
      }
      badge(); cap.textContent = ch.story.kapanis || "";
      if (opts.credits !== false && E) {
        const say = (h, t) => { badge(h); cap.textContent = t; };
        await wait(3500);
        if (E.ilk_mesaj) { say("İlk mesaj", "“" + E.ilk_mesaj.metin + "”"); await wait(3500); }
        if (E.donemin_kelimesi) { say("Dönemin kelimesi", E.donemin_kelimesi.metin); await wait(3000); }
        if (E.plot_twist) { say("Plot twist", E.plot_twist); await wait(3500); }
        if (E.son_mesaj) { say("Son mesaj", "“" + E.son_mesaj.metin + "”"); await wait(3500); }
        if (E.post_credit) { badge(); cap.textContent = ""; cx.fillStyle = "#000"; cx.fillRect(0, 0, W, H); await wait(2500); say("Post-credit", "“" + E.post_credit.metin + "”"); await wait(3500); }
      } else await wait(2500);
    }

    async function run() {
      if (running) return;
      running = true; btn.disabled = true;
      try {
        if (opts.title) await title(opts.title.h, opts.title.t, 3200);
        for (let ci = 0; ci < chapters.length; ci++) await runChapter(ci);
        for (const [h, t] of opts.endCard || []) { badge(); cap.textContent = ""; await title(h, t, 3200); }
        badge(); cap.textContent = opts.endText || "";
      } catch (e) { if (e !== STOP) throw e; }
      running = false; btn.disabled = false; btn.textContent = "Tekrar oynat";
    }

    // büyüt: tam ekran; desteklenmiyorsa (iOS Safari) sayfa üstü sinema modu
    const exit = () => { if (document.fullscreenElement === root) document.exitFullscreen(); root.classList.remove("fp-theatre"); };
    const onKey = (e) => { if (e.key === "Escape") root.classList.remove("fp-theatre"); };
    document.addEventListener("keydown", onKey);
    expBtn.onclick = async () => {
      if (document.fullscreenElement === root || root.classList.contains("fp-theatre")) { exit(); return; }
      try { await root.requestFullscreen(); } catch (e) { root.classList.add("fp-theatre"); }
    };

    // afiş: ilk karenin ilk hali
    curve(0); cap.textContent = chapters[0].story.baslik; frame(chapters[0], 0);
    btn.onclick = run;
    return { destroy() { alive = false; document.removeEventListener("keydown", onKey); root.classList.remove("fp-theatre"); }, play: run };
  }
  g.FlowPlayer = { mount };
})(typeof window !== "undefined" ? window : globalThis);
