#!/usr/bin/env node
// Yılbaşı özel filminin hikâyesini birkaç dönemin HAM verisinden yeniden yazar (fal.ai KULLANMAZ).
//   node scripts/flow-yilbasi.mjs 2026HNY                    # son 2 dönem = yılın 12 ayı, her ay bir sahne
//   node scripts/flow-yilbasi.mjs 2026HNY 2024H1 2024H2 ...  # dönemleri sen seç (varsayılan: son 2 dönem; her ay bir sahne)
//   --serbest : Esra'nın kararı: yerel Türkçe metinlerde aşk, kişi adı ve küfür filtresi yok (ham veriye gerçek adlar gider).
//               fal.ai'ye giden İngilizce sahne alanlarında yine ad/yazı yok ("a friend"); telefon/adres/e-posta yazılmaz.
// Cohere'e dönem başına aylık ham mesajlar gider (kişi adları baş harf etiketi); sonuç: my-data/_flow/<ad>/story.json
// (eski hikâye story.eski-<zaman>.json olarak saklanır) + fal-istemleri.txt + onizleme.html. fal.ai'ye hiçbir şey gitmez.
import { join, dirname } from "node:path";
import { existsSync, copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
try { process.loadEnvFile(join(dirname(fileURLToPath(import.meta.url)), "..", ".env")); } catch { /* .env yok */ }
const F = await import("../lib/flow.mjs");
const { periods } = await import("../lib/context.mjs");

const args = process.argv.slice(2);
const name = args.find((a) => /^\d{4}HNY$/.test(a));
if (!name) { console.error("Kullanım: node scripts/flow-yilbasi.mjs 2026HNY [dönem ...]"); process.exit(1); }
let list = args.filter((a) => /^\d{4}H[12]$/.test(a));
if (!list.length) list = periods().slice(0, 2).reverse(); // son 2 dönem = yılın 12 ayı
list.sort();
console.log(`Dönemler: ${list.join(", ")} — ham veri Cohere'e gidecek (varsayılan: ad yok, baş harf etiketi; --serbest: gerçek adlar). fal.ai'ye HİÇBİR ŞEY gitmeyecek.`);

const old = join(F.outDir(name), "story.json");
if (existsSync(old)) copyFileSync(old, join(F.outDir(name), `story.eski-${new Date().toISOString().replace(/[:.]/g, "-")}.json`));
const serbest = args.includes("--serbest");
if (serbest) console.log("SERBEST mod: aşk ve kişi adları serbest, filtreler kapalı (fal.ai istemlerinde yine ad yok).");
const story = await F.writeYearStory(list, { log: console.log, serbest });
story.period = name;
if (story.maskelenen?.length) console.log(`⚠ Çıktıda gerçek ad izi bulundu ve maskelendi: ${story.maskelenen.join(", ")}`);
if (story.uyarilar?.length) console.log(`⚠ Uyarılar: ${story.uyarilar.join(", ")}`);
const plan = F.buildPlan(story, {});
const file = F.saveStory(name, story, plan);
const { file: pv } = F.writePreview(name, story);
console.log(`\nBaşlık: ${story.bolum_basligi}\nAnlatıcı: ${story.anlatici}\nKapanış: ${story.kapanis}\n`);
story.kareler.forEach((k, i) => console.log(`${i + 1}. ${k.ay} (${k.puan}/10): ${k.altyazi}`));
console.log(`\nHikâye: ${join(F.outDir(name), "story.json")}\nfal istemleri: ${file}\nÖnizleme: ${pv}`);
