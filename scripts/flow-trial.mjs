#!/usr/bin/env node
// Akış denemesi: bir dönemi hayali bir hikâye bölümüne çevirir (Orta gerçeklik seviyesi).
//   node scripts/flow-trial.mjs 2026H1                    # 1) hikâye + fal.ai istemlerini yaz, onizle (fal.ai'ye hiçbir şey gitmez)
//   node scripts/flow-trial.mjs 2026H1 --go               # 2) onayladiysan: kareleri ve klipleri uret
//   node scripts/flow-trial.mjs 2026H1 --go --skip-clips  #    yalnızca kareler (~$0,24)
//   node scripts/flow-trial.mjs 2026H1 --go --photo ~/foto.jpg   # ilk kare icin referans foto (acik onayinla, yalnizca bu kare)
//   --anchor 2026H1 : kahraman, yoldas ve dunya kurali bu bolumden alinir; ilk kare onun karesini referans alir (donemler arasi tutarlilik)
//   --detay orta|gercek : kisisellik duzeyi (varsayilan orta; gercek = somut hayat detaylari, yer adlari; kisi adi ve alinti yine yok)
//   --no-muzik : muzik uretme (varsayilan: hikayedeki muzik.istem ile ~50 sn enstrumantal parca, ~$0,01)
//   --go --sadece-muzik : kare/klip zaten varsa yalnizca muzigi uret ve izleyiciye ekle
//   --oyun : dönem oyunu için 4 düşman + 1 hedef nesnesi tasarla (Cohere, fal.ai yok); sprite istemlerini fal-istemleri-oyun.txt'ye yazar
//   --go --sadece-sprite : tasarlanan sprite'ları fal.ai ile üret (~$0,20; macenta zemin, tarayıcıda şeffaflaştırılır)
//   --kaynak ham : ozet (recap) yerine aylik HAM veriden yaz (Cohere'e ham mesajlar gider, kisi adlari K1,K2 etiketine cevrilir; fal.ai'ye yalnizca hikaye ciktisi gider). Varsayilan detay: gercek
//   --onizleme : fal.ai'ye hicbir sey gondermeden onizleme.html uret (varsa eski kare/klipler, yoksa duz renk)
//   --klip flux [--klip-sn 7] : klipleri FLUX 3 Max ile (başlangıç+bitiş karesi, 5-20 sn/klip, liste fiyatı ≈$0,17/sn; varsayılan Kling 3 sn)
//   --sadece-klip : mevcut kare-N.png dosyalarını yeniden kullan (kare üretme), yalnızca klipleri üret
//   --yeni-video : go öncesi eski kare/klip/müziği eski-video-<tarih>/ klasörüne taşı (silmez)
//   <yıl>HNY (ör. 2026HNY): yılbaşı özel filmi; hikâyesi scripts/flow-yilbasi.mjs ile yazılır (burada yeniden yazılmaz)
//   --rewrite : kayitli hikâyeyi atip yeniden yaz (eskisi story.eski-<zaman>.json olarak saklanir)
// Sonuc: my-data/_flow/<donem>/  (index.html'i tarayicida ac). Onkosul: build-persona + build-recap, .env: FAL_KEY.

