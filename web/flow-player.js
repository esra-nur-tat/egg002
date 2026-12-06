// Akış oynatıcısı (klasik script, bağımlılık yok): hem web uygulamasında hem de my-data/_flow/<dönem>/index.html
// içine gömülü tek dosya olarak kullanılır. Kareler 320x180'e indirilip büyütülür (piksel kilidi).
//   FlowPlayer.mount(kök, [{ story, manifest, base }], { theme: "noel", snow: true, title: {h, t}, endCard: [[h, t], …], credits: true })
//   story: { baslik, anlatici, kapanis, gorev, kareler: [{ay, puan, altyazi}], ekler?: kapanis_ekleri }
//   manifest: { frames: [dosya], clips: [{to, file}] } — boşsa düz renk kareler (fal.ai'siz önizleme)
//   manifest.music: müzik dosyası (muzik.mp3/wav); opts.muted: sessiz başla; opts.export:false → 9:16 dışa aktarma düğmesi yok
// Metinler yalnızca textContent ile yazılır. Dış istek yapmaz: yalnızca verilen base altındaki dosyalar.
(function (g) {
  const W = 320, H = 180;
  let styled = false;
  const CSS = `
.fp{width:100%;max-width:min(1100px,max(480px,calc((100vh - 460px) * 16 / 9)));margin:0 auto;color:#f4e9d8;font-family:"Space Mono",monospace;display:flex;flex-direction:column;align-items:center}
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
.fp-play:disabled,.fp-rec:disabled{opacity:.5;cursor:default}
.fp-ctl{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.fp-rec,.fp-share{background:#2a2540;color:#f4e9d8;border:2px solid #f4e9d8;padding:6px 14px;font:inherit;cursor:pointer;border-radius:6px}
.fp-note{min-height:18px;margin-top:8px;font-size:13px;opacity:.85;text-align:center}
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
    root.innerHTML = '<div class="fp' + (opts.theme === "noel" ? " fp-noel" : "") + '"><div class="fp-stage"><canvas class="fp-c" width="' + W + '" height="' + H + '"></canvas><canvas class="fp-snow" width="640" height="360"></canvas><div class="fp-title"><b></b><span></span></div><div class="fp-ay"></div><div class="fp-cap"></div><button class="fp-exp" title="Büyüt / küçült" aria-label="Büyüt">⛶</button></div><svg class="fp-line" viewBox="0 0 600 70" preserveAspectRatio="none"></svg><div class="fp-ctl"><button class="fp-play">Oynat</button>' + (opts.export === false ? "" : '<button class="fp-rec" title="Instagram Reels / Story için dikey (9:16) video kaydet">⬇ 9:16 video</button><button class="fp-share" style="display:none">Paylaş</button>') + '</div><div class="fp-note"></div></div>';
    const q = (s) => root.querySelector(s);
    const cv = q(".fp-c"), cx = cv.getContext("2d"), snow = q(".fp-snow"), sx = snow.getContext("2d");
    const recBtn = q(".fp-rec"), shareBtn = q(".fp-share"), noteEl = q(".fp-note"), expBtn = q(".fp-exp"), ayEl = q(".fp-ay"), cap = q(".fp-cap"), line = q(".fp-line"), btn = q(".fp-play"), ttl = q(".fp-title");
    cx.imageSmoothingEnabled = false;
    let alive = true, running = false, curIdx = 0, music = null, exp = null;

    const wait = (ms) => new Promise((r, j) => setTimeout(() => (alive ? r() : j(STOP)), ms));
    const NS = "http://www.w3.org/2000/svg";
    function curve(active) {
      curIdx = active;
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

    // müzik: bölümün müziği bölüm boyunca çalar, sonda kısılır; dışa aktarmada hoparlöre değil kayda gider
    function startMusic(ci) {
      const m = chapters[ci].manifest && chapters[ci].manifest.music;
      if (!m || (!exp && opts.muted)) return;
      const a = new Audio(chapters[ci].base + m);
      a.volume = 0.6;
      if (exp) exp.ac.createMediaElementSource(a).connect(exp.dest);
      a.play().catch(() => {});
      music = a;
    }
    function stopMusic(now) {
      const a = music; music = null;
      if (!a) return;
      if (now) { a.pause(); return; }
      let v = a.volume;
      const t = setInterval(() => { v -= 0.1; if (v <= 0) { clearInterval(t); a.pause(); } else a.volume = v; }, 120);
    }

    async function runChapter(ci) {
      const ch = chapters[ci], K = ch.story.kareler, off = offs[ci], E = ch.story.ekler;
      startMusic(ci);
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
      stopMusic(false);
    }

    async function run() {
      if (running) return;
      running = true; btn.disabled = true;
      try {
        if (opts.title) await title(opts.title.h, opts.title.t, 3200);
        for (let ci = 0; ci < chapters.length; ci++) await runChapter(ci);
        for (const [h, t] of opts.endCard || []) { badge(); cap.textContent = ""; await title(h, t, 3200); }
        badge(); cap.textContent = opts.endText || "";
      } catch (e) { stopMusic(true); if (e !== STOP) throw e; }
      running = false; btn.disabled = false; btn.textContent = "Tekrar oynat";
    }

    // ---- dikey (9:16) dışa aktarma: 1080x1920 tuval + MediaRecorder (mp4 varsa mp4, yoksa webm) ----
    const ex = document.createElement("canvas"); ex.width = 1080; ex.height = 1920;
    const ec = ex.getContext("2d"); ec.imageSmoothingEnabled = false;
    const wrap = (t, maxW, font) => {
      ec.font = font; const lines = []; let cur = "";
      for (const w of String(t).split(/\s+/)) { const tr = cur ? cur + " " + w : w; if (ec.measureText(tr).width > maxW && cur) { lines.push(cur); cur = w; } else cur = tr; }
      if (cur) lines.push(cur);
      return lines.slice(0, 5);
    };
    function compose() {
      const noel = opts.theme === "noel";
      const gr = ec.createLinearGradient(0, 0, 0, 1920);
      gr.addColorStop(0, noel ? "#2a0a14" : "#1a1428"); gr.addColorStop(1, "#08080f");
      ec.fillStyle = gr; ec.fillRect(0, 0, 1080, 1920);
      const FY = 470, FH = 608;
      ec.textAlign = "center"; ec.textBaseline = "middle";
      ec.fillStyle = noel ? "#d9b44a" : "#f4e9d8"; ec.font = "bold 54px 'Space Mono',monospace";
      ec.fillText(opts.title ? opts.title.h : "MY ERAS", 540, 150);
      ec.fillStyle = "#f4e9d8"; ec.font = "34px 'Space Mono',monospace";
      ec.fillText((chapters[0].story.baslik || "").toUpperCase().slice(0, 34), 540, 225);
      ec.drawImage(cv, 0, FY, 1080, FH);
      ec.strokeStyle = noel ? "#d9b44a" : "#f4e9d8"; ec.lineWidth = 6; ec.strokeRect(3, FY - 3, 1074, FH + 6);
      if (ttl.style.display === "flex") {
        ec.fillStyle = "#000d"; ec.fillRect(0, FY, 1080, FH);
        ec.fillStyle = noel ? "#d9b44a" : "#f4e9d8"; ec.font = "bold 64px 'Space Mono',monospace"; ec.fillText(ttl.firstChild.textContent, 540, FY + FH / 2 - 30);
        ec.fillStyle = "#f4e9d8"; ec.font = "34px 'Space Mono',monospace"; ec.fillText(ttl.lastChild.textContent, 540, FY + FH / 2 + 50);
      }
      const ay = ayEl.style.display !== "none" ? ayEl.textContent : "";
      if (ay) { ec.font = "bold 40px 'Space Mono',monospace"; const w = ec.measureText(ay).width + 50; ec.fillStyle = "#000c"; ec.fillRect(540 - w / 2, 345, w, 70); ec.strokeStyle = "#ff8c69"; ec.lineWidth = 4; ec.strokeRect(540 - w / 2, 345, w, 70); ec.fillStyle = "#ff8c69"; ec.fillText(ay, 540, 381); }
      const lines = wrap(cap.textContent, 900, "40px 'Space Mono',monospace");
      if (lines.length) {
        const bh = lines.length * 56 + 50, by = FY + FH + 70;
        ec.fillStyle = "#000c"; ec.fillRect(60, by, 960, bh); ec.strokeStyle = "#f4e9d8"; ec.lineWidth = 4; ec.strokeRect(60, by, 960, bh);
        ec.fillStyle = "#f4e9d8"; ec.font = "40px 'Space Mono',monospace";
        lines.forEach((l, i) => ec.fillText(l, 540, by + 45 + i * 56));
      }
      // ruh hali çizgisi
      const n = allK.length, x0 = 110, x1 = 970, y0 = 1700, y1 = 1500;
      const pts = allK.map((k, i) => [x0 + i * ((x1 - x0) / Math.max(1, n - 1)), y0 - ((k.puan - 1) / 9) * (y0 - y1)]);
      ec.strokeStyle = "#f4e9d8"; ec.lineWidth = 5; ec.beginPath(); pts.forEach((p, i) => (i ? ec.lineTo(p[0], p[1]) : ec.moveTo(p[0], p[1]))); ec.stroke();
      pts.forEach((p, i) => { ec.fillStyle = i === curIdx ? "#ff8c69" : "#f4e9d8"; ec.beginPath(); ec.arc(p[0], p[1], i === curIdx ? 16 : 9, 0, 6.283); ec.fill(); });
      ec.fillStyle = "#f4e9d8"; ec.font = (n > 8 ? "20px" : "26px") + " 'Space Mono',monospace";
      pts.forEach((p, i) => ec.fillText(allK[i].ay.slice(0, 3), p[0], 1745));
      ec.globalAlpha = 0.6; ec.font = "28px 'Space Mono',monospace"; ec.fillText("My Eras", 540, 1850); ec.globalAlpha = 1;
      if (flakes.length) ec.drawImage(snow, 0, 0, 640, 360, 0, FY, 1080, FH);
    }
    let lastFile = null;
    async function exportVertical() {
      if (running) throw new Error("Film oynuyor; bitince tekrar dene");
      if (typeof MediaRecorder === "undefined") throw new Error("Bu tarayıcı video kaydını desteklemiyor");
      // Instagram H.264/AAC mp4 ister; "video/mp4" tek başına VP9 verebildiği için yalnızca avc1 mp4 kabul edilir, yoksa webm
      const types = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1", "video/webm;codecs=vp9,opus", "video/webm"];
      const type = types.find((t) => MediaRecorder.isTypeSupported(t));
      if (!type) throw new Error("Bu tarayıcı video kaydını desteklemiyor");
      const stream = ex.captureStream(30);
      const ac = new (window.AudioContext || window.webkitAudioContext)(), dest = ac.createMediaStreamDestination();
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      exp = { ac, dest };
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 }), chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const stopped = new Promise((r) => (rec.onstop = r));
      let raf; const loop = () => { compose(); raf = requestAnimationFrame(loop); }; loop();
      rec.start(500);
      try { await run(); } finally { rec.stop(); await stopped; cancelAnimationFrame(raf); exp = null; ac.close(); }
      const ext = type.startsWith("video/mp4") ? "mp4" : "webm";
      const blob = new Blob(chunks, { type: type.split(";")[0] });
      lastFile = new File([blob], "my-eras." + ext, { type: blob.type });
      return { blob, ext, file: lastFile };
    }
    if (recBtn) {
      recBtn.onclick = async () => {
        recBtn.disabled = true; btn.disabled = true;
        noteEl.textContent = "Kaydediliyor… film bitene kadar bu sekmeyi açık ve ön planda tut.";
        try {
          const { blob, ext, file } = await exportVertical();
          const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "my-eras." + ext; a.click();
          noteEl.textContent = ext === "mp4" ? "Hazır: my-eras.mp4 indirildi (9:16, Instagram'a uygun)." : "Hazır: my-eras.webm indirildi. Instagram H.264 mp4 ister; bu tarayıcı mp4 kaydedemedi. Chrome 126+/Safari dene ya da: ffmpeg -i my-eras.webm -c:v libx264 -c:a aac my-eras.mp4";
          if (navigator.canShare && navigator.canShare({ files: [file] })) { shareBtn.style.display = ""; }
        } catch (e) { noteEl.textContent = "Kayıt başarısız: " + e.message; }
        recBtn.disabled = false; btn.disabled = false;
      };
      shareBtn.onclick = () => { if (lastFile) navigator.share({ files: [lastFile], title: "My Eras" }).catch(() => {}); };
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
    return { exportVertical, destroy() { alive = false; stopMusic(true); document.removeEventListener("keydown", onKey); root.classList.remove("fp-theatre"); }, play: run };
  }
  g.FlowPlayer = { mount };
})(typeof window !== "undefined" ? window : globalThis);
