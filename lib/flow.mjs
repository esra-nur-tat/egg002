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

const LEVELS = {
  orta: `- Dünya hayali kalır ama gerçek ayrıntılar nesneye, göreve, uğraşa ve atmosfere dönüşerek yansır (ör. bir başvuru süreci: kule kapısına mühür bırakıp cevap beklemek).
- ASLA yazma: kişi adı, kurum/okul/şirket adı, yer adı, marka, şarkı ya da sanatçı adı, mesaj alıntısı.`,
  gercek: `- Dünya hayali kalır ama gerçek hayat doğrudan görünür: özetteki somut nesneler, uğraşlar, hobiler, oyun/dizi/uygulama gibi takıntılar, okul ya da iş türü, mekân türleri ve özette geçen yer adları sahnede tanınabilir biçimde yer alabilir (ör. gerçek bir hobi, gerçek bir hedef, gerçek bir ritüel).
- Her karede özetten somut, tanınabilir ve kişisel BİR ayrıntı görünür (nesne ya da etkinlik).
- ASLA yazma: başka kişilerin adları (arkadaş, aile, sevgili, hoca…), mesaj alıntıları, kimlik bilgisi (telefon, adres, e-posta), şarkı ya da sanatçı adı (müziği yalnızca "muzik" alanında havayla tarif et).`,
};

const storySystem = (level = "orta") => `Bir "My Eras" arşivinin masal yönetmenisin. Sana bir kişinin altı aylık döneminin özeti (JSON) verilir. Bu dönemi, hayali bir piksel dünyasında geçen BİR hikâye bölümüne çevir. Hikâye kişisel olsun: bu kişinin kendi hayatı, hedefleri, takıntıları ve ruh hali, genel geçer bir masal değil. Yalnızca şu JSON nesnesini döndür:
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
 "muzik": {"istem": "İngilizce, enstrümantal müzik istemi: tür, tempo, enstrümanlar, ruh hali; dönemin müzik zevkinin HAVASI. Sanatçı ya da şarkı adı YOK", "etiket": "Türkçe, 2-4 kelime"},
 "kareler": [ {"ay": "ay adı", "puan": 1-10, "sahne": "İngilizce, 1-2 cümle: kahramanın bu ayki anı; ışık ve hava ruh hali puanına göre (düşük: soluk, sisli, fener sönük; yüksek: sıcak, parlak); imza eşyası ve o aya ait kişisel ayrıntı görünür", "kisisel_detay": "Türkçe, 1 cümle: bu karedeki kişisel ayrıntının özetteki kaynağı (yalnızca kişinin kendisi için, dışarı gitmez)"} ]
}
Kurallar:
- "kareler" tam olarak 6 öğe, özetteki "aylar" sırasıyla.
- Hedeflerin durumunu görevin sonucuna yansıt (tamamlandı: açılan kapı, yarım kaldı: yarım köprü, sürüyor: aralık kapı).
${LEVELS[level] ?? LEVELS.orta}
- İngilizce alanlarda gerçek insan yüzü ya da yazı/harf isteme.
- Yalnızca özetin desteklediği şeyleri kullan, uydurma olay ekleme.`;

