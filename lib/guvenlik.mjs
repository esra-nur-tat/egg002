// Hikâye metinleri ve alıntılar için güvenlik filtresi (yerel liste + LLM kontrolü).
//   1) yerel: Türkçe küfür/argo, cinsel içerik, aşk/romantik kelimeler, telefon/e-posta/adres/URL → elenir
//   2) LLM (yapılandırılmış sağlayıcı): komik/paylaşılabilir mi; cinsel içerik, hakaret, isim, telefon, adres,
//      aşk var mı → yalnızca temizler kalır. LLM çağrısı ya da cevabı bozuksa HİÇBİR alıntı kullanılmaz.
// Kişiler yalnızca baş harfle anılır (A.). Alıntılar yalnızca yerel izleyicide görünür, fal.ai'ye gitmez.

import { chat } from "./llm.mjs";

// Küçük harf (tr) + Türkçe karakter sadeleştirme (ı ile i AYRI kalır: "sıktı" ≠ "sikti"), basit leet, tekrarları kısalt
export const norm = (s) => String(s ?? "").toLocaleLowerCase("tr")
  .replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
  .replace(/[0]/g, "o").replace(/[3]/g, "e").replace(/[4]/g, "a").replace(/[5]/g, "s").replace(/[1]/g, "i").replace(/[7]/g, "t").replace(/@/g, "a").replace(/\$/g, "s")
  .replace(/([a-zı])\1{2,}/g, "$1");
const tokens = (s) => norm(s).split(/[^a-zı]+/).filter(Boolean);

// ı-DUYARLI liste (sik- ailesi: "sıktı/sıkıştı" masum, "sikti" değil)
const EXACT = new Set(("amk aq mk amq sg oc pic got bok mal salak aptal gerizekali dangalak embesil andaval ibne pust gavat pezevenk kahpe kaltak fahise surtuk").split(" "));
const PREFIX = ["amina", "amini", "aminakoy", "orospu", "oruspu", "yarrak", "yarak", "yarra", "dalyarak", "siktir", "sikik", "sikis", "sikim", "sikeyim", "sikerim", "sikti", "gotun", "gotu", "gotver", "gotlek",
  "piclik", "boktan", "bokum", "boku", "gerizekal", "serefsiz", "haysiyetsiz", "anani", "ananin"];
// ı→i KATLANMIŞ liste (cinsel içerik ve aşk/romantik; "aşkım" = "askım" = "askim"). Fazladan eleme zararsızdır.
const EXACT_F = new Set(("seks sex porno porn cinsel erotik oral orgazm vajina penis testis kondom sevisme azgin meme tasak " +
  "ask askim asik asigim sevgili sevgilim sevgilisi flort romantik romans opucuk opus bebegim hayatim love lover kiss crush girlfriend boyfriend").split(" "));
const PREFIX_F = ["masturbasyon", "ciplak", "sevisme", "seviscek", "seviyorum", "seviyom", "seviyorm", "sevgilimle", "evlenelim", "evlenme", "nisanli", "nisanlim", "opucem", "opusme", "ozledim", "ozluyorum", "romantik"];

export function profanity(text) {
  for (const w of tokens(text)) {
    if (EXACT.has(w) || PREFIX.some((x) => w.startsWith(x))) return w;
    const f = w.replace(/ı/g, "i");
    if (EXACT_F.has(f) || PREFIX_F.some((x) => f.startsWith(x))) return w;
  }
  return null;
}

const PHONE = /(?:\+?\d[\d\s().-]{6,}\d)/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const URL_ = /https?:\/\/|www\.|\b\w+\.(com|net|org|tr|io)\b/i;
const HANDLE = /(^|\s)@\w{2,}/;
const IBAN = /\bTR\s?\d{2}[\s\d]{10,}/i;
const ADDRESS = /\b(mah|mahalle|mahallesi|sok|sokak|sokağı|cad|cadde|caddesi|apt|apartman|daire|blok|no)\b\.?:?\s*\d+/i;

// Yerel eleme: {ok, neden}
export function localFilter(text) {
  const t = String(text ?? "");
  const bad = profanity(t);
  if (bad) return { ok: false, neden: `küfür/argo/cinsel/aşk listesi: ${bad}` };
  if (PHONE.test(t) && (t.match(/\d/g) ?? []).length >= 8) return { ok: false, neden: "telefon/uzun sayı" };
  if (EMAIL.test(t)) return { ok: false, neden: "e-posta" };
  if (IBAN.test(t)) return { ok: false, neden: "IBAN" };
  if (URL_.test(t) || HANDLE.test(t)) return { ok: false, neden: "bağlantı/kullanıcı adı" };
  if (ADDRESS.test(t)) return { ok: false, neden: "adres" };
  return { ok: true };
}

