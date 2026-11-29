"""Lorenz-96 testbed: forecasting and sparse-sensor reconstruction.

Compares persistence, a global linear map, a local quadratic model and a
local echo state network (ESN, Pathak et al. 2018)
on the 40-variable Lorenz-96 system (F = 8), then repeats the ESN with
only every other variable observed (a toy version of sparse stations).
"""
import json
import numpy as np

np.seterr(over="ignore", invalid="ignore")   # the local quadratic model blows up once it loses track

rng = np.random.default_rng(0)
N, F, DT, STEP = 40, 8.0, 0.01, 5          # sample every 0.05 time units
LYAP = 1.68                                 # leading Lyapunov exponent, N=40, F=8


def l96(x):
    return (np.roll(x, -1) - np.roll(x, 2)) * np.roll(x, 1) - x + F


def rk4(x):
    k1 = l96(x); k2 = l96(x + DT / 2 * k1)
    k3 = l96(x + DT / 2 * k2); k4 = l96(x + DT * k3)
    return x + DT / 6 * (k1 + 2 * k2 + 2 * k3 + k4)


def simulate(n):
    x = F * np.ones(N); x[0] += 0.01
    for _ in range(2000):                   # spin-up onto the attractor
        x = rk4(x)
    out = np.empty((n, N))
    for i in range(n):
        for _ in range(STEP):
            x = rk4(x)
        out[i] = x
    return out


data = simulate(26000)
mu, sd = data.mean(), data.std()
z = (data - mu) / sd
train, test = z[:20000], z[20000:]
dt_s = DT * STEP


def valid_time(pred, true, thresh=0.5):
    err = np.sqrt(((pred - true) ** 2).mean(1))
    bad = np.where(err > thresh)[0]
    steps = bad[0] if len(bad) else len(err)
    return steps * dt_s * LYAP             # in Lyapunov times


def patches(Z, offs):
    """Stack neighbourhood patches: (T, N, len(offs))."""
    return np.stack([np.roll(Z, -o, axis=1) for o in offs], -1)


def quad(P):
    """Local features: patch values, pairwise products, bias."""
    i, j = np.triu_indices(P.shape[-1])
    return np.concatenate([P, P[..., i] * P[..., j], np.ones(P.shape[:-1] + (1,))], -1)


class LocalESN:
    """One small reservoir per grid point, weights shared across points (Pathak et al. 2018)."""
    def __init__(self, n_in, n_res=400, rho=0.9, sigma=0.3, deg=3, beta=1e-5):
        W = np.zeros((n_res, n_res))
        for k in range(n_res):
            W[k, rng.choice(n_res, deg, replace=False)] = rng.uniform(-1, 1, deg)
        self.W = W * rho / np.max(np.abs(np.linalg.eigvals(W)))
        self.W_in = rng.uniform(-sigma, sigma, (n_res, n_in))
        self.beta = beta

    def step(self, r, p):                    # r: (N, n_res), p: (N, n_in)
        return np.tanh(r @ self.W.T + p @ self.W_in.T)

    @staticmethod
    def feats(r, p):
        r2 = r.copy(); r2[:, 1::2] **= 2
        return np.concatenate([r2, p], -1)

    def fit(self, X, Y):
        self.W_out = np.linalg.solve(X.T @ X + self.beta * np.eye(X.shape[1]), X.T @ Y)


OFF = [-2, -1, 0, 1]
H = 400
results = {"persistence": [], "linear (global)": [], "quadratic (local)": [], "ESN (local)": []}

# global linear map
A = np.linalg.lstsq(train[:-1], train[1:], rcond=None)[0]
# local quadratic increment model, shared across the 40 points
Pq = quad(patches(train[:-1], OFF)); Pq = Pq.reshape(-1, Pq.shape[-1])
dq = (train[1:] - train[:-1]).reshape(-1)
wq = np.linalg.lstsq(Pq, dq, rcond=None)[0]
# local ESN, trained on a subsample of time to keep it quick
esn = LocalESN(len(OFF))
r = np.zeros((N, 400)); X, Y = [], []
for t in range(6000):
    p = patches(train[t:t + 1], OFF)[0]
    r = esn.step(r, p)
    if t > 200:
        X.append(esn.feats(r, p)); Y.append(train[t + 1] - train[t])
esn.fit(np.concatenate(X), np.concatenate(Y))

for s in range(500, 5800, 530):
    true = test[s:s + H]
    results["persistence"].append(valid_time(np.repeat(true[:1], H, 0), true))
    x, out = true[0], []
    for _ in range(H - 1):
        x = x @ A; out.append(x)
    results["linear (global)"].append(valid_time(np.array(out), true[1:]))
    x, out = true[0], []
    for _ in range(H - 1):
        x = x + quad(patches(x[None], OFF)[0]) @ wq; out.append(x)
    results["quadratic (local)"].append(valid_time(np.array(out), true[1:]))
    r = np.zeros((N, 400))
    for t in range(s - 200, s + 1):                     # warm up on true data
        p = patches(test[t:t + 1], OFF)[0]; r = esn.step(r, p)
    x, out = test[s], []
    for _ in range(H - 1):
        x = x + esn.feats(r, p) @ esn.W_out; out.append(x)
        p = patches(x[None], OFF)[0]; r = esn.step(r, p)
    results["ESN (local)"].append(valid_time(np.array(out), true[1:]))

# --- Sparse sensors: only even-indexed variables observed ------------------
hid = np.arange(1, N, 2)
OBS_OFF = [-3, -1, 1, 3]                    # observed neighbours of a hidden point
obsv = LocalESN(len(OBS_OFF), sigma=0.5)
def observe(Z, fit=False):
    r = np.zeros((len(hid), 400)); X, Y = [], []
    for t in range(len(Z)):
        p = patches(Z[t:t + 1], OBS_OFF)[0][hid]
        r = obsv.step(r, p)
        X.append(obsv.feats(r, p)); Y.append(Z[t, hid])
    return np.array(X), np.array(Y)
Xo, Yo = observe(train[:6000])
obsv.fit(Xo[200:].reshape(-1, Xo.shape[-1]), Yo[200:].reshape(-1))
Xt, Yt = observe(test[:3000])
rec = Xt @ obsv.W_out
interp = 0.5 * (test[:3000, hid - 1] + test[:3000, (hid + 1) % N])
rmse = lambda a, b: float(np.sqrt(((a - b) ** 2).mean()))
summary = {
    "valid_time_lyap": {k: [round(float(np.mean(v)), 2), round(float(np.std(v)), 2)]
                        for k, v in results.items()},
    "hidden_rmse_norm": {"neighbour average": round(rmse(interp[200:], Yt[200:]), 3),
                         "ESN observer": round(rmse(rec[200:], Yt[200:]), 3)},
}
print(json.dumps(summary, indent=2))
json.dump(summary, open("results.json", "w"), indent=2)
np.savez("fig_data.npz", hid_true=Yt[1000:1300, 5], hid_esn=rec[1000:1300, 5],
         hid_interp=interp[1000:1300, 5])
