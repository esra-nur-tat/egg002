// Akis denemesi: bir donemi (orn. 2026H1) hayali bir hikaye bolumune cevirir.
//   1) Hikaye (LLM, lib/llm.mjs): donem ozetinden "Orta" gerceklik seviyesinde hikaye bolumu.
//   2) Gorsel (fal.ai): 6 aylik anahtar kare, ard arda kareler arasi klip.
//   3) Yerel izleyici: my-data/_flow/<donem>/index.html (piksel kilidi tarayicida).
//
// GERCEKLIK SEVIYESI "Orta": dunya hayali; gorevler, ugraslar, nesneler ve muzigin havasi
// gercek donemden gelir. Kisi adi, kurum/yer adi, marka, mesaj alintisi, sarki/sanatci adi
// fal.ai'ye GITMEZ (kare istemleri LLM'e bu kurallarla yazdirilir ve disari cikmadan once
// kullanici onizlemede gorur). Fal.ai'ye giden: kare istemleri + olusturulan kareler.
//   FAL_KEY=...   (.env, asla commit'lenmez)

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DATA } from "./context.mjs";
import { loadRecap } from "./recap.mjs";
import { gather } from "./persona.mjs";
import { ownerProfile } from "./context.mjs";
import { scanStory, buildCredits, nameTokens, initials, profanity, localFilter } from "./guvenlik.mjs";
import { periodLabel } from "./persona.mjs";
import { chat } from "./llm.mjs";

export const outDir = (p) => join(DATA, "_flow", p);
const QUEUE = () => process.env.FAL_QUEUE_URL ?? "https://queue.fal.run";

export const MODELS = {
  image: "google/nano-banana-2.1",
  edit: "google/nano-banana-2.1/edit",
  clip: "fal-ai/kling-video/v3/pro/image-to-video",
  clipFlux: "blackforestlabs/flux-3-max/image-to-video", // fal'ın FLUX 3 Max video modeli: 5-20 sn, başlangıç + bitiş karesi
  music: "fal-ai/ace-step/prompt-to-audio",
};
// Tahmini fiyatlar (USD), ucuncu taraf kaynaklardan; gercek fiyat fal.ai panelinde.
export const PRICE = { image: 0.04, clipPerSec: 0.112, fluxPerSec: 0.17, musicPerSec: 0.0002 }; // fluxPerSec: liste fiyatı (model sayfası; indirimli $0,102 yarına kadar, kaynaklar tutarsız)
export const SPRITE_PRICE = 0.04; // görsel başına (tahmini)
export const MUSIC_SECONDS = 50; // film süresi ~45-50 sn
export const CLIP_SECONDS = 3;

export const STYLE =
  "16-bit pixel art, wide cinematic side-view scene, limited 16-colour palette, crisp square pixels, " +
  "no anti-aliasing, no text, no letters, no logos, no real people, one small stylised hero character";

// ---------- cekirdek (Orta seviye) ----------
export function coreOf(period, level = "orta") {
  const r = loadRecap(period);
  if (!r) throw new Error(`${period}: özet yok (önce build-persona ve build-recap)`);
  const an = (a) => (a ? { baslik: a.baslik, anlatim: a.anlatim } : null);
  return {
    donem: periodLabel(period),
    baslik: r.baslik, kapak_cumlesi: r.kapak_cumlesi, odak: r.odak_basligi,
    baskin_duygu: r.mod?.baskin, aylar: r.mod?.aylar, dip: r.mod?.dip, zirve: r.mod?.zirve,
    hedefler: r.hedefler,
    anlar: { zafer: an(r.anlar?.zafer), ters_kose: an(r.anlar?.ters_kose), basrol: an(r.anlar?.basrol) },
    takintilar: r.eslikciler?.takintilar, rituel: r.eslikciler?.rituel, muzik: r.eslikciler?.muzik,
    zihin: r.zihin,
    ...(level === "gercek" && {
      yer: r.anlar?.basrol?.yer, // özette geçen mekân (yalnızca "gercek" seviyede)
      muzik_havasi: (r.muzik_sayilari ?? []).slice(0, 8).map((t) => t.artist ?? t.title).filter(Boolean), // yalnızca havayı çıkarsamak için LLM'e; fal.ai'ye gitmez
      hayaller: r.zihin?.hayaller,
    }),
    // bilerek yok: insan/person (ucuncu kisi), ters_kose.alinti (mesaj alintisi), stats
  };
}

// ---------- ham veri kaynağı (özet yerine aylık ham veriden yaz) ----------
const AY = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const clipT = (t, n) => (t.length > n ? t.slice(0, n).toWellFormed() + "…" : t);
const spreadN = (arr, n) => (arr.length <= n ? arr : Array.from({ length: n }, (_, i) => arr[Math.floor((i * arr.length) / n)]));
const MONTH_CAP = 16000; // ay başına karakter üst sınırı (~5-6k token)