// Bilinen kişi adı belirteçleri (≥3 harf) → baş harf ("Ayşe" → "A."). Büyük/küçük harf duyarlı: "kod" kelimesi "Kod Kulübü" adından dolayı bozulmasın.
export function nameTokens(names) {
  return [...new Set(names.flatMap((n) => String(n).split(/[\s_.\-@/|,]+/)).map((t) => t.trim()).filter((t) => /^\p{L}{3,}$/u.test(t)))];
}
export function initials(text, toks) {
  let out = String(text ?? "");
  for (const t of toks) {
    const re = new RegExp(`(?<![\\p{L}])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "gu");
    out = out.replace(re, () => `${t[0].toLocaleUpperCase("tr")}.`);
  }
  return out;
}

// Hikâye metni taraması: aşk/küfür/cinsel kelime ya da telefon/e-posta kalmış mı
export function scanStory(story) {
  const fields = [story.anlatici, story.kapanis, story.plot_twist, story.dunya, story.kahraman, story.imza_esya, story.yoldas, story.gorev?.aciklama, story.gorev?.nesne, story.muzik?.istem,
    ...(story.kareler ?? []).flatMap((k) => [k.sahne, k.altyazi])];
  const found = new Set();
  for (const f of fields) {
    if (typeof f !== "string") continue;
    const w = profanity(f);
    if (w) found.add(w);
    const l = localFilter(f);
    if (!l.ok && !l.neden.startsWith("küfür")) found.add(l.neden);
  }
  return [...found];
}

const CHECK_SYSTEM = `Sen bir içerik güvenlik denetçisisin. Sana numaralı kısa metinler verilir (bir kişinin kendi yazdığı mesajlardan alıntılar, bir kelime ya da bir hikâye cümlesi). Her biri, birlikte izlenecek ve arkadaşlarla paylaşılacak komik/sıcak bir yıl özeti videosunda gösterilebilir mi?
Bir metin TEMİZ değildir (ok=0) eğer şunlardan biri varsa: cinsel içerik, hakaret/küfür/argo kaba söz, kişi adı (tek başına baş harf "A." sorun DEĞİL), telefon, adres, e-posta, bağlantı, aşk/romantik ilişki/flört, ağır kişisel/sağlık/aile sırrı, ya da paylaşılınca birini utandırabilecek içerik. Belirsizsen ok=0 de. Ayrıca sıkıcı/anlamsız/bağlamsız ("tamam", "ok", "nerdesin") metinler paylaşılabilir değildir (ok=0).
Her ok=1 metin için "k" ile ne kadar komik/akılda kalıcı olduğunu 1-5 arası puanla.
Yalnızca şu JSON'u döndür: {"sonuc":[{"id":0,"ok":1,"k":3}, ...]} (her id için tam bir öğe).`;

// items: [{id, tur, metin}] → Map(id → {ok, k}). Cevap bozuksa null (çağıran hiçbir şey kullanmaz).
export async function llmCheck(items, { chatFn = chat } = {}) {
  if (!items.length) return new Map();
  const body = items.map((i) => `${i.id}. [${i.tur}] ${i.metin.replace(/\s+/g, " ")}`).join("\n");
  const out = await chatFn({ system: CHECK_SYSTEM, messages: [{ role: "user", content: body }] }, { max_tokens: 20000, temperature: 0, json: true });
  try {
    const j = JSON.parse((out.reply ?? "").match(/\{[\s\S]*\}/)?.[0] ?? "");
    const m = new Map();
    for (const r of j.sonuc ?? []) m.set(Number(r.id), { ok: Number(r.ok) === 1, k: Number(r.k) || 0 });
    return m.size ? m : null;
  } catch { return null; }
}

const STOP = new Set("ama fakat çünkü gibi için daha çok kadar sonra önce şimdi bence bile yani işte nasıl neden hala zaten bunu şunu onu bana sana ona benim senin bizim değil tamam evet hayır belki hemen artık sadece bütün böyle öyle bence olur olmaz oldu olmuş yapıyorum yaptım yapıyor gidiyorum geliyorum gittim geldim bakıyorum bakalım olarak ederim ediyorum burada orada şuan simdi".split(" ").map(norm));

// Dönemin kelimesi adayları: sık geçen, temiz, ad olmayan kelimeler
export function wordCandidates(texts, toks, max = 8) {
  const nameSet = new Set(toks.map(norm));
  const freq = new Map();
  for (const t of texts) for (const w of tokens(t)) {
    if (w.length < 5 || w.length > 14 || STOP.has(w) || nameSet.has(w)) continue;
    freq.set(w, (freq.get(w) ?? 0) + 1);
  }
  return [...freq].filter(([w, c]) => c >= 3 && !profanity(w)).sort((a, b) => b[1] - a[1]).slice(0, max).map(([w, c]) => ({ metin: w, sayi: c }));
}

const spreadN = (arr, n) => (arr.length <= n ? arr : Array.from({ length: n }, (_, i) => arr[Math.floor((i * arr.length) / n)]));
const day = (it) => (it.timestamp ?? "").slice(5, 10);

// Alıntılar: ilk mesaj, son mesaj, post-credit, dönemin kelimesi, plot twist (hikâyedeki cümle).
// Sıra: yerel eleme → (adlar baş harfe) → LLM kontrolü → yalnızca temizler.
export async function buildCredits(g, names, plotTwist, { chatFn = chat } = {}) {
  const toks = nameTokens(names);
  const own = [...(g.dm ?? []), ...(g.claude ?? [])].filter((it) => it.text && it.timestamp).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const usable = [], seen = new Set();
  let elenen = 0;
  for (const it of own) {
    const text = initials(it.text.replace(/\s+/g, " ").trim(), toks);
    if (text.length < 12 || text.length > 140) continue;
    if (!localFilter(text).ok) { elenen++; continue; }
    if (seen.has(text)) continue;
    seen.add(text);
    usable.push({ metin: text, gun: day(it) });
  }
  const firstN = usable.slice(0, 6), lastN = usable.slice(-6);
  const pool = spreadN(usable.filter((u) => u.metin.length >= 15 && u.metin.length <= 120), 40);
  const words = wordCandidates(own.map((it) => it.text), toks);
  const twist = plotTwist && localFilter(plotTwist).ok ? initials(plotTwist, toks) : null;

  const items = []; let id = 0;
  const add = (tur, metin, ref) => { items.push({ id, tur, metin, ref }); return id++; };
  const idFirst = firstN.map((u) => add("ilk", u.metin, u)), idLast = lastN.map((u) => add("son", u.metin, u));
  const idPool = pool.map((u) => add("alinti", u.metin, u)), idWord = words.map((w) => add("kelime", w.metin, w));
  const idTwist = twist ? add("hikaye", twist, null) : null;
  const res = await llmCheck(items, { chatFn });
  const empty = { ilk_mesaj: null, son_mesaj: null, post_credit: null, donemin_kelimesi: null, plot_twist: null, rapor: { yerel_elenen: elenen, llm: res ? "ok" : "kontrol-basarisiz-hicbiri-kullanilmadi" } };
  if (!res) return empty;
  const okOf = (i) => res.get(i)?.ok === true;
  const pick = (ids, fromEnd = false) => { const l = fromEnd ? [...ids].reverse() : ids; const i = l.find(okOf); return i == null ? null : items[i].ref; };
  const ilk = pick(idFirst), son = pick(idLast, true);
  const used = new Set([ilk?.metin, son?.metin]);
  const best = (ids) => ids.filter((i) => okOf(i) && !used.has(items[i].metin)).sort((a, b) => (res.get(b).k - res.get(a).k))[0];
  const pc = best(idPool), kw = best(idWord);
  return {
    ilk_mesaj: ilk ? { metin: ilk.metin, gun: ilk.gun } : null,
    son_mesaj: son && son.metin !== ilk?.metin ? { metin: son.metin, gun: son.gun } : null,
    post_credit: pc != null && res.get(pc).k >= 3 ? { metin: items[pc].metin, gun: items[pc].ref.gun } : null,
    donemin_kelimesi: kw != null ? { metin: items[kw].metin, sayi: items[kw].ref.sayi } : null,
    plot_twist: idTwist != null && okOf(idTwist) ? twist : null,
    rapor: { yerel_elenen: elenen, aday: items.length, llm: "ok" },
  };
}
