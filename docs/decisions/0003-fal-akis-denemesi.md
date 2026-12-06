# ADR-0003: Akış denemesi için fal.ai (görsel ve klip üretimi)

**Tarih:** 2026-12-06 · **Durum:** deneme

## Bağlam

Altı aylık dönemler ayrı bloklar yerine hayali bir hikâyenin bölümleri olarak, bir akış içinde gösterilecek. İlk deneme tek dönem için (ör. 2026H1): 6 aylık anahtar kare ve ardışık kareler arası kısa klipler. Üretim fal.ai ile yapılır.

## Karar

- `lib/flow.mjs` + `scripts/flow-trial.mjs`. Dönem özetinden (`lib/recap.mjs`) LLM ile hikâye bölümü yazılır, sonra kareler (`google/nano-banana-2.1` ve `/edit`) ve klipler (`fal-ai/kling-video/v3/pro/image-to-video`, başlangıç + bitiş karesi) üretilir.
- **Gerçeklik seviyesi "Orta":** dünya hayalidir, görevler/uğraşlar/nesneler ve müziğin havası gerçek dönemden gelir. Kişi adı, kurum ve yer adı, marka, şarkı/sanatçı adı ve mesaj alıntısı fal.ai'ye gitmez. Bu kurallar LLM istemindedir ve `my-data/_flow/<dönem>/fal-istemleri.txt` içinde gidecek tam metin görülebilir.
- **İki adım:** `flow-trial.mjs <dönem>` yalnızca hikâye ve istemleri üretir (fal.ai'ye hiçbir şey gitmez). `--go` onaydan sonra üretir.
- Görseller `sync_mode: true` ile istenir (fal.ai istek geçmişine kaydedilmez). Referans fotoğraf yalnızca `--photo` ile ve yalnızca ilk kare için gönderilir.
- Çıktı `my-data/_flow/` altında kalır (git'e girmez). Yerel izleyici (`index.html`) kareleri 320x180'e indirip büyüterek piksel görünümünü sabitler.

## Sonuçlar

- (−) ADR-0001'deki "veri cihazdan çıkmaz" ilkesi bu özellik kullanıldığında fal.ai için de geçerli değildir: hayali sahne metinleri ve üretilen kareler fal.ai'ye gider. Kullanım opt-in'dir.
- (−) Fiyatlar üçüncü taraf kaynaklardan tahmindir. Tek dönem denemesi ≈ $2.
- (?) fal.ai'nin girdi/çıktı saklama koşulları ve piksel stilinin video modelinde korunması doğrulanmadı.
