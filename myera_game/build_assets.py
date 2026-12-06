# Klasördeki görsel/videolardan oyun varlıklarını üretir -> assets/
#   python build_assets.py
# Karakter: sahne 1'den kesilir (koyu dış çizgi sınır alınır; kılıç parlaması yarı saydam kalır).
# Arka planlar: içine çizilmiş karakter, aynı sahnenin yanındaki bir parçasıyla örtülür.
# Düşmanlar: sahnelerdeki nesnelerden kesilir (sunucu, sis anahtarı, buz anahtarı, ekran).
import os, shutil
from collections import deque
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "assets")
os.makedirs(OUT, exist_ok=True)

IMG = ["WhatsApp Image 2026-12-06 at 15.05.57.jpeg",       # A salon
       "WhatsApp Image 2026-12-06 at 15.05.57 (1).jpeg",   # B sunucu
       "WhatsApp Image 2026-12-06 at 15.05.57 (2).jpeg",   # C orman
       "WhatsApp Image 2026-12-06 at 15.05.57 (3).jpeg",   # D buz köprü
       "WhatsApp Image 2026-12-06 at 15.05.57 (4).jpeg",   # E çalışma odası
       "WhatsApp Image 2026-12-06 at 15.05.57 (5).jpeg"]   # F gün doğumu
VID = {"1-2": "WhatsApp Video 2026-12-06 at 15.05.57.mp4",
       "2-3": "WhatsApp Video 2026-12-06 at 15.05.57 (1).mp4",
       "3-4": "WhatsApp Video 2026-12-06 at 15.05.59 (2).mp4",   # orman -> buz
       "4-5": "WhatsApp Video 2026-12-06 at 15.05.59 (1).mp4",   # buz -> oda
       "5-6": "WhatsApp Video 2026-12-06 at 15.05.59.mp4"}       # oda -> gün doğumu

img = [np.array(Image.open(os.path.join(HERE, f)).convert("RGB")) for f in IMG]


def trim(im):
    return im.crop(im.getchannel("A").getbbox())


def patch(a, box, dx):
    """box bölgesini aynı resmin dx kaydırılmış parçasıyla örter."""
    x0, y0, x1, y1 = box
    src = a[y0:y1, x0 + dx:x1 + dx].astype(float)
    dst = a[y0:y1, x0:x1].astype(float)
    h, w = y1 - y0, x1 - x0
    f = 24  # kenarlarda yumuşak geçiş
    ry = np.clip(np.minimum(np.arange(h), np.arange(h)[::-1]) / f, 0, 1)
    rx = np.clip(np.minimum(np.arange(w), np.arange(w)[::-1]) / f, 0, 1)
    m = np.minimum(ry[:, None], rx[None, :])[..., None]
    a[y0:y1, x0:x1] = (src * m + dst * (1 - m)).astype(np.uint8)


def dil(m):
    r = m.copy()
    r[1:] |= m[:-1]; r[:-1] |= m[1:]; r[:, 1:] |= m[:, :-1]; r[:, :-1] |= m[:, 1:]
    return r


def flood(passable):
    h, w = passable.shape
    seen = np.zeros((h, w), bool)
    q = deque([(y, x) for y in range(h) for x in (0, w - 1)] + [(y, x) for x in range(w) for y in (0, h - 1)])
    while q:
        y, x = q.popleft()
        if y < 0 or x < 0 or y >= h or x >= w or seen[y, x] or not passable[y, x]:
            continue
        seen[y, x] = True
        q.extend(((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)))
    return seen


def drop_small(fg, min_px=120):
    h, w = fg.shape
    lab = np.zeros((h, w), int); n = 0; keep = []
    for sy in range(h):
        for sx in range(w):
            if fg[sy, sx] and not lab[sy, sx]:
                n += 1; q = deque([(sy, sx)]); lab[sy, sx] = n; s = 0
                while q:
                    y, x = q.popleft(); s += 1
                    for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                        if 0 <= yy < h and 0 <= xx < w and fg[yy, xx] and not lab[yy, xx]:
                            lab[yy, xx] = n; q.append((yy, xx))
                if s > min_px:
                    keep.append(n)
    return np.isin(lab, keep)