// Dönemin altı ayı için, kullanıcının KENDİ yazdıkları + izleri. Kişi/hesap adları BAŞ HARF etiketine çevrilir
// (A., B.… çakışırsa A.2); model ilişkinin sıklığını görür, tam ad görmez. Gerçek adlar yalnızca sızıntı kontrolü için döner.
export function monthlyRaw(period, { gatherFn = gather, adlar = false } = {}) {
  const { g } = gatherFn(period);
  const first = period[5] === "1" ? 1 : 7;
  const label = new Map(), names = new Set(), used = new Map();
  const who = (t) => {
    if (!t) return "biri";
    names.add(t);
    if (adlar) return String(t); // serbest mod: gerçek ad (yalnızca yılbaşı hikâyesi, kullanıcının kararı)
    if (!label.has(t)) {
      const ch = ([...String(t)].find((c) => /\p{L}/u.test(c)) ?? "?").toLocaleUpperCase("tr");
      const n = (used.get(ch) ?? 0) + 1; used.set(ch, n);
      label.set(t, n === 1 ? `${ch}.` : `${ch}.${n}`);
    }
    return label.get(t);
  };
  const mo = (it) => Number((it.timestamp ?? "").slice(5, 7));
  const d = (it) => (it.timestamp ?? "").slice(8, 10);
  const parts = [];
  for (let m = first; m < first + 6; m++) {
    const at = (arr) => arr.filter((it) => mo(it) === m);
    const L = [];
    const sec = (title, rows) => { if (rows.length) L.push(`\n### ${title}`, ...rows); };
    sec("Benim yazdığım mesajlar (gün, kime → BEN ne yazdım)", spreadN(at(g.dm), 35).map((it) => `[${d(it)}] ben → ${who(it.extra?.thread)}: ${clipT(it.text.replace(/\s+/g, " "), 200)}`));
    sec("Yapay zekâ asistanına yazdıklarım", spreadN(at(g.claude), 12).map((it) => `[${d(it)}] (${clipT(it.extra?.conversation_title ?? "", 60)}) ${clipT(it.text.replace(/\s+/g, " "), 250)}`));
    sec("Açtığım konuşma başlıkları", spreadN(at(g.convs), 8).map((it) => `[${d(it)}] ${clipT(it.text, 80)}`));
    sec("Yorumlarım", spreadN(at(g.comments), 8).map((it) => `[${d(it)}] → ${who(it.extra?.media_owner)}: ${clipT(it.text, 150)}`));
    sec("Kendi paylaşımlarım", spreadN(at(g.posts), 5).map((it) => `[${d(it)}] ${clipT(it.text, 150)}`));
    sec("Beğendiğim / kaydettiğim", spreadN(at(g.likes), 8).map((it) => `[${d(it)}] ${clipT(it.text.replace(/\s+/g, " "), 100)}`));
    sec("YouTube (kanal: başlık)", spreadN(at(g.yt), 20).map((it) => `[${d(it)}] ${it.extra?.channel ?? "?"}${it.extra?.product ? " (müzik)" : ""}: ${clipT(it.text, 80)}`));
    parts.push(`## ${AY[m - 1]}${L.length ? clipT(L.join("\n"), MONTH_CAP) : "\n(bu ay kayıt yok)"}`);
  }
  const me = ownerProfile()?.extra?.name;
  if (me) names.add(me);
  return { text: parts.join("\n\n").toWellFormed(), names: [...names], g };
}

// Ham veri kaynağında emniyet ağı: fal.ai'ye giden (İngilizce) alanlarda gerçek ad kalırsa "a friend";
// yerel/video metinlerinde ("anlatici", "kapanis", "altyazi", "plot_twist") tam ad kalırsa baş harfe çevrilir.
export function maskNames(story, names, { yalnizcaFal = false } = {}) {
  const toks = nameTokens(names);
  const hit = new Set();
  const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const fal = (txt) => {
    if (typeof txt !== "string") return txt;
    let out = txt;
    for (const t of toks) { const re = new RegExp(`(?<![\\p{L}])${esc(t)}(?![\\p{L}])`, "giu"); if (re.test(out)) { hit.add(t); out = out.replace(re, "a friend"); } }
    return out;
  };
  const loc = (txt) => {
    if (yalnizcaFal || typeof txt !== "string") return txt;
    const out = initials(txt, toks);
    if (out !== txt) toks.forEach((t) => { if (txt.includes(t)) hit.add(t); });
    return out;
  };
  ["dunya", "kahraman", "imza_esya", "yoldas"].forEach((k) => { if (story[k] != null) story[k] = fal(story[k]); });
  if (story.gorev?.nesne) story.gorev.nesne = fal(story.gorev.nesne);
  if (story.muzik?.istem) story.muzik.istem = fal(story.muzik.istem);
  for (const k of story.kareler ?? []) {
    k.sahne = fal(k.sahne);
    if (k.altyazi != null) k.altyazi = loc(k.altyazi);
  }
  for (const k of ["anlatici", "kapanis", "plot_twist"]) if (story[k] != null) story[k] = loc(story[k]);
  return [...hit];
}

const LEVELS = {
  orta: `- Dünya hayali kalır ama gerçek ayrıntılar nesneye, göreve, uğraşa ve atmosfere dönüşerek yansır (ör. bir başvuru süreci: kule kapısına mühür bırakıp cevap beklemek).
- ASLA yazma: kişi adı, kurum/okul/şirket adı, yer adı, marka, şarkı ya da sanatçı adı, mesaj alıntısı.`,
  gercek: `- Dünya hayali kalır ama gerçek hayat doğrudan görünür: özetteki somut nesneler, uğraşlar, hobiler, oyun/dizi/uygulama gibi takıntılar, okul ya da iş türü, mekân türleri ve özette geçen yer adları sahnede tanınabilir biçimde yer alabilir (ör. gerçek bir hobi, gerçek bir hedef, gerçek bir ritüel).
- Her karede özetten somut, tanınabilir ve kişisel BİR ayrıntı görünür (nesne ya da etkinlik).
- ASLA yazma: başka kişilerin adları (arkadaş, aile, sevgili, hoca…), mesaj alıntıları, kimlik bilgisi (telefon, adres, e-posta), şarkı ya da sanatçı adı (müziği yalnızca "muzik" alanında havayla tarif et).`,
};

