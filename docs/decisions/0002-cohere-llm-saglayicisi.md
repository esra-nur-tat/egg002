# ADR-0002: Harici LLM sağlayıcısı olarak Cohere

**Tarih:** 2026-12-06 · **Durum:** kabul edildi

## Bağlam

Persona kartları (`lib/persona.mjs`), dönem özetleri (`lib/recap.mjs`) ve sohbet (`POST /api/chat`) tek bir fonksiyondan, `lib/llm.mjs > chat({system, messages}, opts)`, geçiyor. Şimdiye kadar varsayılan harici sağlayıcı OpenCode Go (`glm-5.3-flash`) idi. Harici sağlayıcı olarak Cohere'ye geçmeye karar verildi.

## Karar

- `lib/llm.mjs` içine Cohere Chat API v2 (`POST https://api.cohere.com/v2/chat`) dalı eklendi. Arayüz değişmedi: çağıranlar aynı `{provider, model, reply, error}` nesnesini alır.
- Varsayılan model `command-a-plus-05-2026`: en yeni Command modeli, 128k bağlam ve 64k çıktı. Persona/özet üretimi `max_tokens: 20000` istediği için 8k çıktılı `command-a-03-2025` yetmez. `EGG2_MODEL` ile değiştirilebilir.
- `opts.json` → `response_format: {type: "json_object"}`. Yanıttaki `thinking` blokları atlanır, sadece `text` blokları birleştirilir.
- Anahtar `EGG2_API_KEY` veya `COHERE_API_KEY`. `EGG2_LLM` verilmezse, bilinen ön eki (`sk-`, `sk-ant`, `oc_sk`) olmayan bir anahtar Cohere'ye gider.
- Ollama (yerel) ve diğer sağlayıcılar yerinde kalır; geri dönüş tek satırlık `.env` değişikliği.

## Sonuçlar

- (−) ADR-0001'deki "veri cihazdan çıkmaz" ilkesi Cohere seçildiğinde geçerli değildir: dossier ve sohbet metinleri Cohere'ye gönderilir. Tam yerel mod için `EGG2_LLM=ollama`.
- (+) Tek değişiklik noktası `lib/llm.mjs`; embedding kullanılmadığı için başka göç gerekmez.
