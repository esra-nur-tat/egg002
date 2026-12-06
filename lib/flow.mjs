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
import { join, extname } from "node:path";
import { DATA } from "./context.mjs";
import { loadRecap } from "./recap.mjs";
import { gather } from "./persona.mjs";
import { ownerProfile } from "./context.mjs";
import { scanStory, buildCredits, nameTokens, initials } from "./guvenlik.mjs";
import { periodLabel } from "./persona.mjs";
import { chat } from "./llm.mjs";

export const outDir = (p) => join(DATA, "_flow", p);
const QUEUE = () => process.env.FAL_QUEUE_URL ?? "https://queue.fal.run";

export const MODELS = {
  image: "google/nano-banana-2.1",
  edit: "google/nano-banana-2.1/edit",
  clip: "fal-ai/kling-video/v3/pro/image-to-video",
};
// Tahmini fiyatlar (USD), ucuncu taraf kaynaklardan; gercek fiyat fal.ai panelinde.
export const PRICE = { image: 0.04, clipPerSec: 0.112 };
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
export function monthlyRaw(period, { gatherFn = gather } = {}) {
  const { g } = gatherFn(period);
  const first = period[5] === "1" ? 1 : 7;
  const label = new Map(), names = new Set(), used = new Map();
  const who = (t) => {
    if (!t) return "biri";
    names.add(t);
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
export function maskNames(story, names) {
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
    if (typeof txt !== "string") return txt;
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
export function buildPlan(story, { photo = false, skipClips = false, anchorImg = false } = {}) {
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
  const clips = skipClips ? [] : story.kareler.slice(1).map((k, i) => ({
    from: i, to: i + 1,
    prompt: `Smooth, gentle cinematic transition between the two pixel-art frames, keep the crisp pixel-art look and palette, no text. ${k.sahne}`,
  }));
  const nImg = frames.length, nClip = clips.length;
  const cost = nImg * PRICE.image + nClip * CLIP_SECONDS * PRICE.clipPerSec;
  return { frames, clips, cost: { images: nImg, clips: nClip, usd: Math.round(cost * 100) / 100 } };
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

export async function generate(period, story, plan, { photoPath = null, anchorPath = null, run = falRun, log = console.log } = {}) {
  const dir = outDir(period);
  mkdirSync(dir, { recursive: true });
  const frameFiles = [];
  // 1) anahtar kareler: ilki stil/kahraman capasi, digerleri onu referans alir
  for (let i = 0; i < plan.frames.length; i++) {
    const f = plan.frames[i];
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
      const res = await run(MODELS.clip, {
        prompt: c.prompt, duration: String(CLIP_SECONDS), generate_audio: false,
        start_image_url: dataUri(readFileSync(frameFiles[c.from]), "image/png"),
        end_image_url: dataUri(readFileSync(frameFiles[c.to]), "image/png"),
      });
      const url = res?.video?.url;
      if (!url) throw new Error("video gelmedi");
      const file = join(dir, `klip-${c.from + 1}-${c.to + 1}.mp4`);
      writeFileSync(file, await fetchBytes(url));
      clipFiles.push({ ...c, file: file.split("/").pop() });
      log(`klip ${c.from + 1}→${c.to + 1} tamam`);
    } catch (e) { log(`klip ${c.from + 1}→${c.to + 1} HATA: ${e.message} (karelerle devam)`); }
  }
  const manifest = { period, frames: frameFiles.map((f) => f.split("/").pop()), clips: clipFiles, built_at: new Date().toISOString() };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  writeFileSync(join(dir, "index.html"), viewerHtml(story, manifest));
  return manifest;
}

// ---------- yerel izleyici ----------
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function viewerHtml(story, manifest) {
  const data = JSON.stringify({ story: { baslik: story.bolum_basligi, anlatici: story.anlatici, kapanis: story.kapanis, ekler: story.kapanis_ekleri ?? null, gorev: story.gorev?.aciklama, kareler: story.kareler.map((k) => ({ ay: k.ay, puan: k.puan, altyazi: k.altyazi ?? "" })) }, manifest }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><title>${esc(story.bolum_basligi)}</title>
<style>body{margin:0;background:#0d0d12;color:#f4e9d8;font-family:"Space Mono",monospace;display:flex;flex-direction:column;align-items:center}
#stage{width:min(96vw,1100px);aspect-ratio:16/9;background:#000;margin-top:2vh;position:relative}
canvas{width:100%;height:100%;image-rendering:pixelated;display:block}
#ay{position:absolute;left:3%;top:4%;background:#000c;border:2px solid #ff8c69;color:#ff8c69;padding:4px 10px;font-size:clamp(11px,1.6vw,16px);display:none}
#cap{position:absolute;left:3%;right:3%;bottom:4%;background:#000c;border:2px solid #f4e9d8;padding:10px 14px;font-size:clamp(11px,1.6vw,16px);line-height:1.4}
#bar{width:min(96vw,1100px);margin:12px 0}#line{width:100%;height:70px}
button{background:#f4e9d8;color:#0d0d12;border:0;padding:8px 14px;font:inherit;cursor:pointer;margin:0 4px}
small{opacity:.6;margin:8px}</style>
<div id="stage"><canvas id="c" width="320" height="180"></canvas><div id="ay"></div><div id="cap"></div></div>
<div id="bar"><svg id="line" viewBox="0 0 600 70" preserveAspectRatio="none"></svg></div>
<div><button id="play">Oynat</button></div><small>Piksel kilidi: kareler 320x180'e indirilip büyütülür. Veri yerelde, bu sayfa dışarı istek yapmaz.</small>
<script>
const D=${data},cv=document.getElementById("c"),cx=cv.getContext("2d");cx.imageSmoothingEnabled=false;
const cap=document.getElementById("cap"),ayEl=document.getElementById("ay"),line=document.getElementById("line");
const K=D.story.kareler,n=K.length;let ix=0;
function curve(active){const pts=K.map((k,i)=>[30+i*(540/(n-1)),65-(k.puan-1)*6.4]);
line.innerHTML='<polyline fill="none" stroke="#f4e9d8" stroke-width="2" points="'+pts.map(p=>p.join(",")).join(" ")+'"/>'+pts.map((p,i)=>'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="'+(i===active?7:4)+'" fill="'+(i===active?"#ff8c69":"#f4e9d8")+'"/><text x="'+p[0]+'" y="68" font-size="9" fill="#f4e9d8" text-anchor="middle">'+K[i].ay+'</text>').join("")}
const img=s=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src=s});
function show(src,i,text){cap.textContent=text;curve(i)}
function ph(i){const p=K[i].puan,l=20+p*5;cx.fillStyle="hsl(28,45%,"+l+"%)";cx.fillRect(0,0,320,180);cx.fillStyle="#0006";cx.fillRect(0,130,320,50)}
async function frame(i){if(!D.manifest.frames[i]){ph(i);return}const im=await img(D.manifest.frames[i]);cx.drawImage(im,0,0,320,180)}
function playClip(c){return new Promise(res=>{const v=document.createElement("video");v.muted=true;v.playsInline=true;v.src=c.file;let raf;
 const draw=()=>{cx.drawImage(v,0,0,320,180);raf=requestAnimationFrame(draw)};v.onplay=draw;v.onended=()=>{cancelAnimationFrame(raf);res()};v.onerror=()=>res();v.play().catch(()=>res())})}
async function fade(i,ms=900){if(!D.manifest.frames[i]){await new Promise(r=>setTimeout(r,ms));return}const im=await img(D.manifest.frames[i]);const a=cx.getImageData(0,0,320,180);const t0=performance.now();
 const tmp=document.createElement("canvas");tmp.width=320;tmp.height=180;const tc=tmp.getContext("2d");tc.imageSmoothingEnabled=false;tc.drawImage(im,0,0,320,180);
 await new Promise(r=>{const f=()=>{const p=Math.min(1,(performance.now()-t0)/ms);cx.putImageData(a,0,0);cx.globalAlpha=p;cx.drawImage(tmp,0,0);cx.globalAlpha=1;p<1?requestAnimationFrame(f):r()};f()})}
const badge=i=>{ayEl.style.display="block";ayEl.textContent=K[i].ay};
async function run(){ayEl.style.display="none";show("",0,D.story.baslik+" — "+D.story.anlatici);await frame(0);await new Promise(r=>setTimeout(r,3500));
 badge(0);cap.textContent=K[0].altyazi||D.story.gorev;await new Promise(r=>setTimeout(r,2500));
 for(let i=1;i<n;i++){const c=D.manifest.clips.find(c=>c.to===i);badge(i);cap.textContent=K[i].altyazi||((i===1?D.story.gorev+" — ":"")+K[i].ay);curve(i);
  if(c)await playClip(c);else await fade(i);await frame(i);await new Promise(r=>setTimeout(r,700))}
 ayEl.style.display="none";cap.textContent=D.story.kapanis;const E=D.story.ekler;
 if(E){const w=ms=>new Promise(r=>setTimeout(r,ms)),say=(h,t)=>{ayEl.style.display="block";ayEl.textContent=h;cap.textContent=t};
  await w(3500);
  if(E.ilk_mesaj){say("İlk mesaj","“"+E.ilk_mesaj.metin+"”");await w(3500)}
  if(E.donemin_kelimesi){say("Dönemin kelimesi",E.donemin_kelimesi.metin);await w(3000)}
  if(E.plot_twist){say("Plot twist",E.plot_twist);await w(3500)}
  if(E.son_mesaj){say("Son mesaj","“"+E.son_mesaj.metin+"”");await w(3500)}
  if(E.post_credit){ayEl.style.display="none";cap.textContent="";cx.fillStyle="#000";cx.fillRect(0,0,320,180);await w(2500);say("Post-credit","“"+E.post_credit.metin+"”")}}}
curve(0);document.getElementById("play").onclick=run;frame(0);cap.textContent=D.story.baslik;
</script></html>`;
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

export function saveStory(period, story, plan) {
  const dir = outDir(period);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "story.json"), JSON.stringify(story, null, 2));
  const lines = [
    `fal.ai'ye GİDECEK TAM METİNLER — ${period}`, "",
    ...plan.frames.map((f, i) => `[kare ${i + 1} · ${f.kind}]\n${f.prompt}\n`),
    ...plan.clips.map((c) => `[klip ${c.from + 1}→${c.to + 1}]\n${c.prompt}\n`),
    `Tahmini maliyet: ${plan.cost.images} görsel + ${plan.cost.clips} klip ≈ $${plan.cost.usd} (üçüncü taraf fiyatları, doğrulanmadı)`,
  ];
  writeFileSync(join(dir, "fal-istemleri.txt"), lines.join("\n"));
  return join(dir, "fal-istemleri.txt");
}

export const loadStory = (p) => (existsSync(join(outDir(p), "story.json")) ? JSON.parse(readFileSync(join(outDir(p), "story.json"), "utf8")) : null);