const storySystem = (level = "orta", ham = false) => `Bir "My Eras" arşivinin masal yönetmenisin. ${ham ? "Sana bir kişinin altı aylık döneminin, aylara bölünmüş HAM verisi verilir: kendi yazdığı mesajlar, yapay zekâya yazdıkları, yorumları, paylaşımları, beğendikleri, izledikleri. Mesajlardaki kişi adları baş harf etiketidir (A., B., çakışırsa A.2). Hikâyede kişilerden YALNIZCA bu baş harfle söz et (yalnızca yerel metinlerde: anlatici, kapanis, altyazi, plot_twist); ad uydurma. Hedefleri, dertleri, işleri ve ruh halini veriden SEN çıkar." : "Sana bir kişinin altı aylık döneminin özeti (JSON) verilir."} Bu dönemi, hayali bir piksel dünyasında geçen BİR hikâye bölümüne çevir. Hikâye kişisel olsun: bu kişinin kendi hayatı, hedefleri, takıntıları ve ruh hali, genel geçer bir masal değil. Yalnızca şu JSON nesnesini döndür:
{
 "dunya_kurali": "Türkçe, 1 cümle: bu dünyanın kuralı (ör. ışığını taşıyan bir fener)",
 "bolum_basligi": "Türkçe, 2-4 kelime",
 "dunya": "İngilizce, 1 cümle: bu bölümün hayali mekânı ve atmosferi",
 "kahraman": "İngilizce, 1 cümle: küçük, stilize, hayali bir piksel kahraman (sabit tarif: saç/siluet, pelerin, bir aksesuar)",
 "imza_esya": "İngilizce, kısa: kahramanın her karede yanında taşıdığı, kişinin hayatından esinli imza eşyası",
 "yoldas": "İngilizce, 1 cümle: kahramanın yanındaki küçük hayali yaratık; müzik havasından esinlen",
 "gorev": {"aciklama": "Türkçe, 1 cümle", "nesne": "İngilizce: görevi gösteren somut nesne/mekân", "sonuc": "tamamlandı | sürüyor | yarım kaldı"},
 "anlatici": "Türkçe, 2-3 cümle, ikinci tekil şahıs ('sen'), samimi, kişinin kendi dilinden, bölüm başında",
 "kapanis": "Türkçe, 1-2 cümle, ikinci tekil şahıs, bölüm sonunda",
 "plot_twist": "Türkçe, 1 cümle: bölümün sürpriz dönüş/dönüm noktası; kısa, esprili ya da şaşırtıcı",
 "muzik": {"istem": "İngilizce, enstrümantal müzik istemi: tür, tempo, enstrümanlar, ruh hali; dönemin müzik zevkinin HAVASI. Sanatçı ya da şarkı adı YOK", "etiket": "Türkçe, 2-4 kelime"},
 "kareler": [ {"ay": "ay adı", "puan": 1-10, "sahne": "İngilizce, 1-2 cümle: kahramanın bu ayki anı; ışık ve hava ruh hali puanına göre (düşük: soluk, sisli, fener sönük; yüksek: sıcak, parlak); imza eşyası ve o aya ait kişisel ayrıntı görünür", "altyazi": "Türkçe, en çok 60 karakter: o ayın videoda görünecek kişisel, tek cümlelik altyazısı (ikinci tekil şahıs; kişi adı, alıntı, yer adı yok)", "kisisel_detay": "Türkçe, 1 cümle: bu karedeki kişisel ayrıntının ${ham ? "verideki kaynağı" : "özetteki kaynağı"} (yalnızca kişinin kendisi için, dışarı gitmez)"} ]
}
Kurallar:
- "kareler" tam olarak 6 öğe, ${ham ? "verideki ay sırasıyla; \"puan\" o ayın genel ruh halini yazılara bakarak sen 1-10 arası tahmin et (kayıt yoksa komşu aylara göre)" : "özetteki \"aylar\" sırasıyla"}.
- Hedeflerin ${ham ? "(veriden çıkardığın)" : ""} durumunu görevin sonucuna yansıt (tamamlandı: açılan kapı, yarım kaldı: yarım köprü, sürüyor: aralık kapı).
${LEVELS[level] ?? LEVELS.orta}
- İngilizce alanlarda gerçek insan yüzü ya da yazı/harf isteme; İngilizce alanlarda hiçbir kişi adı ya da baş harf yazma (yalnızca "a friend" gibi).
- Hikâyede AŞK, romantik ilişki, flört, sevgili, öpüşme, cinsellik, küfür/hakaret ASLA geçmesin; böyle bir konu varsa görmezden gel, başka bir ayrıntıyı seç.
- Kişilerden (yalnızca Türkçe yerel alanlarda) sadece baş harfle söz et (A.); tam ad, soyad, telefon, adres yok.
- Yalnızca ${ham ? "verinin" : "özetin"} desteklediği şeyleri kullan, uydurma olay ekleme.`;

export async function writeStory(period, { chatFn = chat, anchor = null, level = null, ham = false, rawFn = monthlyRaw } = {}) {
  level = level ?? (ham ? "gercek" : "orta");
  // ham: özet (recap) HİÇ kullanılmaz; aylık ham veri doğrudan LLM'e (Cohere) gider. fal.ai'ye yalnızca hikâye çıktısı gider.
  const raw = ham ? rawFn(period) : null;
  const userContent = ham ? raw.text : JSON.stringify(coreOf(period, level)).toWellFormed();
  const sys = storySystem(level, ham);
  // Cıpa bölüm: aynı kahraman, yoldaş ve dünya kuralı tüm bölümlerde sürsün
  const system = anchor
    ? `${sys}\n- SABİT UNSURLAR (önceki bölümden, aynen kullan, değiştirme): "dunya_kurali": ${JSON.stringify(anchor.dunya_kurali)}, "kahraman": ${JSON.stringify(anchor.kahraman)}, "yoldas": ${JSON.stringify(anchor.yoldas)}. Yalnızca dünya (mekân), görev, anlatıcı ve kareler bu döneme özgü olsun; kahraman yeni bir dünyaya yolculuk etmiş gibi.`
    : sys;
  let story = null, err = "", uyarilar = [], ekstra = "";
  const maskeSet = new Set();
  for (let i = 0; i < 3; i++) {
    const out = await chatFn({ system: system + ekstra, messages: [{ role: "user", content: userContent }] },
      { max_tokens: 20000, temperature: 0.7, json: true });
    try {
      const s = JSON.parse((out.reply ?? "").match(/\{[\s\S]*\}/)?.[0] ?? "");
      if (!(Array.isArray(s.kareler) && s.kareler.length === 6 && s.kareler.every((k) => k.sahne))) { err = "kareler eksik (6 sahne bekleniyor)"; continue; }
      if (ham) maskNames(s, raw.names).forEach((t) => maskeSet.add(t)); // ad -> baş harf / "a friend", sonra güvenlik taraması
      const sorun = scanStory(s);
      story = s; uyarilar = sorun;
      if (!sorun.length) break;
      ekstra = `\n- ÖNCEKİ DENEMEDE şunlar geçti, yeniden yazarken BUNLARI KULLANMA: ${sorun.join(", ")}.`;
    } catch (e) { err = out.error ?? e.message; }
  }
  if (!story) throw new Error(`${period}: hikâye üretilemedi (${err})`);
  const maskelenen = [...maskeSet];
  // Alıntılar (ilk/son mesaj, post-credit, dönemin kelimesi, plot twist): yerel eleme + LLM kontrolü; yalnızca temizler kalır
  const kapanis_ekleri = ham && raw.g ? await buildCredits(raw.g, raw.names, story.plot_twist, { chatFn }) : null;
  if (kapanis_ekleri) story.plot_twist = kapanis_ekleri.plot_twist;
  return { period, detay: level, kaynak: ham ? "ham" : "ozet", ...(maskelenen.length && { maskelenen }), ...(uyarilar.length && { uyarilar }), ...story, ...(kapanis_ekleri && { kapanis_ekleri }), built_at: new Date().toISOString() };
}

