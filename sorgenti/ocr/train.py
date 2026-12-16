"""Addestramento della rete delle cifre (MNIST + stile italiano).

Rispetto alla prima versione:
- 11 uscite: le cifre 0-9 e la classe 10 "non è una cifra" (due cifre attaccate,
  pezzi di cifra). In lettura abbassa la probabilità delle suddivisioni sbagliate.
- ogni esempio passa per la stessa normalizzazione di to28() in dp-core.js
  (ritaglio, lato lungo a 20 px, centratura sul baricentro);
- cifre con un pezzetto della vicina attaccato, come capita dopo una divisione imperfetta.

Uso: python3 ocr/train.py   (scarica MNIST in ocr/mnist se manca; scrive ocr/weights.json)
"""
import gzip, json, base64, os, urllib.request
import numpy as np, torch, torch.nn as nn, torch.nn.functional as F

torch.manual_seed(0)
np.random.seed(0)
torch.set_num_threads(max(1, os.cpu_count() or 1))
HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(HERE, "mnist") + os.sep
FILES = ["train-images-idx3-ubyte.gz", "train-labels-idx1-ubyte.gz", "t10k-images-idx3-ubyte.gz", "t10k-labels-idx1-ubyte.gz"]
os.makedirs(D, exist_ok=True)
for f in FILES:
    if not os.path.exists(D + f):
        urllib.request.urlretrieve("https://raw.githubusercontent.com/fgnt/mnist/master/" + f, D + f)


def imgs(f):
    with gzip.open(D + f) as g:
        return np.frombuffer(g.read(), np.uint8, offset=16).reshape(-1, 28, 28)


def labs(f):
    with gzip.open(D + f) as g:
        return np.frombuffer(g.read(), np.uint8, offset=8)


Xtr = torch.tensor(imgs(FILES[0]) / 255.0, dtype=torch.float32).unsqueeze(1)
ytr = torch.tensor(labs(FILES[1]), dtype=torch.long)
Xte = torch.tensor(imgs(FILES[2]) / 255.0, dtype=torch.float32).unsqueeze(1)
yte = torch.tensor(labs(FILES[3]), dtype=torch.long)
NOT_DIGIT = 10

# cifre manoscritte reali (facoltative): EXTRA=file1.json,file2.json, ciascuno [{d, img: 784 valori 0-255}],
# già normalizzate come to28(). Ripetute EXTRA_REP volte per pesare di più rispetto a MNIST.
# Questi file non stanno nel repository (vengono da fogli veri).
EXTRA = [f for f in os.environ.get("EXTRA", "").split(",") if f]
if EXTRA:
    ex = [x for f in EXTRA for x in json.load(open(f)) if sum(v > 100 for v in x["img"]) >= 25]
    rep = int(os.environ.get("EXTRA_REP", 20))
    Xr = torch.tensor(np.array([x["img"] for x in ex], np.float32).reshape(-1, 1, 28, 28) / 255.0)
    yr = torch.tensor([x["d"] for x in ex], dtype=torch.long)
    Xtr = torch.cat([Xtr] + [Xr] * rep); ytr = torch.cat([ytr] + [yr] * rep)
    print("cifre reali:", len(ex), "x", rep, flush=True)


class Net(nn.Module):
    def __init__(s):
        super().__init__()
        s.c1 = nn.Conv2d(1, 16, 3, padding=1)
        s.c2 = nn.Conv2d(16, 32, 3, padding=1)
        s.c3 = nn.Conv2d(32, 48, 3, padding=1)
        s.f1 = nn.Linear(48 * 3 * 3, 96)
        s.f2 = nn.Linear(96, 11)

    def forward(s, x):
        x = F.max_pool2d(F.relu(s.c1(x)), 2)   # 14
        x = F.max_pool2d(F.relu(s.c2(x)), 2)   # 7
        x = F.max_pool2d(F.relu(s.c3(x)), 2)   # 3
        x = x.flatten(1)
        return s.f2(F.dropout(F.relu(s.f1(x)), 0.3, s.training))


