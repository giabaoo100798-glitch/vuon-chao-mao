"""Huấn luyện bộ phân loại thanh điệu (MLP 1 lớp ẩn, thuần numpy) từ giọng người bản xứ Audio-CMN.
  python3 scripts/tone/train.py features.jsonl packages/core/src/tone-model.ts
Đánh giá chéo người nói: huấn luyện trên 'yue', đo trên 'chen' (giọng mô hình chưa từng gặp).
Mô hình xuất bản dùng cả hai giọng."""
import json, sys
import numpy as np

rng = np.random.default_rng(7)
rows = [json.loads(l) for l in open(sys.argv[1]) if l.strip()]
spk_reg = {}
for r in rows: spk_reg.setdefault(r['s'], []).append(r['reg'])
spk_reg = {k: float(np.median(v)) for k, v in spk_reg.items()}
HELD = {'chen'}

def build(rs, mode, reps=1):
    X, Y, S, N = [], [], [], []
    for r in rs:
        for _ in range(reps):
            own, sp, n = r['reg'], spk_reg[r['s']], len(r['tones'])
            mix = (sp + 2 * own) / 3 if n >= 4 else (2 * sp + own) / 3
            reg = own if mode == 'own' or (mode == 'aug' and rng.random() < .4) else mix
            if mode == 'aug': reg += rng.normal(0, .6)
            for f, t in zip(r['f'], r['tones']):
                if f is None: continue
                f = list(f)
                for k in (10, 11, 12): f[k] -= reg / 5
                X.append(f); Y.append(t - 1); S.append(r['s']); N.append(n)
    return np.array(X), np.array(Y), np.array(S), np.array(N)

def train(rs, hidden=28, epochs=60):
    X, Y, S, N = build(rs, 'aug', 3)
    mu, sd = X.mean(0), X.std(0) + 1e-6
    X = (X - mu) / sd
    w = np.ones(len(X))
    # Cân bằng giữa các thanh.
    w[N >= 5] = .35  # câu đọc nhanh: nhãn kém chắc chắn hơn
    cnt = np.bincount(Y, minlength=5); w *= (len(Y) / (5 * np.maximum(cnt, 1)))[Y] ** .5; w /= w.mean()
    P = [rng.normal(0, .15, (X.shape[1], hidden)), np.zeros(hidden), rng.normal(0, .15, (hidden, 5)), np.zeros(5)]
    m = [0 * p for p in P]; v = [0 * p for p in P]; step = 0
    for ep in range(epochs):
        lr = 4e-3 * (0.5 + 0.5 * np.cos(np.pi * ep / epochs)) + 1e-5
        for b in np.array_split(rng.permutation(len(X)), len(X) // 128):
            x, y, ww = X[b] + rng.normal(0, .05, (len(b), X.shape[1])), Y[b], w[b]
            h = np.tanh(x @ P[0] + P[1]); z = h @ P[2] + P[3]
            p = np.exp(z - z.max(1, keepdims=True)); p /= p.sum(1, keepdims=True)
            tgt = np.full_like(p, .01); tgt[np.arange(len(y)), y] = .96
            g = (p - tgt) * ww[:, None] / len(b); gh = (g @ P[2].T) * (1 - h * h)
            G = [x.T @ gh + 2e-4 * P[0], gh.sum(0), h.T @ g + 2e-4 * P[2], g.sum(0)]; step += 1
            for i in range(4):
                m[i] = .9 * m[i] + .1 * G[i]; v[i] = .999 * v[i] + .001 * G[i] ** 2
                P[i] -= lr * m[i] / (1 - .9 ** step) / (np.sqrt(v[i] / (1 - .999 ** step)) + 1e-8)
    return mu, sd, P

def predict(M, X):
    mu, sd, P = M
    z = np.tanh((X - mu) / sd @ P[0] + P[1]) @ P[2] + P[3]
    return z.argmax(1)

def report(M, rs, name):
    for mode in ('own', 'mix'):
        X, Y, S, N = build(rs, mode)
        y = predict(M, X)
        per = ' '.join(f'T{t+1}={np.mean(y[Y==t]==t):.2f}' for t in range(5) if (Y == t).any())
        by = ' '.join(f'{n}âm={np.mean(y[N==n]==Y[N==n]):.2f}' for n in range(1, 5) if (N == n).any())
        print(f'{name:22s} register={mode}  đúng={np.mean(y==Y):.3f} (n={len(Y)})  {per} | {by}')

is_sent = lambda r: r['s'].startswith('câu:')
texts = sorted({r['t'] for r in rows if is_sent(r)}); held_texts = set(texts[::4])
held = [r for r in rows if r['s'] in HELD]
held_s = [r for r in rows if is_sent(r) and r['t'] in held_texts]
tr_w = [r for r in rows if r['s'] not in HELD and not is_sent(r)]
tr_s = [r for r in rows if r['s'] not in HELD and not (is_sent(r) and r['t'] in held_texts)]
Mw = train(tr_w)
report(Mw, tr_w, 'từ: huấn luyện')
report(Mw, held, 'từ: người nói mới')
Ms = train(tr_s) if held_s else Mw
if held_s: report(Ms, held_s, 'câu dài: câu mới')

def gate(M, rs, name, lo, hi):
    """Tỉ lệ báo lỗi oan trên giọng chuẩn, và tỉ lệ bắt được lỗi khi thanh mong đợi bị tráo."""
    X, Y, S, N = build(rs, 'mix'); mu, sd, P = M
    z = np.tanh((X - mu) / sd @ P[0] + P[1]) @ P[2] + P[3]; p = np.exp(z - z.max(1, keepdims=True)); p /= p.sum(1, keepdims=True)
    flag = lambda want: (p[np.arange(len(want)), want] < lo) & (p.max(1) > hi) & (want < 4)
    k = Y < 4; wrong = (Y + rng.integers(1, 4, len(Y))) % 4
    print(f'{name}: ngưỡng p<{lo} & top>{hi}: báo oan={flag(Y)[k].mean():.3f}  bắt lỗi={flag(wrong)[k].mean():.3f}')
for lo, hi in ((.3, .5), (.2, .5), (.12, .6), (.08, .7)):
    gate(Mw, held, 'từ ', lo, hi)
    if held_s: gate(Ms, held_s, 'câu', lo, hi)
# Mô hình xuất bản: dùng toàn bộ dữ liệu.
f = lambda a: json.dumps(np.round(a, 4).tolist(), separators=(',', ':'))
def emit(name, M):
    mu, sd, P = M
    return (f'export const {name}: ToneModel = {{\n  mean: {f(mu)},\n  std: {f(sd)},\n  w1: {f(P[0])},\n  b1: {f(P[1])},\n  w2: {f(P[2])},\n  b2: {f(P[3])},\n}}\n')
open(sys.argv[2], 'w').write(
    '// TỆP SINH TỰ ĐỘNG bởi scripts/tone/train.py – không sửa tay.\n'
    'export interface ToneModel { mean: number[]; std: number[]; w1: number[][]; b1: number[]; w2: number[][]; b2: number[] }\n'
    + emit('WORD_MODEL', train([r for r in rows if not is_sent(r)])) + emit('SENTENCE_MODEL', train(rows)))