// ---------- fal.ai'ye gidecek tam istemler ----------
export function buildPlan(story, { photo = false, skipClips = false, anchorImg = false, skipMusic = false, clipModel = "kling", clipSeconds = CLIP_SECONDS } = {}) {
  const hero = `${story.kahraman}${story.imza_esya ? `, always carrying ${story.imza_esya}` : ""}. Companion: ${story.yoldas}.`;
  const frames = story.kareler.map((k, i) => {
    const base = `${STYLE}. World: ${story.dunya}. ${hero} Moment (${k.ay}, mood ${k.puan}/10): ${k.sahne}`;
    if (i === 0 && anchorImg) {
      return { kind: "edit-anchor", prompt: `Keep exactly the same hero, companion, pixel-art style and palette as the reference image, but place them in this new world. ${base}` };
    }
    if (i === 0) {
      return photo
        ? { kind: "edit-photo", prompt: `Reimagine the person in the reference photo as a stylised, imaginary fantasy pixel-art hero. Do NOT make a likeness or portrait; keep only hair colour and style, silhouette and one accessory, in an exaggerated animated style. ${base}` }
        : { kind: "image", prompt: base };
    }
    return { kind: "edit-first", prompt: `Keep exactly the same pixel-art style, palette, world, hero and companion as the reference image. New moment: ${k.sahne} (${k.ay}, mood ${k.puan}/10). ${STYLE}.` };
  });
  const flux = clipModel === "flux";
  const clips = skipClips ? [] : story.kareler.slice(1).map((k, i) => ({
    from: i, to: i + 1,
    prompt: flux
      ? `A gentle, magical Christmas fairy-tale pixel-art animation that flows from the first frame to the last frame: the small lantern glows brighter, snow drifts, the hero and the companion move with life and charm and the world comes alive. Start: ${story.kareler[i].sahne} End: ${k.sahne} Keep the crisp 16-bit pixel-art look, the same palette, hero and companion, no text.`
      : `Smooth, gentle cinematic transition between the two pixel-art frames, keep the crisp pixel-art look and palette, no text. ${k.sahne}`,
  }));
  // müzik: yalnızca hikâyedeki sanatçısız, enstrümantal istem gider
  const music = story.muzik?.istem && !skipMusic ? { prompt: `${story.muzik.istem}. Instrumental, no vocals, cinematic and seamless.`, seconds: MUSIC_SECONDS } : null;
  const nImg = frames.length, nClip = clips.length;
  const cost = nImg * PRICE.image + nClip * clipSeconds * (flux ? PRICE.fluxPerSec : PRICE.clipPerSec) + (music ? music.seconds * PRICE.musicPerSec : 0);
  return { frames, clips, music, clipModel, clipSeconds, cost: { images: nImg, clips: nClip, music: Boolean(music), usd: Math.round(cost * 100) / 100 } };
}

