// "Dönemini oyna": hikâye karelerinden yan kaydırmalı mini oyun (klasik script, bağımlılık yok).
// Motor myera_game/oyun.html (arkadaşın demosu) temel alınarak veriyle yönetilir hale getirildi:
//   MyEraGame.mount(kök, cfg)        cfg = MyEraGame.configFor(dönem, flow)  → { destroy() }
//   cfg: { title, sub, year, hero: url, scenes: [{bg, ay, puan, ground, scale, text, enemy?, final?}], clips: [url|null ×5], endLines: [..] }
//   enemy: { img: url|null (null → yerleşik "glitch" düşman), name, x, bottom, hp, float, s }
// Dış istek yok: yalnızca cfg içindeki yerel adresler. Metinler yalnızca canvas'a çizilir.
(function (g) {
  const W = 1376, H = 768;
  const BASE = "/myera_game/assets/";

  // 2026H1: elle ayarlanmış sahneler (arka plan/düşman görselleri myera_game/assets içinde)
  const PRESET_2026H1 = {
    title: "Kodlu Kış Yolculuğu",
    hero: BASE + "hero.png",
    clips: ["gecis-1-2", "gecis-2-3", "gecis-3-4", "gecis-4-5", "gecis-5-6"].map((n) => BASE + n + ".mp4"),
    scenes: [
      { bg: BASE + "bg-1.jpg", ground: 662, scale: 1, text: "Anahtarı kuzeye götür. → yürü, ↑ zıpla, Space kılıç. Düşman ateşinden zıplayarak kaç!" },
      { bg: BASE + "bg-2.jpg", ground: 662, scale: 1, text: "Loş sunucu salonu. Donmuş sunucu yolu kesiyor!", enemy: { img: BASE + "enemy-server.png", name: "Donmuş Sunucu", x: 886, bottom: 596, hp: 2 } },
      { bg: BASE + "bg-3.jpg", ground: 662, scale: 1, text: "Sisli orman. Anahtarın hayaleti sisin içinden çıktı.", enemy: { img: BASE + "enemy-ghostkey.png", name: "Sisteki Anahtar", x: 920, bottom: 600, hp: 2, float: true } },
      { bg: BASE + "bg-4.jpg", ground: 470, scale: 0.8, text: "Çatlak buz köprü. Buzun içindeki anahtar uyanıyor.", enemy: { img: BASE + "enemy-icekey.png", name: "Buzdaki Anahtar", x: 910, bottom: 455, hp: 2, float: true, s: 1.6 } },
      { bg: BASE + "bg-5.jpg", ground: 690, scale: 1, text: "Karanlık çalışma odası. Ekran durmadan kod akıtıyor.", enemy: { img: BASE + "enemy-screen.png", name: "Kod Ekranı", x: 550, bottom: 374, hp: 2 } },
      { bg: BASE + "bg-6.jpg", ground: 662, scale: 1, final: true, text: "Kuzey arşivi gün ışığında. Kapıya yürü." },
    ],
  };

  // Genel yapılandırma: kareler (kare-N.png) arka plan, klipler (klip-A-B.mp4) geçiş, düşmanlar yerleşik.
  // 2026H1'de elle ayarlı sahne düzeni kullanılır; ay/ruh hali her zaman hikâyeden gelir.
  function configFor(period, flow) {
    const st = flow.story, K = st.kareler, man = flow.manifest || {}, base = `/flow/${period}/`;
    const year = period.slice(0, 4);
    const preset = period === "2026H1" ? PRESET_2026H1 : null;
    const scenes = K.map((k, i) => {
      const p = preset ? preset.scenes[i] : null;
      const frame = man.frames && man.frames[i] ? base + man.frames[i] : null;
      const sc = { bg: (p && p.bg) || frame, ay: k.ay, puan: k.puan, ground: p ? p.ground : 662, scale: p ? p.scale : 1, final: i === K.length - 1, text: k.altyazi || (p && p.text) || k.ay };
      if (p && p.enemy) sc.enemy = p.enemy;
      else if (!p && i > 0 && i < K.length - 1) sc.enemy = { img: null, name: k.ay + " Engeli", x: 900, bottom: 652, hp: 2 };
      return sc;
    });
    const clips = K.slice(1).map((_, i) => (preset ? preset.clips[i] : ((man.clips || []).find((c) => c.to === i + 1) ? base + (man.clips || []).find((c) => c.to === i + 1).file : null)));
    return { title: (preset && preset.title) || st.baslik, sub: `${year} · dönemini oyna`, year, hero: BASE + "hero.png", scenes, clips, endLines: [st.kapanis || "Dönem tamamlandı."] };
  }

  // yerleşik "glitch" düşman (kendi görseli olmayan sahneler için)
  function glitchEnemy() {
    const c = document.createElement("canvas"); c.width = 150; c.height = 180;
    const x = c.getContext("2d");
    x.fillStyle = "#2b1a4a"; x.fillRect(20, 40, 110, 130); x.fillRect(35, 20, 80, 30);
    x.fillStyle = "#4b2f86"; for (let i = 0; i < 6; i++) x.fillRect(20, 50 + i * 20, 110, 6);
    x.fillStyle = "#9ff3ff"; x.fillRect(45, 60, 20, 20); x.fillRect(85, 60, 20, 20);
    x.fillStyle = "#ff6b6b"; x.fillRect(55, 110, 40, 8);
    x.fillStyle = "#000"; x.fillRect(52, 66, 8, 8); x.fillRect(92, 66, 8, 8);
    return c;
  }
  function placeholder(w, h, col) { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = col; x.fillRect(0, 0, w, h); return c; }

  function mount(root, cfg) {
    const SCENES = cfg.scenes, GRAV = 2600, JUMP = 1000, MAXHP = 3;
    root.classList.add("mg-root");
    root.innerHTML = '<div class="mg" style="width:100%;max-width:1200px;margin:0 auto;display:flex;flex-direction:column;align-items:center;color:#f4e9d8;font-family:\'Space Mono\',monospace">' +
      '<div class="mg-stage" style="width:100%;aspect-ratio:1376/768;position:relative;background:#000"><canvas width="1376" height="768" style="width:100%;height:100%;display:block;image-rendering:pixelated"></canvas>' +
      '<button class="mg-exp" title="Büyüt / küçült" style="position:absolute;right:2%;top:2%;background:#000c;color:#f4e9d8;border:2px solid #f4e9d8;border-radius:6px;padding:2px 8px;cursor:pointer;font:inherit">⛶</button></div>' +
      '<div class="mg-pad" style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap;justify-content:center">' +
      ["◀:arrowleft", "▶:arrowright", "⤒ zıpla:arrowup", "⚔ kılıç: "].map((b) => { const [l, k] = b.split(":"); return `<button data-k="${k.trim() || " "}" style="background:#2a2540;color:#f4e9d8;border:2px solid #f4e9d8;border-radius:8px;padding:10px 18px;font:inherit;font-size:18px;touch-action:none">${l}</button>`; }).join("") +
      '</div><small style="opacity:.65;margin:8px;text-align:center">← → yürü · ↑ / W zıpla · Space / J kılıç · Enter başlat</small></div>';
    const cv = root.querySelector("canvas"), cx = cv.getContext("2d");
    cx.imageSmoothingEnabled = false;
    const IMG = {};
    const load = (n, url, fb) => new Promise((r) => {
      if (!url) { IMG[n] = fb(); r(); return; }
      const i = new Image(); i.onload = () => { IMG[n] = i; r(); }; i.onerror = () => { IMG[n] = fb(); r(); }; i.src = url;
    });
    const ready = Promise.all([
      load("hero", cfg.hero, () => placeholder(90, 160, "#9ff3ff")),
      ...SCENES.map((s, i) => load("bg-" + i, s.bg, () => placeholder(W, H, "hsl(220,35%," + (15 + s.puan * 4) + "%)"))),
      ...SCENES.map((s, i) => (s.enemy ? load("enemy-" + i, s.enemy.img, glitchEnemy) : null)),
    ]);

    const keys = {};
    let state = "title", si = 0, hero, enemy, parts = [], shots = [], shake = 0, clip = null, msgT = 0, msg = "", alive = true;

    function enter(i) {
      si = i; const s = SCENES[i];
      hero = { x: 140, y: 0, vy: 0, face: 1, atk: 0, hitDone: false, walk: 0, hp: MAXHP, inv: 0 };
      enemy = s.enemy ? { ...s.enemy, img: "enemy-" + i, s: s.enemy.s ?? 1, hp: s.enemy.hp, max: s.enemy.hp, flash: 0, die: 0, kx: 0, cd: 1.6, warn: 0 } : null;
      parts = []; shots = []; msg = s.text; msgT = 0; state = "play";
    }
    function attack() {
      if (state === "title" || state === "end") { enter(0); return; }
      if (state === "dead") { enter(si); return; }
      if (state !== "play" || hero.atk > 0) return;
      hero.atk = 0.28; hero.hitDone = false;
    }
    function press(k) {
      keys[k] = true;
      if ([" ", "j", "enter"].includes(k)) attack();
      if (["arrowup", "w", "k"].includes(k) && state === "play" && hero.y <= 0) hero.vy = JUMP;
    }
    const onDown = (e) => {
      if (!alive) return;
      const k = e.key.toLowerCase();
      if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) e.preventDefault();
      press(k);
    };
    const onUp = (e) => { keys[e.key.toLowerCase()] = false; };
    addEventListener("keydown", onDown); addEventListener("keyup", onUp);
    cv.addEventListener("pointerdown", attack);
    root.querySelectorAll(".mg-pad button").forEach((b) => {
      const k = b.dataset.k;
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); press(k); });
      b.addEventListener("pointerup", () => { keys[k] = false; });
      b.addEventListener("pointerleave", () => { keys[k] = false; });
    });
    const expBtn = root.querySelector(".mg-exp");
    expBtn.onclick = async () => {
      if (document.fullscreenElement === root) { document.exitFullscreen(); return; }
      try { await root.requestFullscreen(); } catch (e) { root.classList.toggle("mg-theatre"); root.style.cssText = root.classList.contains("mg-theatre") ? "position:fixed;inset:0;z-index:9999;background:#000;display:flex;align-items:center;justify-content:center" : ""; }
    };

    function playClip(i) {
      const url = cfg.clips[i];
      if (!url) { enter(i + 1); return; }
      state = "clip";
      const v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.src = url;
      const done = () => { clip = null; if (alive) enter(i + 1); };
      v.onended = done; v.onerror = done;
      v.play().then(() => (clip = v)).catch(done);
    }
    function burst(x, y, n, col) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 6;
        parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2, life: 1, col, sz: 4 + Math.random() * 6 });
      }
    }
    function enemyBox() {
      const im = IMG[enemy.img], w = im.width * enemy.s, h = im.height * enemy.s;
      return { w, h, x: enemy.x - w / 2 + enemy.kx, y: enemy.bottom - h + (enemy.float ? Math.sin(performance.now() / 400) * 10 : 0) };
    }

    function update(dt) {
      shake = Math.max(0, shake - dt * 30);
      if (state === "dead" && hero) hero.inv = 0;
      for (const p of parts) { p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.life -= dt * 1.4; }
      parts = parts.filter((p) => p.life > 0);
      if (state !== "play") return;
      msgT += dt;
      const s = SCENES[si], sp = 300 * dt;
      let mv = 0;
      if (keys["arrowright"] || keys["d"]) mv = 1;
      if (keys["arrowleft"] || keys["a"]) mv = -1;
      if (mv) { hero.face = mv; hero.walk += dt * 10; } else hero.walk = 0;
      hero.x += mv * sp;
      hero.x = Math.max(60, hero.x);
      hero.vy -= GRAV * dt; hero.y = Math.max(0, hero.y + hero.vy * dt); if (hero.y === 0) hero.vy = Math.max(0, hero.vy);
      hero.inv = Math.max(0, hero.inv - dt);
      const sc = s.scale;

      if (enemy && enemy.hp > 0 && enemy.x - hero.x < 900) {
        enemy.cd -= dt;
        if (enemy.cd < 0.45) enemy.warn = 1;
        if (enemy.cd <= 0) {
          const b = enemyBox();
          shots.push({ x: b.x + 10, y: s.ground - 48 * sc, vx: -(430 + Math.random() * 120), r: 15 * sc });
          enemy.cd = 1.3 + Math.random() * 0.9; enemy.warn = 0;
        }
      }
      for (const o of shots) o.x += o.vx * dt;
      for (const o of shots) {
        if (!o.dead && hero.inv <= 0 && Math.abs(o.x - hero.x) < 42 * sc && hero.y < 62 * sc) {
          o.dead = true; hero.hp--; hero.inv = 1.1; hero.x -= 110; hero.vy = 450; shake = 14;
          burst(hero.x, s.ground - 80 * sc, 22, "#ff6b6b");
          if (hero.hp <= 0) { state = "dead"; return; }
          msg = `Vuruldun! Can: ${hero.hp}/${MAXHP} — ↑ ile zıpla ya da kılıçla kes.`;
        }
      }
      shots = shots.filter((o) => !o.dead && o.x > -40);

      if (enemy) {
        enemy.flash = Math.max(0, enemy.flash - dt * 4);
        enemy.kx *= 0.85;
        if (enemy.hp > 0) {
          const wall = enemy.x - enemyBox().w / 2 - 40;
          if (hero.x > wall) { hero.x = wall; if (mv > 0) msg = `Önce ${enemy.name} ile savaş! (Space)`; }
        } else enemy.die += dt;
      }

      if (hero.atk > 0) {
        hero.atk -= dt;
        if (!hero.hitDone && hero.atk < 0.18) {
          for (const o of shots) if (Math.abs(o.x - (hero.x + hero.face * 110 * sc)) < 100 * sc && Math.abs(o.y - (s.ground - hero.y - 70 * sc)) < 110 * sc) { o.dead = true; burst(o.x, o.y, 10, "#9ff3ff"); }
        }
        if (!hero.hitDone && hero.atk < 0.18 && enemy && enemy.hp > 0) {
          hero.hitDone = true;
          const reach = hero.x + hero.face * 150;
          if (Math.abs(reach - enemy.x) < enemyBox().w / 2 + 110) {
            enemy.hp--; enemy.flash = 1; enemy.kx = hero.face * 26; shake = 10;
            const b = enemyBox(); burst(b.x + b.w / 2, b.y + b.h / 2, 14, "#9ff3ff");
            if (enemy.hp <= 0) { burst(b.x + b.w / 2, b.y + b.h / 2, 50, "#ffffff"); shake = 18; msg = `${enemy.name} yenildi! → sağa ilerle.`; }
          }
        }
      }
      if (hero.x > W - 60) {
        if (s.final) { state = "end"; return; }
        playClip(si);
      }
    }

    function drawHero() {
      const s = SCENES[si], im = IMG.hero, sc = s.scale;
      const w = im.width * sc, h = im.height * sc;
      const bob = hero.walk ? Math.abs(Math.sin(hero.walk)) * 6 : 0;
      const shrink = 1 / (1 + hero.y / 150);
      cx.fillStyle = "#0005"; cx.beginPath(); cx.ellipse(hero.x, s.ground, w * 0.3 * shrink, 10 * sc * shrink, 0, 0, 7); cx.fill();
      if (hero.inv > 0 && Math.floor(hero.inv * 12) % 2) return;
      cx.save();
      cx.translate(hero.x, s.ground - bob - hero.y);
      cx.scale(hero.face, 1);
      if (hero.atk > 0) {
        const t = 1 - hero.atk / 0.28;
        cx.translate(18 * Math.sin(t * Math.PI) * sc, 0);
        cx.rotate(0.12 * Math.sin(t * Math.PI));
        cx.strokeStyle = `rgba(170,245,255,${1 - t})`; cx.lineWidth = 14 * sc; cx.lineCap = "round";
        cx.beginPath(); cx.arc(40 * sc, -h * 0.45, 120 * sc, -1.3 + t * 0.6, 0.9 + t * 0.6); cx.stroke();
        cx.strokeStyle = `rgba(255,255,255,${1 - t})`; cx.lineWidth = 4 * sc;
        cx.beginPath(); cx.arc(40 * sc, -h * 0.45, 120 * sc, -1.3 + t * 0.6, 0.9 + t * 0.6); cx.stroke();
      }
      cx.drawImage(im, -w / 2, -h, w, h);
      cx.restore();
    }
    function drawEnemy() {
      if (!enemy) return;
      const b = enemyBox(), im = IMG[enemy.img];
      const a = enemy.hp > 0 ? 1 : Math.max(0, 1 - enemy.die * 1.8);
      if (a <= 0) return;
      cx.save(); cx.globalAlpha = a;
      if (enemy.hp <= 0) { const k = 1 + enemy.die; cx.translate(b.x + b.w / 2, b.y + b.h); cx.scale(k, 1 / k); cx.translate(-(b.x + b.w / 2), -(b.y + b.h)); }
      cx.drawImage(im, b.x, b.y, b.w, b.h);
      if (enemy.hp > 0 && enemy.warn) { cx.globalCompositeOperation = "lighter"; cx.globalAlpha = 0.35 + 0.35 * Math.sin(performance.now() / 40); cx.drawImage(im, b.x, b.y, b.w, b.h); cx.globalCompositeOperation = "source-over"; cx.globalAlpha = a; }
      if (enemy.flash > 0) { cx.globalCompositeOperation = "lighter"; cx.globalAlpha = enemy.flash * a; cx.drawImage(im, b.x, b.y, b.w, b.h); }
      cx.restore();
      if (enemy.hp > 0) {
        cx.font = "bold 20px monospace"; cx.textAlign = "center"; cx.fillStyle = "#f4e9d8";
        cx.fillText(enemy.name, b.x + b.w / 2, b.y - 34);
        for (let i = 0; i < enemy.max; i++) {
          cx.fillStyle = i < enemy.hp ? "#ff8c69" : "#333";
          cx.fillRect(b.x + b.w / 2 - enemy.max * 18 + i * 36 + 4, b.y - 24, 28, 12);
        }
      }
    }
    function box(text, y = H - 90) {
      cx.font = "22px monospace"; cx.textAlign = "left";
      const pad = 18, w = W - 80;
      cx.fillStyle = "#000c"; cx.fillRect(40, y, w, 60);
      cx.strokeStyle = "#f4e9d8"; cx.lineWidth = 3; cx.strokeRect(40, y, w, 60);
      cx.fillStyle = "#f4e9d8"; cx.fillText(String(text).slice(0, 110), 40 + pad, y + 38);
    }
    function hud() {
      const s = SCENES[si];
      cx.fillStyle = "#000b"; cx.fillRect(20, 20, 330, 108);
      cx.font = "18px monospace"; cx.textAlign = "left"; cx.fillStyle = "#f4e9d8"; cx.fillText("can", 36, 114);
      for (let i = 0; i < MAXHP; i++) { cx.fillStyle = i < hero.hp ? "#ff6b6b" : "#444"; cx.font = "26px monospace"; cx.fillText("♥", 140 + i * 30, 117); }
      cx.font = "bold 26px monospace"; cx.fillStyle = "#f4e9d8";
      cx.fillText(`${s.ay} · ${cfg.year}`, 36, 52);
      cx.font = "18px monospace"; cx.fillText("ruh hâli", 36, 80);
      for (let i = 0; i < 10; i++) { cx.fillStyle = i < s.puan ? "#ff8c69" : "#444"; cx.fillRect(140 + i * 20, 68, 14, 14); }
      for (let i = 0; i < SCENES.length; i++) { cx.fillStyle = i <= si ? "#9ff3ff" : "#444"; cx.fillRect(W - 40 - (SCENES.length - i) * 30, 34, 22, 22); }
    }
    function draw() {
      cx.save();
      if (shake) cx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
      if (state === "clip" && clip) { cx.drawImage(clip, 0, 0, W, H); cx.restore(); return; }
      if (state === "title" || !hero) {
        cx.drawImage(IMG["bg-0"], 0, 0, W, H);
        cx.fillStyle = "#000a"; cx.fillRect(0, 0, W, H);
        cx.drawImage(IMG.hero, W / 2 - IMG.hero.width, 250, IMG.hero.width * 2, IMG.hero.height * 2);
        cx.textAlign = "center"; cx.fillStyle = "#f4e9d8";
        cx.font = "bold 56px monospace"; cx.fillText(String(cfg.title).slice(0, 34), W / 2, 160);
        cx.font = "24px monospace"; cx.fillText(cfg.sub, W / 2, 205);
        cx.font = "bold 26px monospace"; cx.fillText("Enter / Space ile başla", W / 2, 690);
        cx.restore(); return;
      }
      const s = SCENES[si];
      cx.drawImage(IMG["bg-" + si], 0, 0, W, H);
      drawEnemy(); drawHero();
      for (const o of shots) {
        cx.fillStyle = "#ff8c6955"; cx.fillRect(o.x - o.r * 1.6, o.y - o.r * 1.6, o.r * 3.2, o.r * 3.2);
        cx.fillStyle = "#ff8c69"; cx.fillRect(o.x - o.r, o.y - o.r, o.r * 2, o.r * 2);
      }
      for (const p of parts) { cx.globalAlpha = Math.max(0, p.life); cx.fillStyle = p.col; cx.fillRect(p.x, p.y, p.sz, p.sz); }
      cx.globalAlpha = 1;
      hud();
      if (state === "dead") {
        cx.fillStyle = "#300a0acc"; cx.fillRect(0, 0, W, H);
        cx.textAlign = "center"; cx.fillStyle = "#f4e9d8";
        cx.font = "bold 52px monospace"; cx.fillText(`${s.ay} seni yendi.`, W / 2, 350);
        cx.font = "24px monospace"; cx.fillText("Enter ile bu sahneyi yeniden dene", W / 2, 420);
      } else if (state === "end") {
        cx.fillStyle = "#000a"; cx.fillRect(0, 0, W, H);
        cx.textAlign = "center"; cx.fillStyle = "#f4e9d8";
        cx.font = "bold 36px monospace";
        (cfg.endLines || []).forEach((l, i) => cx.fillText(String(l).slice(0, 70), W / 2, 330 + i * 56));
        cx.font = "24px monospace"; cx.fillText("Dönem tamamlandı · tekrar oynamak için Enter", W / 2, 470);
      } else box(msg);
      cx.restore();
    }

    let last = performance.now();
    function loop(t) { if (!alive) return; const dt = Math.min(0.05, (t - last) / 1000); last = t; update(dt); draw(); requestAnimationFrame(loop); }
    ready.then(() => requestAnimationFrame(loop));
    return {
      destroy() {
        alive = false; removeEventListener("keydown", onDown); removeEventListener("keyup", onUp);
        if (clip) { clip.pause(); clip = null; }
      },
    };
  }

  g.MyEraGame = { mount, configFor };
})(typeof window !== "undefined" ? window : globalThis);
