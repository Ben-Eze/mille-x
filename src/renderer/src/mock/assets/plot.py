import json, numpy as np, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
s = json.load(open("results.json")); d = np.load("fig_data.npz")
plt.rcParams.update({"font.family": "Inter", "font.size": 13, "axes.edgecolor": "#3A424D",
    "axes.labelcolor": "#C9CED4", "xtick.color": "#9AA3AE", "ytick.color": "#9AA3AE",
    "axes.facecolor": "#12161A", "figure.facecolor": "#12161A", "text.color": "#E6E8EB"})
fig, ax = plt.subplots(1, 2, figsize=(12, 4.2), gridspec_kw={"width_ratios": [1, 1.4]})
names = list(s["valid_time_lyap"]); m = [s["valid_time_lyap"][k][0] for k in names]; e = [s["valid_time_lyap"][k][1] for k in names]
cols = ["#7D8794", "#7D8794", "#7FB8FF", "#F2A541"]
ax[0].barh(names, m, xerr=e, color=cols, ecolor="#C9CED4", capsize=4)
ax[0].invert_yaxis(); ax[0].set_xlabel("valid forecast time (Lyapunov times)")
ax[0].set_title("Forecast skill, 10 test starts", loc="left", fontsize=14)
for sp in ["top", "right"]: ax[0].spines[sp].set_visible(False); ax[1].spines[sp].set_visible(False)
t = np.arange(len(d["hid_true"])) * 0.05 * 1.68
ax[1].plot(t, d["hid_true"], color="#E6E8EB", lw=2, label="truth (hidden)")
ax[1].plot(t, d["hid_interp"], color="#7D8794", lw=1.5, ls="--", label="neighbour average")
ax[1].plot(t, d["hid_esn"], color="#F2A541", lw=1.8, label="ESN observer")
ax[1].set_xlabel("time (Lyapunov times)"); ax[1].set_ylabel("x (normalised)")
h = s["hidden_rmse_norm"]
ax[1].set_title(f"Hidden variable from half the sensors · RMSE {h['neighbour average']} → {h['ESN observer']}", loc="left", fontsize=14)
ax[1].legend(frameon=False, loc="upper right", fontsize=11, ncol=3)
fig.tight_layout(); fig.savefig("l96_results.png", dpi=110)