def stile_italiano(x, y):
    # 7 tagliato e 1 con lungo trattino d'attacco, come si scrive in Italia
    x = x.clone()
    for i in range(x.shape[0]):
        if y[i] == 7 and torch.rand(1) < 0.6:
            img = x[i, 0]
            ys, xs = torch.nonzero(img > 0.5, as_tuple=True)
            if len(ys) < 10: continue
            ymid = int((ys.min() + ys.max()) / 2) + int(torch.randint(-2, 2, (1,)))
            row = xs[(ys - ymid).abs() <= 1]
            if len(row) == 0: continue
            cx = int(row.float().mean())
            L = int(torch.randint(3, 6, (1,)))
            img[max(0, ymid - 1):ymid + 1, max(0, cx - L):min(28, cx + L)] = 1.0
        elif y[i] == 1 and torch.rand(1) < 0.7:
            img = x[i, 0]
            ys, xs = torch.nonzero(img > 0.5, as_tuple=True)
            if len(ys) < 10: continue
            ytop = int(ys.min()); xtop = int(xs[ys <= ytop + 1].float().mean())
            L = int(torch.randint(5, 13, (1,)))
            for k in range(L):
                yy = ytop + int(k * 0.9); xx = xtop - k
                if 0 <= yy < 27 and 0 <= xx < 27: img[yy:yy + 2, xx:xx + 2] = 1.0
    return x


def deform(x):
    """Deformazione casuale su tela 56x56 (rotazione, inclinazione, proporzioni, spessore)."""
    n = x.shape[0]
    x = F.pad(x, (14, 14, 14, 14))
    ang = (torch.rand(n) - 0.5) * 0.45
    sh = (torch.rand(n) - 0.5) * 0.7
    sc = 1 + (torch.rand(n) - 0.5) * 0.2
    sx = sc * (1 + (torch.rand(n) - 0.5) * 0.5)
    cos, sin = torch.cos(ang), torch.sin(ang)
    theta = torch.zeros(n, 2, 3)
    theta[:, 0, 0] = cos / sx
    theta[:, 0, 1] = (-sin + sh) / sx
    theta[:, 1, 0] = sin / sc
    theta[:, 1, 1] = cos / sc
    g = F.affine_grid(theta, x.shape, align_corners=False)
    x = F.grid_sample(x, g, align_corners=False)
    r = torch.rand(n).view(-1, 1, 1, 1)
    thick = F.max_pool2d(x, 3, 1, 1)
    thin = -F.max_pool2d(-x, 3, 1, 1)
    x = torch.where(r < 0.25, thick, torch.where(r > 0.8, 0.5 * x + 0.5 * thin, x))
    return x.clamp(0, 1)


def to28(canvas):
    """Come to28() in dp-core.js: ritaglio, lato lungo 20 px, centratura sul baricentro."""
    m = canvas > 0.15
    ys, xs = np.nonzero(m)
    if len(ys) < 3:
        return None
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    src = canvas[y0:y1, x0:x1]
    bh, bw = src.shape
    sc = 20.0 / max(bw, bh)
    nw, nh = max(1, round(bw * sc)), max(1, round(bh * sc))
    t = torch.tensor(src, dtype=torch.float32)[None, None]
    avg = F.adaptive_avg_pool2d(t, (nh, nw)) if (nh <= bh and nw <= bw) else F.interpolate(t, (nh, nw), mode="bilinear", align_corners=False)
    mx = F.adaptive_max_pool2d(t, (nh, nw)) if (nh <= bh and nw <= bw) else avg
    small = (0.5 * avg + 0.5 * mx)[0, 0].numpy()
    small = np.minimum(1, small / max(0.05, small.max()) * 1.15)  # in lettura dp-core.js alza anche il contrasto
    if (small > 0.4).mean() < 0.32:
        p = np.pad(small, 1)
        cand = [p[1:-1, 1:-1]]
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx or dy:
                    f = 0.7 if (dx and dy) else 0.9
                    cand.append(p[1 + dy:1 + dy + nh, 1 + dx:1 + dx + nw] * f)
        small = np.max(cand, 0)
    st = small.sum()
    if st <= 0:
        return None
    yy, xx = np.mgrid[0:nh, 0:nw]
    ox = int(round(14 - (xx * small).sum() / st - 0.5)); oy = int(round(14 - (yy * small).sum() / st - 0.5))
    out = np.zeros((28, 28), np.float32)
    ys0, xs0 = max(0, -oy), max(0, -ox)
    ys1, xs1 = min(nh, 28 - oy), min(nw, 28 - ox)
    if ys1 > ys0 and xs1 > xs0:
        out[oy + ys0:oy + ys1, ox + xs0:ox + xs1] = small[ys0:ys1, xs0:xs1]
    return out


def cols(img):
    c = np.nonzero(img.max(0) > 0.15)[0]
    return (c.min(), c.max() + 1) if len(c) else (0, 0)