// ---------- fal.ai kuyruk API ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dataUri = (buf, mime) => `data:${mime};base64,${Buffer.from(buf).toString("base64")}`;
const mimeOf = (f) => ({ ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" })[extname(f).toLowerCase()] ?? "image/png";

export async function falRun(endpoint, input, { timeoutMs = 12 * 60e3, fetchFn = fetch } = {}) {
  const key = process.env.FAL_KEY;
  if (!key) throw new Error("FAL_KEY yok (yerel .env içine ekle)");
  const headers = { authorization: `Key ${key}`, "content-type": "application/json" };
  const sub = await fetchFn(`${QUEUE()}/${endpoint}`, { method: "POST", headers, body: JSON.stringify(input) });
  if (!sub.ok) throw new Error(`fal.ai gönderim hatası ${sub.status}: ${(await sub.text()).slice(0, 200)}`);
  const { status_url, response_url } = await sub.json();
  const t0 = Date.now();
  for (;;) {
    if (Date.now() - t0 > timeoutMs) throw new Error(`${endpoint}: zaman aşımı`);
    await sleep(Number(process.env.FAL_POLL_MS ?? 3000));
    const s = await fetchFn(status_url, { headers });
    if (!s.ok && s.status !== 202) throw new Error(`fal.ai durum hatası ${s.status}`);
    if (s.status === 200 && (await s.json()).status === "COMPLETED") break;
  }
  const r = await fetchFn(response_url, { headers });
  const res = await r.json();
  if (!r.ok) throw new Error(`${endpoint}: ${JSON.stringify(res).slice(0, 200)}`);
  return res;
}

async function fetchBytes(url) {
  if (url.startsWith("data:")) return Buffer.from(url.split(",")[1], "base64");
  const r = await fetch(url);
  if (!r.ok) throw new Error(`indirilemedi (${r.status})`);
  return Buffer.from(await r.arrayBuffer());
}

export async function generate(period, story, plan, { photoPath = null, anchorPath = null, run = falRun, log = console.log, reuseFrames = false } = {}) {
  const dir = outDir(period);
  mkdirSync(dir, { recursive: true });
  const frameFiles = [];
  // 1) anahtar kareler: ilki stil/kahraman capasi, digerleri onu referans alir
  for (let i = 0; i < plan.frames.length; i++) {
    const f = plan.frames[i];
    const existing = join(dir, `kare-${i + 1}.png`);
    if (reuseFrames && existsSync(existing)) { frameFiles.push(existing); log(`kare ${i + 1}/${plan.frames.length} mevcut, atlandı`); continue; }
    let res;
    const common = { aspect_ratio: "16:9", resolution: "1K", output_format: "png", sync_mode: true, num_images: 1 };
    if (f.kind === "image") res = await run(MODELS.image, { prompt: f.prompt, ...common });
    else if (f.kind === "edit-anchor") res = await run(MODELS.edit, { prompt: f.prompt, image_urls: [dataUri(readFileSync(anchorPath), "image/png")], ...common });
    else if (f.kind === "edit-photo") res = await run(MODELS.edit, { prompt: f.prompt, image_urls: [dataUri(readFileSync(photoPath), mimeOf(photoPath))], ...common });
    else res = await run(MODELS.edit, { prompt: f.prompt, image_urls: [dataUri(readFileSync(frameFiles[0]), "image/png")], ...common });
    const url = res?.images?.[0]?.url;
    if (!url) throw new Error(`kare ${i + 1}: görsel gelmedi`);
    const file = join(dir, `kare-${i + 1}.png`);
    writeFileSync(file, await fetchBytes(url));
    frameFiles.push(file);
    log(`kare ${i + 1}/${plan.frames.length} tamam`);
  }
  // 2) klipler: kare i -> kare i+1
  const clipFiles = [];
  for (const c of plan.clips) {
    try {
      const imgs = { start: dataUri(readFileSync(frameFiles[c.from]), "image/png"), end: dataUri(readFileSync(frameFiles[c.to]), "image/png") };
      const res = plan.clipModel === "flux"
        ? await run(MODELS.clipFlux, { prompt: c.prompt, image_url: imgs.start, end_image_url: imgs.end, duration: String(plan.clipSeconds), resolution: "720p", aspect_ratio: "16:9", generate_audio: false })
        : await run(MODELS.clip, { prompt: c.prompt, duration: String(CLIP_SECONDS), generate_audio: false, start_image_url: imgs.start, end_image_url: imgs.end });
      const url = res?.video?.url;
      if (!url) throw new Error("video gelmedi");
      const file = join(dir, `klip-${c.from + 1}-${c.to + 1}.mp4`);
      writeFileSync(file, await fetchBytes(url));
      clipFiles.push({ ...c, file: file.split("/").pop() });
      log(`klip ${c.from + 1}→${c.to + 1} tamam`);
    } catch (e) { log(`klip ${c.from + 1}→${c.to + 1} HATA: ${e.message} (karelerle devam)`); }
  }
  const manifest = { period, frames: frameFiles.map((f) => f.split("/").pop()), clips: clipFiles, built_at: new Date().toISOString() };
  if (plan.music) manifest.music = await makeMusic(dir, plan.music, { run, log });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(join(dir, "index.html"), viewerHtml(story, manifest));
  return manifest;
}

// Müzik: ACE-Step (enstrümantal). Hata filmi bozmaz (müziksiz devam).
async function makeMusic(dir, music, { run, log }) {
  try {
    const res = await run(MODELS.music, { prompt: music.prompt, instrumental: true, duration: music.seconds });
    const url = res?.audio?.url ?? (typeof res?.audio === "string" ? res.audio : null);
    if (!url) throw new Error("ses gelmedi");
    const ext = [".mp3", ".wav", ".ogg"].find((e) => new URL(url, "http://x").pathname.toLowerCase().endsWith(e)) ?? ".wav";
    writeFileSync(join(dir, `muzik${ext}`), await fetchBytes(url));
    log(`müzik tamam (muzik${ext})`);
    return `muzik${ext}`;
  } catch (e) { log(`müzik HATA: ${e.message} (müziksiz devam)`); return null; }
}

// Yalnızca müzik üret (kareler/klipler zaten varsa): manifest.json'a ekler, izleyiciyi yeniler.
export async function generateMusic(period, story, plan, { run = falRun, log = console.log } = {}) {
  if (!plan.music) throw new Error(`${period}: hikâyede muzik.istem yok`);
  const dir = outDir(period);
  const mf = join(dir, "manifest.json");
  const manifest = existsSync(mf) ? JSON.parse(readFileSync(mf, "utf8")) : { period, frames: [], clips: [] };
  const file = await makeMusic(dir, plan.music, { run, log });
  if (file) manifest.music = file;
  writeFileSync(mf, JSON.stringify(manifest, null, 2));
  writeFileSync(join(dir, "index.html"), viewerHtml(story, manifest));
  return manifest;
}

// ---------- yerel izleyici ----------
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// Web uygulaması ve tek dosyalık izleyici aynı oynatıcıyı kullanır (web/flow-player.js); dosya HTML'e gömülür.
const PLAYER = () => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "web", "flow-player.js"), "utf8");

// Oynatıcının beklediği biçim: gizli olmayan alanlar (sahne/kisisel_detay/istemler yok)
export function playerStory(story) {
  return { baslik: story.bolum_basligi, anlatici: story.anlatici, kapanis: story.kapanis, gorev: story.gorev?.aciklama ?? "", gorevNesne: story.gorev?.nesne ?? "", gorevSonuc: story.gorev?.sonuc ?? "", dunyaKurali: story.dunya_kurali ?? "", ekler: story.kapanis_ekleri ?? null,
    kareler: story.kareler.map((k) => ({ ay: k.ay, puan: k.puan, altyazi: k.altyazi ?? "" })) };
}

export function viewerHtml(story, manifest) {
  const data = JSON.stringify([{ story: playerStory(story), manifest: { frames: manifest.frames ?? [], clips: (manifest.clips ?? []).map((c) => ({ to: c.to, file: c.file })), music: manifest.music ?? null }, base: "" }]).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(story.bolum_basligi)}</title>