import { join, dirname } from "node:path";
import { existsSync, copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
try { process.loadEnvFile(join(dirname(fileURLToPath(import.meta.url)), "..", ".env")); } catch { /* .env yok */ }

const F = await import("../lib/flow.mjs");
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const period = args.find((a) => /^\d{4}H(?:[12]|NY)$/.test(a));
if (!period) { console.error("Kullanım: node scripts/flow-trial.mjs <dönem, ör. 2026H1> [--go] [--skip-clips] [--photo <dosya>] [--rewrite]"); process.exit(1); }

const photo = val("--photo");
if (photo && !existsSync(photo)) { console.error(`Fotoğraf bulunamadı: ${photo}`); process.exit(1); }

const anchorP = val("--anchor");
const anchor = anchorP && anchorP !== period ? F.loadStory(anchorP) : null;
if (anchorP && anchorP !== period && !anchor) { console.error(`Çıpa bölüm yok: ${anchorP} (önce onu üret)`); process.exit(1); }
const anchorImage = anchor ? join(F.outDir(anchorP), "kare-1.png") : null;
const anchorImg = Boolean(anchorImage && existsSync(anchorImage));

const ham = val("--kaynak") === "ham";
if (val("--kaynak") && !ham && val("--kaynak") !== "ozet") { console.error("--kaynak ozet ya da ham olmalı"); process.exit(1); }
const level = val("--detay") ?? (ham ? "gercek" : "orta");
if (!["orta", "gercek"].includes(level)) { console.error("--detay orta ya da gercek olmalı"); process.exit(1); }
if (flag("--rewrite")) {
  const old = join(F.outDir(period), "story.json");
  if (existsSync(old)) copyFileSync(old, join(F.outDir(period), `story.eski-${new Date().toISOString().replace(/[:.]/g, "-")}.json`));
}
let story = flag("--rewrite") ? null : F.loadStory(period);
if (!story) { console.log(`Hikâye yazılıyor (LLM, ${ham ? "ham veri" : "özet"}, detay: ${level})…`); story = await F.writeStory(period, { anchor, level, ham });
  if (story.maskelenen?.length) console.log(`⚠ Çıktıda gerçek ad izi bulundu ve maskelendi: ${story.maskelenen.join(", ")}`); }
const clipModel = val("--klip") === "flux" ? "flux" : "kling";
const clipSeconds = clipModel === "flux" ? Number(val("--klip-sn") ?? 7) : F.CLIP_SECONDS;
if (clipModel === "flux" && !(clipSeconds >= 5 && clipSeconds <= 20)) { console.error("--klip-sn 5 ile 20 arasında olmalı"); process.exit(1); }
const plan = F.buildPlan(story, { photo: Boolean(photo), skipClips: flag("--skip-clips") || flag("--sadece-muzik"), anchorImg, skipMusic: flag("--no-muzik") || flag("--sadece-klip"), clipModel, clipSeconds });
const file = F.saveStory(period, story, plan);

if (flag("--onizleme")) {
  const { file: pv, withMedia } = F.writePreview(period, story);
  console.log(`\nÖnizleme hazır (fal.ai kullanılmadı, ${withMedia ? "kareler eski videodan" : "düz renk kareler"}): ${pv}`);
  process.exit(0);
}
if (flag("--oyun") || flag("--sadece-sprite")) {
  if (flag("--oyun") || !story.oyun) {
    console.log("Dönem oyunu tasarlanıyor (LLM)…");
    story.oyun = await F.writeGame(period, story);
    F.saveStory(period, story, plan);
  }
  const sp = F.buildSpritePlan(story, { hasFrame: existsSync(join(F.outDir(period), "kare-1.png")) });
  const spFile = join(F.outDir(period), "fal-istemleri-oyun.txt");
  const { writeFileSync } = await import("node:fs");
  writeFileSync(spFile, ["fal.ai'ye GİDECEK SPRITE METİNLERİ — " + period, "", ...sp.sprites.map((x) => `[${x.file}]\n${x.prompt}\n`), `Tahmini maliyet: ${sp.cost.sprites} görsel ≈ $${sp.cost.usd}`].join("\n"));
  console.log(`Düşmanlar: ${story.oyun.dusmanlar.map((d) => d.ad).join(", ")} · hedef: ${story.oyun.hedef.ad}`);
  if (!(flag("--go") && flag("--sadece-sprite"))) {
    console.log(`\nfal.ai'ye HİÇBİR ŞEY gönderilmedi. Metinler: ${spFile}\nTahmini maliyet: ${sp.cost.sprites} görsel ≈ $${sp.cost.usd}\nUygunsa: node scripts/flow-trial.mjs ${period} --go --sadece-sprite`);
    process.exit(0);
  }
  console.log(`fal.ai sprite üretimi (≈ $${sp.cost.usd})…`);
  await F.generateSprites(period, story, sp);
  console.log("\nBitti. Oyunu uygulamada aç (#/<dönem>/oyun).");
  process.exit(0);
}
if (!flag("--go")) {
  console.log(`\nHikâye ve fal.ai istemleri hazır. fal.ai'ye henüz HİÇBİR ŞEY gönderilmedi.`);
  console.log(`Gidecek tam metinleri oku: ${file}`);
  console.log(`Tahmini maliyet: ${plan.cost.images} görsel + ${plan.cost.clips} klip${plan.cost.music ? " + müzik" : ""} ≈ $${plan.cost.usd}`);
  console.log(`Uygunsa: node scripts/flow-trial.mjs ${period} --go${anchorP ? ` --anchor ${anchorP}` : ""}${photo ? ` --photo ${photo}` : ""}`);
  process.exit(0);
}
if (flag("--sadece-muzik")) {
  if (!plan.music) { console.error("Hikâyede muzik.istem yok (--rewrite ile hikâyeyi yeniden yaz)."); process.exit(1); }
  console.log(`fal.ai müzik üretimi (≈ $${(plan.music.seconds * F.PRICE.musicPerSec).toFixed(3)})…`);
  await F.generateMusic(period, story, plan);
  console.log(`\nBitti. Aç: ${join(F.outDir(period), "index.html")}`);
  process.exit(0);
}
if (photo) console.log(`⚠ ${photo} yalnızca ilk kare için fal.ai'ye gönderilecek.`);
if (flag("--yeni-video")) {
  const { readdirSync, mkdirSync, renameSync } = await import("node:fs");
  const dir = F.outDir(period), old = join(dir, `eski-video-${new Date().toISOString().slice(0, 10)}-${Date.now()}`);
  const mv = readdirSync(dir).filter((f) => /^(kare-\d+\.png|klip-\d+-\d+\.mp4|muzik\.\w+|index\.html|manifest\.json)$/.test(f) && !(flag("--sadece-klip") && /^kare-/.test(f)));
  if (mv.length) { mkdirSync(old); mv.forEach((f) => renameSync(join(dir, f), join(old, f))); console.log(`Eski video ${old} klasörüne taşındı (${mv.length} dosya).`); }
}
console.log(`fal.ai üretimi başlıyor (≈ $${plan.cost.usd}${clipModel === "flux" ? `, klipler FLUX 3 Max ${clipSeconds} sn` : ""})…`);
await F.generate(period, story, plan, { photoPath: photo, anchorPath: anchorImage, reuseFrames: flag("--sadece-klip") });
console.log(`\nBitti. Aç: ${join(F.outDir(period), "index.html")}`);