# --- karakter (sahne A) ---
# Piksel-art karakterin her yeri koyu dış çizgiyle çevrili: kenardan başlayan dolgu
# koyu çizgide durur, böylece açık renkli kılıç ve pelerin içi silinmez.
c = img[0][488:672, 545:760].astype(int)
h, w, _ = c.shape
lum = c @ np.array([0.299, 0.587, 0.114])
dark = lum < 95
fg = ~flood(~dil(dark))
# gövde + anahtar parlamanın içinde kalıyor: kar/parlama olmayan pikselleri geri al
glow = ((c[..., 2] - c[..., 1]) < 22) & (lum > 135)
body = np.zeros((h, w), bool); body[76:140, 90:210] = True
fg |= body & ~glow
for _ in range(2):  # genişletmenin bıraktığı açık kenar halkasını sök
    fg &= ~(dil(~fg) & ~dark & (lum > 120))
fg = drop_small(fg)
alpha = np.where(fg, 255, 0).astype(np.uint8)
# kılıç (anahtar): kar silinir, camgöbeği parlama yarı saydam kalır, kenara doğru söner
kb = (slice(92, 128), slice(128, 210))
kc = c[kb]; kr, kg, kbl = kc[..., 0], kc[..., 1], kc[..., 2]
ka = np.full(kr.shape, 255, np.uint8)
ka[(kr < 175) & (kg > 200) & (np.abs(kbl - kg) < 22)] = 110
ka[(kr > 165) & (kg < 236) & ((kbl - kg) < 15)] = 0
yy, xx = np.mgrid[0:kc.shape[0], 0:kc.shape[1]]
soft = (np.clip(np.minimum.reduce([yy, kc.shape[0] - 1 - yy, xx, kc.shape[1] - 1 - xx]) / 6.0, 0, 1) * 255).astype(np.uint8)
ka = np.where(ka < 255, np.minimum(ka, soft), ka)
alpha[kb] = np.maximum(alpha[kb], ka)
trim(Image.fromarray(np.dstack([c.astype(np.uint8), alpha]), "RGBA")).save(os.path.join(OUT, "hero.png"))

# --- düşmanlar ---
# B'deki sunucu: A ile B aynı ön plana sahip, fark maskesi temiz bir sprite verir
bx = (740, 400, 1032, 596)
b = img[1][bx[1]:bx[3], bx[0]:bx[2]].astype(int)
a_ = img[0][bx[1]:bx[3], bx[0]:bx[2]].astype(int)
mask = (np.abs(b - a_).sum(-1) > 60)
alpha = np.where(mask, 255, 0).astype(np.uint8)
trim(Image.fromarray(np.dstack([b.astype(np.uint8), alpha]), "RGBA")).save(os.path.join(OUT, "enemy-server.png"))


def border_key(rgb, tol):
    c = rgb.astype(int)
    edge = np.concatenate([c[0], c[-1], c[:, 0], c[:, -1]])
    med = np.median(edge, 0)
    d = np.abs(c - med).sum(-1)
    a = np.clip((d - tol) * 6, 0, 255).astype(np.uint8)
    return trim(Image.fromarray(np.dstack([rgb, a]), "RGBA"))


border_key(img[2][262:472, 626:774], 45).save(os.path.join(OUT, "enemy-ghostkey.png"))
border_key(img[3][398:470, 862:958], 70).save(os.path.join(OUT, "enemy-icekey.png"))
Image.fromarray(img[4][262:374, 486:614]).save(os.path.join(OUT, "enemy-screen.png"))

# --- arka planlar: içine çizilmiş karakteri/nesneyi sil ---
bgs = [i.copy() for i in img]
patch(bgs[0], (524, 466, 780, 700), -260)
patch(bgs[1], (524, 466, 780, 700), -260)
bgs[1][400:596, 740:1032] = img[0][400:596, 740:1032]          # sunucuyu sil (düşman olarak çizilecek)
patch(bgs[2], (296, 460, 548, 696), 255)
patch(bgs[2], (604, 240, 796, 494), -190)                         # sis anahtarını sil
patch(bgs[3], (556, 308, 762, 496), -210)
patch(bgs[3], (840, 376, 980, 492), 130)                         # buz anahtarını sil
patch(bgs[4], (568, 413, 767, 700), 470)
patch(bgs[5], (524, 466, 780, 700), -260)
for i, a in enumerate(bgs):
    Image.fromarray(a).save(os.path.join(OUT, f"bg-{i + 1}.jpg"), quality=90)

for k, f in VID.items():
    shutil.copyfile(os.path.join(HERE, f), os.path.join(OUT, f"gecis-{k}.mp4"))
print("ok ->", OUT)