<style>body{margin:0;background:#0d0d12;display:flex;justify-content:center}#root{width:min(96vw,1100px);margin-top:2vh}small{display:block;text-align:center;color:#f4e9d8;opacity:.6;margin:8px;font-family:monospace}</style>
<div id="root"></div><small>Piksel kilidi: kareler 320x180'e indirilip büyütülür. Veri yerelde, bu sayfa dışarı istek yapmaz.</small>
<script>${PLAYER().replace(/<\/script/gi, "<\\/script")}</script>
<script>FlowPlayer.mount(document.getElementById("root"),${data})</script></html>`;
}

// fal.ai KULLANMADAN akış önizlemesi: mevcut kare/klipler varsa onlar, yoksa düz renk kareler + yeni altyazılar.
// index.html'e dokunmaz; onizleme.html yazar.
export function writePreview(period, story) {
  const dir = outDir(period);
  mkdirSync(dir, { recursive: true });
  const mf = join(dir, "manifest.json");
  const manifest = existsSync(mf) ? JSON.parse(readFileSync(mf, "utf8")) : { period, frames: [], clips: [] };
  const file = join(dir, "onizleme.html");
  writeFileSync(file, viewerHtml(story, manifest).replace("<small>", "<small>ÖNİZLEME: " + (manifest.frames.length ? "kareler/klipler eski videodan, metinler yeni hikâyeden. " : "kareler yerine düz renk. ") + "</small><small>"));
  return { file, withMedia: manifest.frames.length > 0 };
}

// ---------- dönem oyunu (düşman ve hedef sprite'ları) ----------
const GAME_SYSTEM = `Bir piksel oyun tasarımcısısın. Sana bir hikâye bölümünün İngilizce sahne tarifleri verilir. Bu bölümün yan kaydırmalı oyunu için tam olarak 4 düşman (hikâyenin 2., 3., 4. ve 5. sahnesine karşılık gelir) ve 1 hedef nesnesi tasarla. Düşmanlar hikâyenin dünyasından, tuhaf ama sevimli yaratıklar ya da nesneler olsun. Yalnızca şu JSON'u döndür:
{"dusmanlar":[{"ad":"Türkçe, 2-3 kelime","istem":"İngilizce, 1 cümle: tek bir düşman karakterin görünüşü"}], "hedef":{"ad":"Türkçe, 1-3 kelime","istem":"İngilizce, 1 cümle: bölümün sonunda alınan hedef nesnesi"}}
Kurallar: dusmanlar tam 4 öğe; kişi adı, yazı/harf, gerçek insan, marka yok; kahramanın kendisini çizme.`;

export async function writeGame(period, story, { chatFn = chat } = {}) {
  const ctx = { dunya: story.dunya, dunya_kurali: story.dunya_kurali, gorev: story.gorev?.nesne ?? story.gorev?.aciklama, sahneler: story.kareler.slice(1, 5).map((k) => k.sahne) };
  for (let i = 0; i < 2; i++) {
    const out = await chatFn({ system: GAME_SYSTEM, messages: [{ role: "user", content: JSON.stringify(ctx).toWellFormed() }] }, { max_tokens: 20000, temperature: 0.7, json: true });
    try {
      const j = JSON.parse((out.reply ?? "").match(/\{[\s\S]*\}/)?.[0] ?? "");
      if (Array.isArray(j.dusmanlar) && j.dusmanlar.length === 4 && j.dusmanlar.every((d) => d.ad && d.istem) && j.hedef?.istem) {
        const g = { dusmanlar: j.dusmanlar.map((d) => ({ ad: String(d.ad).slice(0, 30), istem: String(d.istem) })), hedef: { ad: String(j.hedef.ad ?? "Hedef").slice(0, 30), istem: String(j.hedef.istem) } };
        // hikâye ile aynı güvenlik kuralı: küfür/cinsel/aşk kelimesi varsa yeniden dene
        if (profanity(JSON.stringify(g))) continue;
        return g;
      }
    } catch { /* yeniden dene */ }
  }
  throw new Error(`${period}: oyun tasarımı üretilemedi`);
}

// Sprite istemleri: kahraman değil, yalnızca düşman/nesne; düz macenta zemin (tarayıcıda şeffaflaştırılır)
export function buildSpritePlan(story, { hasFrame = false } = {}) {
  const base = (what) => `${hasFrame ? "Use the same pixel-art style and colour palette as the reference image. " : ""}16-bit pixel art game sprite: ${what}. Single object, facing left, full body, centered, crisp square pixels, no anti-aliasing, no shadow, no text, no letters, on a solid flat pure magenta (#FF00FF) background.`;
  const sprites = [
    ...(story.oyun?.dusmanlar ?? []).map((d, i) => ({ file: `oyun-${i + 1}.png`, prompt: base(d.istem) })),
    ...(story.oyun?.hedef ? [{ file: "oyun-hedef.png", prompt: base(story.oyun.hedef.istem) }] : []),
  ];
  return { sprites, cost: { sprites: sprites.length, usd: Math.round(sprites.length * SPRITE_PRICE * 100) / 100 } };
}

export async function generateSprites(period, story, plan, { run = falRun, log = console.log } = {}) {
  const dir = outDir(period), mf = join(dir, "manifest.json");
  const manifest = existsSync(mf) ? JSON.parse(readFileSync(mf, "utf8")) : { period, frames: [], clips: [] };
  const ref = join(dir, "kare-1.png");
  const useRef = existsSync(ref);
  const got = {};
  for (const sp of plan.sprites) {
    try {
      const common = { aspect_ratio: "1:1", resolution: "1K", output_format: "png", sync_mode: true, num_images: 1 };
      const res = useRef
        ? await run(MODELS.edit, { prompt: sp.prompt, image_urls: [dataUri(readFileSync(ref), "image/png")], ...common })
        : await run(MODELS.image, { prompt: sp.prompt, ...common });
      const url = res?.images?.[0]?.url;
      if (!url) throw new Error("görsel gelmedi");
      writeFileSync(join(dir, sp.file), await fetchBytes(url));
      got[sp.file] = true; log(`sprite ${sp.file} tamam`);
    } catch (e) { log(`sprite ${sp.file} HATA: ${e.message}`); }
  }
  manifest.oyun = {
    dusmanlar: (story.oyun?.dusmanlar ?? []).map((d, i) => ({ ad: d.ad, file: got[`oyun-${i + 1}.png`] ? `oyun-${i + 1}.png` : null })),
    hedef: story.oyun?.hedef && got["oyun-hedef.png"] ? { ad: story.oyun.hedef.ad, file: "oyun-hedef.png" } : null,
  };
  writeFileSync(mf, JSON.stringify(manifest, null, 2));
  return manifest;
}

export function saveStory(period, story, plan) {
  const dir = outDir(period);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "story.json"), JSON.stringify(story, null, 2));
  const lines = [
    `fal.ai'ye GİDECEK TAM METİNLER — ${period}`, "",
    ...plan.frames.map((f, i) => `[kare ${i + 1} · ${f.kind}]\n${f.prompt}\n`),
    ...plan.clips.map((c) => `[klip ${c.from + 1}→${c.to + 1}]\n${c.prompt}\n`),
    ...(plan.music ? [`[müzik · ${plan.music.seconds} sn, enstrümantal]\n${plan.music.prompt}\n`] : []),
    `Tahmini maliyet: ${plan.cost.images} görsel + ${plan.cost.clips} klip ≈ $${plan.cost.usd} (üçüncü taraf fiyatları, doğrulanmadı)`,
  ];
  writeFileSync(join(dir, "fal-istemleri.txt"), lines.join("\n"));
  return join(dir, "fal-istemleri.txt");
}