def make_epoch(X, y, n_frag=0.12, n_pair=0.14, n_nb=0.2):
    """Esempi di un'epoca: cifre deformate + 'non cifre' (coppie attaccate, pezzi)."""
    n = X.shape[0]
    dig = deform(stile_italiano(X, y))[:, 0].numpy()
    out, lab = [], []
    rnd = np.random.rand
    for i in range(n):
        a = dig[i]
        r = rnd()
        if r < n_pair:
            # due cifre attaccate o sovrapposte: non è una cifra
            b = dig[np.random.randint(n)]
            a0, a1 = cols(a); b0, b1 = cols(b)
            if a1 - a0 < 4 or b1 - b0 < 4: continue
            gap = int(round((np.random.rand() * 0.35 - 0.3) * (b1 - b0)))
            off = a1 + gap - b0
            W = 56 + max(0, off) + 56
            cv = np.zeros((56, W), np.float32)
            cv[:, :56] = a
            dy = np.random.randint(-3, 4)
            bb = np.roll(b, dy, 0)
            cv[:, off:off + 56] = np.maximum(cv[:, off:off + 56], bb)
            img = to28(cv); l = NOT_DIGIT
        elif r < n_pair + n_frag and y[i] != 1:
            # pezzo di cifra (sinistra o destra): non è una cifra
            a0, a1 = cols(a)
            w = a1 - a0
            if w < 8: continue
            f = 0.25 + 0.3 * rnd()
            cut = a0 + int(w * f) if rnd() < 0.5 else a1 - int(w * f)
            cv = a.copy()
            if cut - a0 < (a1 - a0) / 2: cv[:, cut:] = 0
            else: cv[:, :cut] = 0
            # un pezzo stretto e alto sembra un 1: troppo ambiguo, si salta
            k0, k1 = cols(cv); rr = np.nonzero(cv.max(1) > 0.15)[0]
            if len(rr) == 0 or (k1 - k0) < 0.45 * (rr.max() - rr.min() + 1): continue
            img = to28(cv); l = NOT_DIGIT
        elif r < n_pair + n_frag + n_nb:
            # cifra con un pezzetto della vicina attaccato: resta la cifra
            b = dig[np.random.randint(n)]
            a0, a1 = cols(a); b0, b1 = cols(b)
            if a1 - a0 < 4 or b1 - b0 < 6: img = to28(a); l = int(y[i])
            else:
                k = max(1, int((b1 - b0) * (0.08 + 0.12 * rnd())))
                cv = np.zeros((56, 64), np.float32); cv[:, 4:60] = a
                if rnd() < 0.5:
                    piece = b[:, b1 - k:b1]; x = 4 + a0 - k + np.random.randint(0, 2)
                else:
                    piece = b[:, b0:b0 + k]; x = 4 + a1 - np.random.randint(0, 2)
                x = max(0, min(64 - k, x))
                cv[:, x:x + k] = np.maximum(cv[:, x:x + k], piece)
                img = to28(cv); l = int(y[i])
        else:
            img = to28(a); l = int(y[i])
        if img is None: continue
        out.append(img); lab.append(l)
    return torch.tensor(np.stack(out)).unsqueeze(1), torch.tensor(lab, dtype=torch.long)


if __name__ == "__main__":
    EPOCHS = int(os.environ.get("EPOCHS", 12))
    Xv, yv = make_epoch(Xte, yte)
    net = Net()
    opt = torch.optim.Adam(net.parameters(), 2e-3, weight_decay=1e-5)
    steps = EPOCHS * (int(Xtr.shape[0] * 1.0) // 128 + 1)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=steps + 50)
    for ep in range(EPOCHS):
        Xe, ye = make_epoch(Xtr, ytr)
        net.train()
        perm = torch.randperm(Xe.shape[0])
        for i in range(0, Xe.shape[0], 128):
            idx = perm[i:i + 128]
            loss = F.cross_entropy(net(Xe[idx]), ye[idx], label_smoothing=0.05)
            opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        net.eval()
        with torch.no_grad():
            pv = net(Xv).argmax(1)
            acc = (pv == yv).float().mean().item()
            dm = yv < 10
            accd = (pv[dm] == yv[dm]).float().mean().item()
            rej = (pv[~dm] == 10).float().mean().item()
        print(ep, round(loss.item(), 3), "val", round(acc, 4), "cifre", round(accd, 4), "non-cifre riconosciute", round(rej, 4), flush=True)

    OUT = os.environ.get("OUT", HERE)
    torch.save(net.state_dict(), os.path.join(OUT, "net.pt"))
    out = {}
    for k, v in net.state_dict().items():
        a = v.detach().numpy().astype(np.float16)
        out[k] = {"shape": list(a.shape), "b64": base64.b64encode(a.tobytes()).decode()}
    json.dump(out, open(os.path.join(OUT, "weights.json"), "w"))
    print("salvato")
