import gzip, json, base64, numpy as np, torch, torch.nn as nn, torch.nn.functional as F

torch.manual_seed(0)
import os
HERE = os.path.dirname(os.path.abspath(__file__))
D = os.path.join(HERE, "mnist") + os.sep

def imgs(f):
    with gzip.open(D + f) as g:
        return np.frombuffer(g.read(), np.uint8, offset=16).reshape(-1, 28, 28)

def labs(f):
    with gzip.open(D + f) as g:
        return np.frombuffer(g.read(), np.uint8, offset=8)

Xtr = torch.tensor(imgs("train-images-idx3-ubyte.gz") / 255.0, dtype=torch.float32).unsqueeze(1)
ytr = torch.tensor(labs("train-labels-idx1-ubyte.gz"), dtype=torch.long)
Xte = torch.tensor(imgs("t10k-images-idx3-ubyte.gz") / 255.0, dtype=torch.float32).unsqueeze(1)
yte = torch.tensor(labs("t10k-labels-idx1-ubyte.gz"), dtype=torch.long)


class Net(nn.Module):
    def __init__(s):
        super().__init__()
        s.c1 = nn.Conv2d(1, 16, 3, padding=1)
        s.c2 = nn.Conv2d(16, 32, 3, padding=1)
        s.c3 = nn.Conv2d(32, 48, 3, padding=1)
        s.f1 = nn.Linear(48 * 3 * 3, 96)
        s.f2 = nn.Linear(96, 10)

    def forward(s, x):
        x = F.max_pool2d(F.relu(s.c1(x)), 2)   # 14
        x = F.max_pool2d(F.relu(s.c2(x)), 2)   # 7
        x = F.max_pool2d(F.relu(s.c3(x)), 2)   # 3
        x = x.flatten(1)
        return s.f2(F.dropout(F.relu(s.f1(x)), 0.3, s.training))


def stile_italiano(x, y):
    # 7 tagliato e 1 con lungo trattino d'attacco, come si scrive in Italia
    x = x.clone()
    n = x.shape[0]
    for i in range(n):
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
        elif y[i] == 1 and torch.rand(1) < 0.6:
            img = x[i, 0]
            ys, xs = torch.nonzero(img > 0.5, as_tuple=True)
            if len(ys) < 10: continue
            ytop = int(ys.min()); xtop = int(xs[ys <= ytop + 1].float().mean())
            L = int(torch.randint(5, 11, (1,)))
            for k in range(L):
                yy = ytop + int(k * 0.9); xx = xtop - k
                if 0 <= yy < 27 and 0 <= xx < 27: img[yy:yy + 2, xx:xx + 2] = 1.0
    return x


def augment(x):
    n = x.shape[0]
    ang = (torch.rand(n) - 0.5) * 0.5          # +-14 gradi
    sh = (torch.rand(n) - 0.5) * 0.6           # inclinazione
    sc = 1 + (torch.rand(n) - 0.5) * 0.3
    sx = sc * (1 + (torch.rand(n) - 0.5) * 0.3)
    cos, sin = torch.cos(ang), torch.sin(ang)
    theta = torch.zeros(n, 2, 3)
    theta[:, 0, 0] = cos / sx
    theta[:, 0, 1] = (-sin + sh) / sx
    theta[:, 1, 0] = sin / sc
    theta[:, 1, 1] = cos / sc
    theta[:, :, 2] = (torch.rand(n, 2) - 0.5) * 0.15
    g = F.affine_grid(theta, x.shape, align_corners=False)
    x = F.grid_sample(x, g, align_corners=False)
    # spessore tratto variabile
    r = torch.rand(n)
    thick = F.max_pool2d(x, 3, 1, 1)
    thin = -F.max_pool2d(-x, 2, 1, 0)[:, :, :28, :28]
    thin = F.pad(thin, (0, 28 - thin.shape[3], 0, 28 - thin.shape[2]))
    x = torch.where((r < 0.3).view(-1, 1, 1, 1), thick, x)
    x = torch.where((r > 0.85).view(-1, 1, 1, 1), thin, x)
    return x.clamp(0, 1)


net = Net()
opt = torch.optim.Adam(net.parameters(), 2e-3)
sched = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=10 * (60000 // 128 + 1))
for ep in range(10):
    net.train()
    perm = torch.randperm(60000)
    for i in range(0, 60000, 128):
        idx = perm[i:i + 128]
        xb = augment(stile_italiano(Xtr[idx], ytr[idx]))
        loss = F.cross_entropy(net(xb), ytr[idx], label_smoothing=0.05)
        opt.zero_grad(); loss.backward(); opt.step(); sched.step()
    net.eval()
    with torch.no_grad():
        acc = (net(Xte).argmax(1) == yte).float().mean().item()
        acca = (net(augment(Xte)).argmax(1) == yte).float().mean().item()
    print(ep, round(loss.item(), 3), "test", round(acc, 4), "test aug", round(acca, 4), flush=True)

torch.save(net.state_dict(), os.path.join(HERE, "net.pt"))

# export: pesi float16 in base64
out = {}
for k, v in net.state_dict().items():
    a = v.detach().numpy().astype(np.float16)
    out[k] = {"shape": list(a.shape), "b64": base64.b64encode(a.tobytes()).decode()}
json.dump(out, open(os.path.join(HERE, "weights.json"), "w"))
print("salvato")