export const loadStory = (p) => (existsSync(join(outDir(p), "story.json")) ? JSON.parse(readFileSync(join(outDir(p), "story.json"), "utf8")) : null);

// ---------- yılbaşı özel filmi: birkaç dönemin HAM verisinden tek hikâye ----------
// 1. aşama: her dönem için aylık ham veri -> kısa, gerçek olay özeti (Cohere; ad yok, alıntı yok)
// 2. aşama: özetler -> tek yılbaşı hikâyesi (6 sahne = 6 dönem). fal.ai'ye yalnızca hikâye çıktısı gider.
const digestSystem = (serbest) => `Bir kişinin altı aylık döneminin aylara bölünmüş HAM verisi (kendi mesajları, yapay zekâya yazdıkları, yorumları, paylaşımları, beğendikleri, izledikleri) verilir. Yalnızca şu JSON'u döndür:
{"aylar":[{"ay":"ay adı","olaylar":["Türkçe, tek cümle: o ayda GERÇEKTEN olan somut bir olay, uğraş, hedef ya da değişim (en fazla 4)"],"ruh_hali":"Türkçe, 1 cümle","puan":1-10}],"hedefler":["Türkçe: dönemin hedefi ya da derdi ve sonucu (tamamlandı / sürüyor / yarım kaldı)"],"muzik_havasi":"Türkçe, kısa: izlenen/dinlenen müziğin HAVASI (sanatçı ya da şarkı adı yok)"}
"aylar" tam 6 öğe, verideki ay sırasıyla (kayıt olmayan ay için komşu aylara göre kısa bir tahmin yaz).
Kurallar: ${serbest ? "kişilerden adlarıyla söz edebilirsin; aşk ve ilişkiler de dahil gerçek olayları yaz. Telefon, adres, e-posta, IBAN yazma." : "kişi adı, baş harf, kurum/şirket adı, telefon, adres, mesaj alıntısı YOK; kişilerden \"bir arkadaş\" diye söz et. Aşk, flört, sevgili, cinsellik, küfür/hakaret konularını görmezden gel, başka somut ayrıntı seç."} Yapay zekâya sorulan sorular tek başına bir olay DEĞİLDİR: onlardan yalnızca hayatı gösteren bir şey (proje, hedef, başvuru, seyahat) çıkar, "X sordu" yazma. Gerçek yaşam anlarını öne çıkar: seyahat, buluşma, etkinlik, başarı, hobi, paylaşımlar, izlenenler, kişilerle güzel anlar. Ağır/üzücü/tartışmalı olayları (ölüm, başsağlığı, hastalık, siyaset, nefret, şiddet) yazma; her ay için hafif, güzel, anlamlı olayları seç. Ay adlarını Türkçe yaz. Yalnızca verinin desteklediği şeyleri yaz, olay uydurma.`;

const yearSystem = (n, serbest) => `Bir "My Eras" arşivinin masal yönetmenisin. Sana bir kişinin ${n} aylık hayatının, ham veriden çıkarılmış gerçek aylık olay özetleri verilir (dönemlere bölünmüş, her dönem 6 ay). Bunları tek bir YILBAŞI FİNAL FİLMİ hikâyesine çevir: hayali bir piksel dünyasında, tek kahramanın ${n} sahnede (her AY bir sahne, kronolojik) geçtiği, duygusal bir geriye bakış. Gerçek olaylar sahnelerde doğrudan tanınır olsun (nesne, uğraş, hedef ve sonuç olarak); genel geçer masal yazma, her sahne özetteki somut bir olaya dayansın. Yalnızca şu JSON nesnesini döndür:
{
 "dunya_kurali": "Türkçe, 1 cümle",
 "bolum_basligi": "Türkçe, 2-4 kelime (yılbaşı finali havasında)",
 "dunya": "İngilizce, 1 cümle: hayali mekân ve atmosfer",
 "kahraman": "İngilizce, 1 cümle: küçük, stilize, hayali piksel kahraman (sabit tarif)",
 "imza_esya": "İngilizce, kısa: her karede yanında taşıdığı, kişinin hayatından esinli eşya",
 "yoldas": "İngilizce, 1 cümle: küçük hayali yaratık",
 "gorev": {"aciklama": "Türkçe, 1 cümle: tüm yolculuğun görevi", "nesne": "İngilizce: somut nesne/mekân", "sonuc": "tamamlandı | sürüyor | yarım kaldı"},
 "anlatici": "Türkçe, 2-3 cümle, ikinci tekil şahıs, samimi, başta",
 "kapanis": "Türkçe, 1-2 cümle, ikinci tekil şahıs, yeni yıla bakış",
 "plot_twist": "Türkçe, 1 cümle: kısa, esprili ya da şaşırtıcı dönüm noktası",
 "muzik": {"istem": "İngilizce, enstrümantal müzik istemi: tür, tempo, enstrümanlar, ruh hali; sanatçı ya da şarkı adı YOK", "etiket": "Türkçe, 2-4 kelime"},
 "kareler": [ {"ay": "ay adı (Ocak, Şubat…)", "puan": 1-10, "sahne": "İngilizce, 1-2 cümle: kahramanın bu dönemdeki anı; ışık ruh haline göre; özetteki somut bir olay görünür", "altyazi": "Türkçe, en çok 60 karakter, ikinci tekil şahıs, o ayın somut tek cümlesi", "kisisel_detay": "Türkçe, 1 cümle: kaynak olay (dışarı gitmez)"} ]
}
Kurallar: "kareler" tam olarak ${n} öğe, verilen ay sırasıyla (her ay bir sahne; o ayın özetindeki somut bir olay görünsün). İngilizce alanlarda (görsel üretimine gider) kişi adı, yazı/harf ya da gerçek insan yüzü yok; kişiler orada "a friend" gibi tarif edilir.${serbest ? " Türkçe alanlarda (anlatıcı, altyazı, kapanış, plot_twist) kişi adları, aşk ve ilişkiler serbest; açık cinsel içerik, telefon, adres, e-posta yazma." : " Aşk, romantik ilişki, flört, cinsellik, küfür/hakaret ASLA geçmesin. Kişilerden yalnızca \"bir arkadaş\" diye söz et."} Üslup: altyazılar günlük kaydı gibi ("X'e mesaj attın") DEĞİL, kısa, duygulu, sinematik ve hikâyenin içinden olsun (kahraman ve piksel dünyası üzerinden; ör. "Prag'ın gecesinde ilk kez kaybolmak güzeldi."). Gerçek olay (yer, hobi, kişi, hedef) hissedilsin ama cümle bir an gibi okunsun. Ağır, üzücü ya da tartışmalı anları (ölüm, başsağlığı, hastalık, siyaset, nefret, şiddet, kaza, hakaret, yanlış anlaşılabilecek şaka) SEÇME; o ayın daha hafif, güzel, yılbaşına yakışır başka bir anını kullan. "X'e soru sordun", "yapay zekâya sordun", "mesaj attın" gibi kalıplar YASAK; her ay en fazla bir yapay zekâ/okul konusu, kalan aylar seyahat, buluşma, etkinlik, hobi, paylaşım gibi yaşam anlarından olsun. Altyazıda ay adı geçmesin. Yalnızca özetlerin desteklediği şeyleri kullan.`;