export async function writeStory(period, { chatFn = chat, anchor = null, level = "orta" } = {}) {
  const core = coreOf(period, level);
  // Cıpa bölüm: aynı kahraman, yoldaş ve dünya kuralı tüm bölümlerde sürsün
  const system = anchor
    ? `${storySystem(level)}\n- SABİT UNSURLAR (önceki bölümden, aynen kullan, değiştirme): "dunya_kurali": ${JSON.stringify(anchor.dunya_kurali)}, "kahraman": ${JSON.stringify(anchor.kahraman)}, "yoldas": ${JSON.stringify(anchor.yoldas)}. Yalnızca dünya (mekân), görev, anlatıcı ve kareler bu döneme özgü olsun; kahraman yeni bir dünyaya yolculuk etmiş gibi.`
    : storySystem(level);
  let story = null, err = "";
  for (let i = 0; i < 2 && !story; i++) {
    const out = await chatFn({ system, messages: [{ role: "user", content: JSON.stringify(core).toWellFormed() }] },
      { max_tokens: 6000, temperature: 0.7, json: true });
    try {
      const s = JSON.parse((out.reply ?? "").match(/\{[\s\S]*\}/)?.[0] ?? "");
      if (Array.isArray(s.kareler) && s.kareler.length === 6 && s.kareler.every((k) => k.sahne)) story = s;
      else err = "kareler eksik (6 sahne bekleniyor)";
    } catch (e) { err = out.error ?? e.message; }
  }
  if (!story) throw new Error(`${period}: hikâye üretilemedi (${err})`);
  return { period, detay: level, ...story, built_at: new Date().toISOString() };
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
  const data = JSON.stringify({ story: { baslik: story.bolum_basligi, anlatici: story.anlatici, kapanis: story.kapanis, gorev: story.gorev?.aciklama, kareler: story.kareler.map((k) => ({ ay: k.ay, puan: k.puan })) }, manifest }).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="tr"><meta charset="utf-8"><title>${esc(story.bolum_basligi)}</title>
<style>body{margin:0;background:#0d0d12;color:#f4e9d8;font-family:"Space Mono",monospace;display:flex;flex-direction:column;align-items:center}
#stage{width:min(96vw,1100px);aspect-ratio:16/9;background:#000;margin-top:2vh;position:relative}
canvas{width:100%;height:100%;image-rendering:pixelated;display:block}
#cap{position:absolute;left:3%;right:3%;bottom:4%;background:#000c;border:2px solid #f4e9d8;padding:10px 14px;font-size:clamp(11px,1.6vw,16px);line-height:1.4}
#bar{width:min(96vw,1100px);margin:12px 0}#line{width:100%;height:70px}
button{background:#f4e9d8;color:#0d0d12;border:0;padding:8px 14px;font:inherit;cursor:pointer;margin:0 4px}
small{opacity:.6;margin:8px}</style>
<div id="stage"><canvas id="c" width="320" height="180"></canvas><div id="cap"></div></div>
<div id="bar"><svg id="line" viewBox="0 0 600 70" preserveAspectRatio="none"></svg></div>
<div><button id="play">Oynat</button></div><small>Piksel kilidi: kareler 320x180'e indirilip büyütülür. Veri yerelde, bu sayfa dışarı istek yapmaz.</small>
<script>
const D=${data},cv=document.getElementById("c"),cx=cv.getContext("2d");cx.imageSmoothingEnabled=false;
const cap=document.getElementById("cap"),line=document.getElementById("line");
const K=D.story.kareler,n=K.length;let ix=0;
function curve(active){const pts=K.map((k,i)=>[30+i*(540/(n-1)),65-(k.puan-1)*6.4]);
line.innerHTML='<polyline fill="none" stroke="#f4e9d8" stroke-width="2" points="'+pts.map(p=>p.join(",")).join(" ")+'"/>'+pts.map((p,i)=>'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="'+(i===active?7:4)+'" fill="'+(i===active?"#ff8c69":"#f4e9d8")+'"/><text x="'+p[0]+'" y="68" font-size="9" fill="#f4e9d8" text-anchor="middle">'+K[i].ay+'</text>').join("")}
const img=s=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src=s});
function show(src,i,text){cap.textContent=text;curve(i)}
async function frame(i){const im=await img(D.manifest.frames[i]);cx.drawImage(im,0,0,320,180)}
function playClip(c){return new Promise(res=>{const v=document.createElement("video");v.muted=true;v.playsInline=true;v.src=c.file;let raf;
 const draw=()=>{cx.drawImage(v,0,0,320,180);raf=requestAnimationFrame(draw)};v.onplay=draw;v.onended=()=>{cancelAnimationFrame(raf);res()};v.onerror=()=>res();v.play().catch(()=>res())})}
async function fade(i,ms=900){const im=await img(D.manifest.frames[i]);const a=cx.getImageData(0,0,320,180);const t0=performance.now();
 const tmp=document.createElement("canvas");tmp.width=320;tmp.height=180;const tc=tmp.getContext("2d");tc.imageSmoothingEnabled=false;tc.drawImage(im,0,0,320,180);
 await new Promise(r=>{const f=()=>{const p=Math.min(1,(performance.now()-t0)/ms);cx.putImageData(a,0,0);cx.globalAlpha=p;cx.drawImage(tmp,0,0);cx.globalAlpha=1;p<1?requestAnimationFrame(f):r()};f()})}
async function run(){show("",0,D.story.baslik+" — "+D.story.anlatici);await frame(0);await new Promise(r=>setTimeout(r,2500));
 for(let i=1;i<n;i++){const c=D.manifest.clips.find(c=>c.to===i);cap.textContent=(i===1?D.story.gorev+" — ":"")+K[i].ay;curve(i);
  if(c)await playClip(c);else await fade(i);await frame(i);await new Promise(r=>setTimeout(r,700))}
 cap.textContent=D.story.kapanis}
curve(0);document.getElementById("play").onclick=run;frame(0);cap.textContent=D.story.baslik;
</script></html>`;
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