// Model JSON anahtarlarını bazen Türkçe harfle yazar (bölüm_başlığı): ASCII'ye katla (özyinelemeli)
const FOLD = { "ö": "o", "ü": "u", "ş": "s", "ç": "c", "ğ": "g", "ı": "i", "İ": "i" };
const foldKey = (k) => k.replace(/[öüşçğıİ]/g, (c) => FOLD[c]).toLowerCase();
export const normKeys = (v) => Array.isArray(v) ? v.map(normKeys) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [foldKey(k), normKeys(x)])) : v;

export async function writeYearStory(periodList, { chatFn = chat, rawFn = monthlyRaw, log = () => {}, serbest = false } = {}) {
  const names = new Set(), digests = [];
  for (const p of periodList) {
    const raw = rawFn(p, { adlar: serbest });
    raw.names.forEach((n) => names.add(n));
    let d = null;
    for (let i = 0; i < 2 && !d; i++) {
      const out = await chatFn({ system: digestSystem(serbest), messages: [{ role: "user", content: raw.text }] }, { max_tokens: 20000, temperature: 0.4, json: true });
      try { const j = normKeys(JSON.parse((out.reply ?? "").match(/\{[\s\S]*\}/)?.[0] ?? "")); if (Array.isArray(j.aylar) && j.aylar.length) d = j; } catch { /* yeniden dene */ }
    }
    if (!d) throw new Error(`${p}: dönem özeti çıkarılamadı`);
    // özet metni de yerelde taranır: ad izi baş harfe, yasak içerik düşürülür
    const toks = nameTokens([...names]);
    const clean = serbest ? (s) => String(s ?? "") : (s) => initials(String(s ?? ""), toks);
    d = { donem: periodLabel(p), aylar: d.aylar.map((a) => ({ ay: a.ay, olaylar: (a.olaylar ?? []).map(clean).filter((x) => serbest || localFilter(x).ok), ruh_hali: clean(a.ruh_hali), puan: a.puan })), hedefler: (d.hedefler ?? []).map(clean), muzik_havasi: clean(d.muzik_havasi) };
    digests.push(d);
    log(`${p}: ${d.aylar.reduce((t, a) => t + a.olaylar.length, 0)} olay, ${d.aylar.length} ay özetlendi`);
  }
  const n = digests.reduce((t, d) => t + d.aylar.length, 0); // sahne sayısı = toplam ay
  let story = null, err = "", ekstra = "";
  const maskeSet = new Set();
  for (let i = 0; i < 3; i++) {
    const out = await chatFn({ system: yearSystem(n, serbest) + ekstra, messages: [{ role: "user", content: JSON.stringify(digests).toWellFormed() }] }, { max_tokens: 20000, temperature: 0.7, json: true });
    try {
      const s = normKeys(JSON.parse((out.reply ?? "").match(/\{[\s\S]*\}/)?.[0] ?? ""));
      if (!(Array.isArray(s.kareler) && s.kareler.length === n && s.kareler.every((k) => k.sahne))) { err = `kareler eksik (${n} sahne bekleniyor)`; continue; }
      // serbest mod: yerel Türkçe metinlerde ad/aşk/küfür filtresi yok; yalnızca fal.ai'ye giden İngilizce alanlardaki ad izi "a friend" yapılır
      if (serbest) maskNames(s, [...names], { yalnizcaFal: true }).forEach((t) => maskeSet.add(t));
      else maskNames(s, [...names]).forEach((t) => maskeSet.add(t));
      const sorun = serbest ? [] : scanStory(s);
      story = s;
      if (!sorun.length) break;
      ekstra = `\n- ÖNCEKİ DENEMEDE şunlar geçti, BUNLARI KULLANMA: ${sorun.join(", ")}.`;
    } catch (e) { err = out.error ?? e.message; }
  }
  if (!story) throw new Error(`yılbaşı hikâyesi üretilemedi (${err})`);
  // ay etiketleri: dönem sırasından Türkçe adlar (modelin İngilizce/yanlış ay yazmasına karşı)
  const aylar = periodList.flatMap((p) => { const f = p[5] === "1" ? 0 : 6; return AY.slice(f, f + 6); });
  if (aylar.length === story.kareler.length) story.kareler.forEach((k, i) => { k.ay = aylar[i]; });
  return { period: "yilbasi", detay: "gercek", kaynak: "ham-ozet", ...(serbest && { serbest: true }), donemler: periodList, ...(maskeSet.size && { maskelenen: [...maskeSet] }), ...story, built_at: new Date().toISOString() };
}
