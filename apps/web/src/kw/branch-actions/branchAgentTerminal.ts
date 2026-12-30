const BRANCH_AGENT_ANIMATION = String.raw`
import math, os, re, shutil, subprocess, sys, threading, time

mark, action, branch, base, log, stage_file = sys.argv[1:7]
push = action == "push-base"
title = "PUSH" if push else "PULL"
R, SYNC_ON, SYNC_OFF = "\x1b[0m", "\x1b[?2026h", "\x1b[?2026l"
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
SHELL_WRAP = re.compile(r"^(?:/usr)?/bin/(?:ba|z|fi)?sh\s+-\w*c\s+['\"]?(.*?)['\"]?$")
SPIN = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"
WAVE = " ▁▂▃▄▅▆"

BORDER, MUTED, DIM = (68, 64, 58), (144, 138, 130), (88, 84, 78)
INK, SOFT = (246, 240, 232), (200, 194, 186)
GIT_ORANGE, GIT_HI, GIT_LO = (240, 80, 50), (255, 118, 86), (192, 56, 32)
VERIFY_C, VERIFY_BG = (110, 214, 255), (24, 42, 54)
OK, OK_DIM, OK_BG = (74, 222, 128), (44, 128, 78), (22, 46, 32)
ERR, ERR_DIM, ERR_BG = (248, 113, 113), (138, 52, 52), (52, 24, 24)
SCR_BG = (19, 23, 29)

ST_COL = {
    "M": (251, 191, 36),
    "A": (74, 222, 128),
    "D": (248, 113, 113),
    "R": (196, 148, 255),
}
ST_META = (("M", "mod", "mod"), ("A", "novo", "novos"), ("D", "rem", "rem"), ("R", "ren", "ren"))

if push:
    ACCENT, ACCENT_BG = (255, 140, 94), (60, 31, 22)
    LOCAL_C = (110, 192, 255)
    FLOW = ((110, 192, 255), (255, 186, 86), (240, 80, 50))
    STAGES = [
        ("stage", "Preparar", "Preparando arquivos"),
        ("commit", "Commit", "Criando commit"),
        ("fetch", "Buscar", "Buscando origin"),
        ("merge", "Mesclar", f"Mesclando com {base}"),
        ("verify", "Validar", "Validando projeto"),
        ("push", "Enviar", f"Enviando para {base}"),
    ]
else:
    ACCENT, ACCENT_BG = (102, 214, 255), (22, 42, 54)
    LOCAL_C = (64, 224, 196)
    FLOW = ((64, 224, 196), (102, 194, 255), (240, 108, 78))
    STAGES = [
        ("fetch", "Buscar", "Buscando origin"),
        ("merge", "Mesclar", f"Trazendo {base}"),
        ("verify", "Validar", "Validando projeto"),
        ("sync", "Concluir", "Finalizando branch"),
    ]

GIT_MAP = [
    ".....LLL.....",
    "....LLOOO....",
    "...WOOOOOO...",
    "..OOWOOOOOO..",
    ".OOOONNOOOOO.",
    "OOOOONNWOOOOD",
    "OOOOOWOONNOOD",
    ".OOOOWOONNOD.",
    "..OOONNOOOD..",
    "...OONNOOD...",
    "....OODDD....",
    ".....DDD.....",
]

LAP_MAP = [
    ".............",
    ".BBBBBBBBBBB.",
    ".BSSSSSSSSSB.",
    ".BS1S2222SSB.",
    ".BSSSSSSSSSB.",
    ".BS1S33333SB.",
    ".BSSSSSSSSSB.",
    ".BS1S22CSSSB.",
    ".BBBBBBBBBBB.",
    ".KKKKKKKKKKK.",
    "MMMMMTTTMMMMM",
    ".............",
]

def clamp(v):
    return 0 if v < 0 else (255 if v > 255 else int(v))

def lerp(a, b, u):
    u = 0.0 if u < 0.0 else (1.0 if u > 1.0 else u)
    return (clamp(a[0] + (b[0] - a[0]) * u), clamp(a[1] + (b[1] - a[1]) * u), clamp(a[2] + (b[2] - a[2]) * u))

def scale(c, f):
    return (clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f))

def grad3(cols, u):
    return lerp(cols[0], cols[1], u * 2) if u < 0.5 else lerp(cols[1], cols[2], (u - 0.5) * 2)

def short(text, size):
    text = "".join(ch if ch.isprintable() else " " for ch in text)
    if size <= 0:
        return ""
    return text if len(text) <= size else (text[: size - 1] + "…" if size > 1 else "…")

def run_git(*args):
    try:
        r = subprocess.run(
            ["git", "--no-optional-locks", *args],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL,
            timeout=0.6, text=True, errors="replace",
        )
        return r.stdout if r.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""

state = {"counts": {}, "total": 0, "ins": 0, "del": 0, "seq": []}
lock = threading.Lock()
stop_ev = threading.Event()

def numstat(spec):
    ins_t = del_t = 0
    for ln in run_git("diff", "--numstat", spec).splitlines():
        p = ln.split("\t")
        if len(p) >= 2 and p[0].isdigit() and p[1].isdigit():
            ins_t += int(p[0])
            del_t += int(p[1])
    return ins_t, del_t

def add_diff_status(found, spec):
    for ln in run_git("diff", "--name-status", spec).splitlines():
        p = ln.split("\t")
        if len(p) >= 2:
            st = p[0][:1]
            found[p[-1]] = st if st in "AMDR" else "M"

def scan_git():
    found = {}
    ins_t = del_t = 0
    ref = next((r for r in (f"origin/{base}", base) if run_git("rev-parse", "--verify", "--quiet", r).strip()), "")
    if push:
        for ln in run_git("status", "--porcelain", "-uall").splitlines():
            if len(ln) < 4:
                continue
            xy, path = ln[:2], ln[3:].strip().strip('"')
            if " -> " in path:
                path = path.split(" -> ", 1)[1].strip('"')
            found[path] = "A" if "?" in xy or "A" in xy else ("D" if "D" in xy else ("R" if "R" in xy else "M"))
        if ref:
            add_diff_status(found, f"{ref}...HEAD")
        ins_t, del_t = numstat(ref or "HEAD")
    elif ref:
        add_diff_status(found, f"HEAD..{ref}")
        ins_t, del_t = numstat(f"HEAD..{ref}")
    if not found:
        return
    counts = {}
    for st in found.values():
        counts[st] = counts.get(st, 0) + 1
    buckets = [[k] * min(3, counts.get(k, 0)) for k, _, _ in ST_META if counts.get(k, 0) > 0]
    seq = [b[i] for i in range(3) for b in buckets if i < len(b)]
    with lock:
        if len(found) >= state["total"]:
            state["counts"], state["total"], state["seq"] = counts, len(found), seq
        state["ins"], state["del"] = max(state["ins"], ins_t), max(state["del"], del_t)

def watcher():
    while not stop_ev.is_set():
        scan_git()
        stop_ev.wait(1.2)

scan_git()
threading.Thread(target=watcher, daemon=True).start()

def finished():
    try:
        return os.path.getsize(mark) > 0
    except OSError:
        return True

def read_log():
    try:
        with open(log, "rb") as h:
            h.seek(0, 2)
            h.seek(max(0, h.tell() - 6144))
            raw = h.read().decode("utf-8", "replace").splitlines()
    except OSError:
        return ""
    clean = [ln for ln in (ANSI.sub("", x).strip() for x in raw) if ln]
    if not clean:
        return ""
    last = next((ln for ln in reversed(clean[-12:]) if ln.lower() not in ("exec", "thinking", "codex")), clean[-1])
    m = SHELL_WRAP.match(last)
    return m.group(1).strip() if m else last

STAGE_INDEX = {key: i for i, (key, _, _) in enumerate(STAGES)}

def read_stage():
    try:
        with open(stage_file) as h:
            keys = h.read().split()
    except OSError:
        return "", False
    key = keys[-1] if keys else ""
    return ("merge", True) if key == "conflict" else (key, False)

class Canvas:
    def __init__(self, w, h):
        self.w, self.h = w, h
        self.g = [[(" ", None, None, False) for _ in range(w)] for _ in range(h)]

    def put(self, y, x, s, fg=None, bg=None, bold=False, clip=None):
        if not (0 <= y < self.h):
            return
        lo, hi = clip or (0, self.w)
        row = self.g[y]
        for i, ch in enumerate(s):
            px = x + i
            if lo <= px < hi and 0 <= px < self.w:
                row[px] = (ch, fg, row[px][2] if bg is None else bg, bold)

    def blit_half(self, y0, x0, rows, palette):
        for py in range(0, len(rows), 2):
            for px, (ct, cb) in enumerate(zip(rows[py], rows[py + 1])):
                c1, c2 = palette(ct, px, py), palette(cb, px, py + 1)
                if c1 is not None and c2 is not None:
                    self.put(y0 + py // 2, x0 + px, "▀", c1, c2)
                elif c1 is not None:
                    self.put(y0 + py // 2, x0 + px, "▀", c1)
                elif c2 is not None:
                    self.put(y0 + py // 2, x0 + px, "▄", c2)

    def render(self, margin):
        pad, out = " " * margin, []
        for row in self.g:
            buf, prev = [pad], (None, None, False)
            for ch, fg, bg, bold in row:
                st = (fg, bg, bold)
                if st != prev:
                    codes = ["0"] + (["1"] if bold else [])
                    if fg is not None:
                        codes.append(f"38;2;{fg[0]};{fg[1]};{fg[2]}")
                    if bg is not None:
                        codes.append(f"48;2;{bg[0]};{bg[1]};{bg[2]}")
                    buf.append(f"\x1b[{';'.join(codes)}m")
                    prev = st
                buf.append(ch)
            if prev != (None, None, False):
                buf.append(R)
            out.append("".join(buf))
        return out

def frame(t, done=None):
    ts = shutil.get_terminal_size((88, 14))
    margin = 1 if ts.columns >= 60 else 0
    W = max(50, min(ts.columns - margin * 2, 92))
    vpad = 1 if ts.lines >= 13 else 0
    H = 11 + vpad
    ys = 1 + vpad
    yl, yd, yp, yf = ys + 6, ys + 7, ys + 8, H - 1

    last_line = read_log() if done is None else ""
    stage_key, solving = read_stage()
    stage_i = len(STAGES) - 1 if done == "0" else STAGE_INDEX.get(stage_key, 0)
    st_key, st_label, st_desc = STAGES[stage_i]
    if done is None and solving:
        st_desc = "Resolvendo conflitos"
    is_ok, is_err = done == "0", done is not None and done != "0"
    is_verify = done is None and st_key == "verify"
    act_fg, act_bg = (VERIFY_C, VERIFY_BG) if is_verify else (ACCENT, ACCENT_BG)

    with lock:
        counts, total, ins_c, del_c, seq = dict(state["counts"]), state["total"], state["ins"], state["del"], list(state["seq"])

    pad_x = 3 if W >= 70 else 2
    iw = 13
    lx, rx = 1 + pad_x, W - 1 - pad_x - iw
    tx0, tx1 = lx + iw + 3, rx - 3
    if tx1 - tx0 < 14:
        tx0, tx1 = lx + iw + 2, rx - 2
    TW = max(10, tx1 - tx0)
    clip_t = (tx0, tx1)

    c = Canvas(W, H)
    outer = OK_DIM if is_ok else (ERR_DIM if is_err else BORDER)
    c.put(0, 0, "╭" + "─" * (W - 2) + "╮", outer)
    for y in range(1, H - 1):
        c.put(y, 0, "│", outer)
        c.put(y, W - 1, "│", outer)
    c.put(yf, 0, "╰" + "─" * (W - 2) + "╯", outer)

    hx = 2
    icon = "✔" if is_ok else ("✖" if is_err else ("▲" if push else "▼"))
    bfg, bbg = (OK, OK_BG) if is_ok else ((ERR, ERR_BG) if is_err else (act_fg, act_bg))
    badge = f" {icon} {title} "
    c.put(0, hx, badge, bfg, bbg, True)
    hx += len(badge) + 1

    rparts = []
    if total:
        rparts.append((f"{total} arq", SOFT))
        if (ins_c or del_c) and W >= 66:
            rparts += [(f"+{ins_c}", OK), (f"-{del_c}", ERR)]
    rlen = sum(len(p[0]) for p in rparts) + max(0, len(rparts) - 1) + (2 if rparts else 0)
    avail = W - 2 - hx - rlen - 2
    src_b, dst_b = (branch, base) if push else (base, branch)
    arrow = " ──▶ " if avail >= 22 else " ▶ "
    bsp = max(6, avail - len(arrow))
    slen = max(3, int(bsp * (0.64 if push else 0.36)))
    stxt, dtxt = short(src_b, slen), short(dst_b, max(3, bsp - slen))
    c.put(0, hx, " " + stxt, INK, None, True)
    hx += len(stxt) + 1
    c.put(0, hx, arrow, OK if is_ok else (ERR if is_err else act_fg), None, True)
    hx += len(arrow)
    c.put(0, hx, dtxt + " ", OK if is_ok else (ERR if is_err else (GIT_HI if push else LOCAL_C)), None, True)
    if rparts:
        rxh = W - 2 - rlen
        c.put(0, rxh, " " * rlen, outer)
        rxh += 1
        for i, (txt, col) in enumerate(rparts):
            c.put(0, rxh, txt, col, None, i > 0)
            rxh += len(txt) + 1

    lp = gp = 0.0
    if done is None:
        hd = short(st_desc, TW)
        c.put(ys, tx0 + (TW - len(hd)) // 2, hd, VERIFY_C if is_verify else INK, None, True, clip_t)
        pk_cols = [ST_COL[s] for s in seq] if seq else [FLOW[1], FLOW[0], FLOW[2]]
        wave_v = [0.06 + 0.04 * math.sin(t * 2.5 + x * 0.24) for x in range(TW)]

        if is_verify:
            sx = (0.5 + 0.5 * math.sin(t * 2.7)) * (TW - 1)
            for x in range(TW):
                d = abs(x - sx)
                g = max(0.0, 1.0 - d / 7.5)
                col = lerp((58, 78, 98), VERIFY_C, g)
                ch = "◈" if d < 0.7 else ("━" if d < 3.4 else "─")
                c.put(ys + 2, tx0 + x, ch, col, None, g > 0.65, clip_t)
                c.put(ys + 3, tx0 + x, "─", scale(col, 0.4 + 0.45 * g), None, False, clip_t)
                wave_v[x] = min(1.0, wave_v[x] + g * 0.68)
            lp = gp = 0.35 + 0.22 * math.sin(t * 2.8)
            c.put(ys + 2, tx0 - 1, "·", scale(VERIFY_C, 0.7))
            c.put(ys + 2, tx1, "·", scale(VERIFY_C, 0.7))
        else:
            md = "▸" if push else "◂"
            for x in range(TW):
                u = x / max(1, TW - 1)
                tc = scale(grad3(FLOW, u), 0.32)
                pulse = 0.0
                for p in range(3):
                    rp = (t * 14 + p * TW / 3) % TW
                    px = rp if push else (TW - 1 - rp)
                    d = (px - x) if push else (x - px)
                    if -0.5 <= d <= 4.0:
                        pulse = max(pulse, 1.0 - max(0.0, d) / 4.0)
                c.put(ys + 2, tx0 + x, "─", scale(grad3(FLOW, u), 0.22), None, False, clip_t)
                c.put(ys + 3, tx0 + x, md if pulse > 0.84 else "─", lerp(tc, grad3(FLOW, u), pulse * 0.85), None, pulse > 0.84, clip_t)

            n_pk = max(2, min(4, TW // 12))
            span = TW + 12
            trail = "━━━─┄··"
            for i in range(n_pk):
                dist = t * 18.0 + (i / n_pk) * span
                cyc, prog = int(dist // span), dist % span
                pcol = pk_cols[(cyc * n_pk + i) % len(pk_cols)]
                px = int(prog - 3) if push else int(TW - 1 - prog + 3)
                if -2 <= px <= 3:
                    lp = max(lp, 1.0 - abs(px) / 4.0)
                if TW - 4 <= px <= TW + 2:
                    gp = max(gp, 1.0 - abs(px - TW) / 4.0)
                for k, gch in enumerate(trail):
                    u = (1.0 - (k + 1) / (len(trail) + 1)) ** 1.35
                    tx = (px - 1 - k) if push else (px + 2 + k)
                    c.put(ys + 2, tx0 + tx, gch, scale(pcol, u * 0.92), None, k < 2, clip_t)
                if push:
                    c.put(ys + 2, tx0 + px, "▪" if TW < 22 else "■", lerp(pcol, INK, 0.22), None, True, clip_t)
                    c.put(ys + 2, tx0 + px + 1, "▸", lerp(pcol, INK, 0.7), None, True, clip_t)
                else:
                    c.put(ys + 2, tx0 + px, "◂", lerp(pcol, INK, 0.7), None, True, clip_t)
                    c.put(ys + 2, tx0 + px + 1, "▪" if TW < 22 else "■", lerp(pcol, INK, 0.22), None, True, clip_t)
                for wx in range(max(0, px - 6), min(TW, px + 7)):
                    d = (wx - px) / 3.4
                    wave_v[wx] = min(1.0, wave_v[wx] + math.exp(-d * d) * 0.65)

            c.put(ys + 2, tx0 - 1, "●" if lp > 0.42 else "·", lerp(scale(LOCAL_C, 0.45), INK, 0.2 + lp * 0.72), None, lp > 0.42)
            c.put(ys + 2, tx1, "●" if gp > 0.42 else "·", lerp(scale(GIT_ORANGE, 0.45), INK, 0.2 + gp * 0.72), None, gp > 0.42)

        for x in range(TW):
            u = x / max(1, TW - 1)
            wi = min(len(WAVE) - 1, max(1, int(wave_v[x] * 5.2)))
            wc = VERIFY_C if is_verify else grad3(FLOW, u)
            c.put(ys + 4, tx0 + x, WAVE[wi], scale(wc, 0.22 + wave_v[x] * 0.5), None, False, clip_t)
    elif is_ok:
        lp = gp = 1.0
        msg = short(f"✔  {total} arquivos sincronizados" if total else "✔  Sincronizado com sucesso", TW)
        c.put(ys + 1, tx0 + (TW - len(msg)) // 2, msg, OK, None, True, clip_t)
        c.put(ys + 2, tx0, "━" * TW, OK, None, True, clip_t)
        c.put(ys + 2, tx0 + TW // 2, "◈", INK, None, True, clip_t)
        c.put(ys + 2, tx0 - 1, "●", OK, None, True)
        c.put(ys + 2, tx1, "●", OK, None, True)
        sub = short(f"{short(src_b, 18)} ─▶ {short(dst_b, 18)}", TW)
        c.put(ys + 4, tx0 + (TW - len(sub)) // 2, sub, SOFT, None, False, clip_t)
    else:
        msg = short(f"✖  Falhou em: {st_label}", TW)
        c.put(ys + 1, tx0 + (TW - len(msg)) // 2, msg, ERR, None, True, clip_t)
        mid = TW // 2
        lw, rx_e = max(0, mid - 3), min(TW, mid + 4)
        c.put(ys + 2, tx0, "━" * max(0, lw - 1) + ("╸" if lw else ""), ERR_DIM, None, False, clip_t)
        c.put(ys + 2, tx0 + mid, "╳", ERR, None, True, clip_t)
        if rx_e < TW:
            c.put(ys + 2, tx0 + rx_e, "╺" + "━" * max(0, TW - rx_e - 1), ERR_DIM, None, False, clip_t)
        sub = short("veja o detalhe abaixo", TW)
        c.put(ys + 4, tx0 + (TW - len(sub)) // 2, sub, MUTED, None, False, clip_t)

    def lap_pal(ch, px, py):
        if ch == ".":
            return None
        if ch == "S":
            return (18, 34, 24) if is_ok else ((36, 20, 20) if is_err else SCR_BG)
        if ch == "B":
            return OK if is_ok else (ERR if is_err else lerp(scale(LOCAL_C, 0.72), INK, 0.14 + lp * 0.42))
        if ch == "K":
            return OK_DIM if is_ok else (ERR_DIM if is_err else lerp((76, 88, 102), LOCAL_C, 0.22 + lp * 0.22))
        if ch == "M":
            return scale(OK, 0.72) if is_ok else (scale(ERR, 0.65) if is_err else lerp((132, 146, 162), LOCAL_C, 0.18 + lp * 0.28))
        if ch == "T":
            return (46, 52, 60)
        if ch == "C":
            return INK if int(t * 3.2) % 2 == 0 else SCR_BG
        wv = 0.5 + 0.5 * math.sin(t * 4.5 - py * 0.8 - px * 0.35)
        if ch == "1":
            return lerp(LOCAL_C, INK, 0.35 + 0.45 * wv)
        if ch == "2":
            return lerp((146, 202, 255), INK, 0.18 + 0.45 * wv)
        return lerp((255, 198, 108) if push else (96, 232, 204), INK, 0.2 + 0.4 * lp)

    def git_pal(ch, px, py):
        if ch == ".":
            return None
        if is_ok:
            body, hi, lo, node, stem = OK_DIM, OK, (28, 86, 52), INK, (192, 244, 210)
        elif is_err:
            body, hi, lo, node, stem = ERR_DIM, ERR, (92, 34, 34), INK, (244, 196, 196)
        else:
            body = lerp(GIT_ORANGE, GIT_HI, gp * 0.38)
            hi = lerp(GIT_HI, INK, gp * 0.22)
            lo = GIT_LO
            wv = 0.5 + 0.5 * math.sin(t * 5.0 - (px + py) * (0.45 if push else -0.45))
            node = lerp((252, 244, 240), INK, 0.5 + 0.5 * max(wv, gp))
            stem = lerp(body, (250, 226, 218), 0.78)
        return {"O": body, "L": hi, "D": lo, "N": node, "W": stem}[ch]

    if is_ok or is_err:
        sym = [
            ".............",
            ".BBBBBBBBBBB.",
            ".BSSSSSSSSSB.",
            ".BSSSSSS1SSB." if is_ok else ".BSS1SSS1SSB.",
            ".BSSSSS1SSSB." if is_ok else ".BSSS1S1SSSB.",
            ".BSS1S1SSSSB." if is_ok else ".BSSSS1SSSSB.",
            ".BSSS1SSSSSB." if is_ok else ".BSSS1S1SSSB.",
            ".BSSSSSSSSSB." if is_ok else ".BSS1SSS1SSB.",
            ".BBBBBBBBBBB.",
            ".KKKKKKKKKKK.",
            "MMMMMTTTMMMMM",
            ".............",
        ]
        c.blit_half(ys, lx, sym, lambda ch, px, py: (OK if is_ok else ERR) if ch == "1" else lap_pal(ch, px, py))
    else:
        c.blit_half(ys, lx, LAP_MAP, lap_pal)
    c.blit_half(ys, rx, GIT_MAP, git_pal)

    l_lbl = short(branch, iw)
    r_lbl = short(f"origin/{base}" if len(base) + 7 <= iw else base, iw)
    c.put(yl, lx + (iw - len(l_lbl)) // 2, l_lbl, OK if is_ok else (ERR if is_err else LOCAL_C))
    c.put(yl, rx + (iw - len(r_lbl)) // 2, r_lbl, OK if is_ok else (ERR if is_err else GIT_HI))

    chips_full = [(ST_COL[k], f"{counts[k]} {sg if counts[k] == 1 else pl}") for k, sg, pl in ST_META if counts.get(k, 0) > 0]
    chips_tiny = [(ST_COL[k], f"{counts[k]}{k}") for k, _, _ in ST_META if counts.get(k, 0) > 0]
    chips = chips_full
    cw_gap = 2
    if chips_full:
        fw = sum(len(txt) + 2 for _, txt in chips_full) + (len(chips_full) - 1) * 2
        if fw > TW:
            chips, cw_gap = chips_tiny, 1
            fw = sum(len(txt) + 2 for _, txt in chips) + (len(chips) - 1)
        if fw <= TW + 2:
            cx = tx0 + (TW - fw) // 2
            for i, (col, txt) in enumerate(chips):
                if i > 0:
                    cx += cw_gap
                c.put(yl, cx, "●", col, None, True)
                c.put(yl, cx + 1, " " + txt, MUTED)
                cx += len(txt) + 2
    elif done is None:
        hint = short("analisando alterações…" if push else f"comparando com {base}…", TW)
        c.put(yl, tx0 + (TW - len(hint)) // 2, hint, DIM)

    el = int(t)
    clk = f"{el // 60:02d}:{el % 60:02d}"
    n_st = len(STAGES)
    meta = f" {n_st}/{n_st} · {clk} " if is_ok else f" {stage_i + 1}/{n_st} · {clk} "
    bar_w = max(4, W - 2 - len(meta) - 1)
    done_w = bar_w if is_ok else max(0, min(bar_w, int(round(bar_w * (stage_i / n_st)))))
    active_w = bar_w if is_ok else (done_w if is_err else max(done_w + 1, min(bar_w, int(round(bar_w * ((stage_i + 0.55 + 0.2 * math.sin(t * 2.4)) / n_st))))))
    c.put(yd, 0, "├", outer)
    c.put(yd, W - 1, "┤", outer)
    if done_w > 0:
        c.put(yd, 1, "━" * done_w, OK if is_ok else OK_DIM, None, is_ok)
    if done is None and active_w > done_w:
        seg = active_w - done_w
        if seg > 1:
            c.put(yd, 1 + done_w, "━" * (seg - 1), act_fg, None, True)
        c.put(yd, active_w, "▸", lerp(act_fg, INK, 0.35), None, True)
    elif is_err and done_w < bar_w:
        c.put(yd, 1 + done_w, "✖", ERR, None, True)
        active_w = done_w + 1
    if active_w < bar_w:
        c.put(yd, 1 + active_w, "─" * (bar_w - active_w), outer)
    c.put(yd, 1 + bar_w, meta, OK if is_ok else (ERR if is_err else MUTED), None, is_ok or is_err)
    c.put(yd, W - 2, "─", outer)

    sep = " ━━ " if W >= 84 else (" ━ " if W >= 70 else " ")
    sep_dim = sep.replace("━", "─")
    def tok_w(i):
        return len(STAGES[i][1]) + (4 if (done is None or is_err) and i == stage_i else 2)
    vis = list(range(n_st))
    while len(vis) > 1 and sum(tok_w(i) for i in vis) + len(sep) * (len(vis) - 1) > W - 4:
        vis.pop(0 if vis[0] < stage_i else -1)
    total_pw = sum(tok_w(i) for i in vis) + len(sep) * (len(vis) - 1)
    px = max(2, (W - total_pw) // 2)
    for k, i in enumerate(vis):
        if k > 0:
            done_edge = is_ok or i <= stage_i
            c.put(yp, px, sep if done_edge else sep_dim, OK_DIM if done_edge else BORDER)
            px += len(sep)
        nm = STAGES[i][1]
        if is_ok or i < stage_i:
            c.put(yp, px, "✓", OK, None, True)
            c.put(yp, px + 1, " " + nm, SOFT)
            px += len(nm) + 2
        elif is_err and i == stage_i:
            c.put(yp, px, f" ✖ {nm} ", ERR, ERR_BG, True)
            px += len(nm) + 4
        elif i == stage_i:
            sp = SPIN[int(t * 10) % len(SPIN)]
            c.put(yp, px, f" {sp} ", act_fg, act_bg, True)
            c.put(yp, px + 3, f"{nm} ", INK, act_bg, True)
            px += len(nm) + 4
        else:
            c.put(yp, px, "○", DIM)
            c.put(yp, px + 1, " " + nm, DIM)
            px += len(nm) + 2

    if done is None:
        ft = short(last_line or "aguardando git…", max(8, W - 7))
        c.put(yf, 2, f" {ft} ", MUTED)
    elif is_ok:
        c.put(yf, 2, f" ✔ Concluído em {clk} ", OK, None, True)
    else:
        c.put(yf, 2, f" ✖ Falhou em {clk} ", ERR, None, True)

    return c.render(margin)

start, height = time.time(), 0
sys.stdout.write("\x1b[?25l")
try:
    while True:
        done = None
        if finished():
            try:
                with open(mark) as h:
                    done = h.read().strip() or "1"
            except OSError:
                done = "1"
        rows = frame(time.time() - start, done)
        out = [SYNC_ON, f"\x1b[{height}A" if height else ""]
        out.extend("\r\x1b[2K" + r + "\n" for r in rows)
        if len(rows) < height:
            out.append("\x1b[J")
        out.append(SYNC_OFF)
        sys.stdout.write("".join(out))
        sys.stdout.flush()
        height = len(rows)
        if done is not None:
            break
        time.sleep(0.06)
except KeyboardInterrupt:
    pass
finally:
    stop_ev.set()
    sys.stdout.write("\x1b[?25h" + R)
    sys.stdout.flush()
`;

const ENV_CHUNK_LIMIT = 7_500;
const ENV_CHUNK_PREFIX = "T3_BRANCH_AGENT_ANIMATION_";

function animationChunkKeys(): ReadonlyArray<string> {
  const count = Math.ceil(BRANCH_AGENT_ANIMATION.length / ENV_CHUNK_LIMIT);
  return Array.from({ length: count }, (_, index) => `${ENV_CHUNK_PREFIX}${index}`);
}

export function branchAgentAnimationEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  const keys = animationChunkKeys();
  for (let index = 0; index < keys.length; index += 1) {
    const start = index * ENV_CHUNK_LIMIT;
    env[keys[index]!] = BRANCH_AGENT_ANIMATION.slice(start, start + ENV_CHUNK_LIMIT);
  }
  return env;
}

export interface BranchAgentScriptConfig {
  readonly severeConflictFiles: number;
  readonly severeConflictBlocks: number;
}

export function branchAgentScript(config: BranchAgentScriptConfig): string {
  const chunkArgs = animationChunkKeys()
    .map((key) => `"$${key}"`)
    .join(" ");
  return String.raw`if [ -n "$T3_BRANCH_AGENT_WAIT" ]; then printf 'Aguardando o agente da thread terminar. Enter envia agora.\n'; read -r _; fi
log=$(mktemp); out=$(mktemp); mark=$(mktemp); steps=$(mktemp); work=$(mktemp -d)
(
  (
    base=$T3_BRANCH_AGENT_BASE; branch=$T3_BRANCH_AGENT_BRANCH; pr=$T3_BRANCH_AGENT_PR_URL
    push=0; [ "$T3_BRANCH_AGENT_ACTION" = push-base ] && push=1
    st() { echo "$1" >> "$steps"; }
    run() { printf '$ %s\n' "$*" >> "$log"; "$@" >> "$log" 2>&1; }
    fail() { printf 'Erro: %s\n' "$*" >> "$out"; exit 1; }
    pick() {
      driver=$1; model=$2; home=$3; instance=$4; binary=$5
      case "$home" in "~/"*) home=$HOME/$(printf '%s' "$home" | cut -c3-) ;; esac
      [ -n "$driver" ] || fail "a conta escolhida para $model não existe mais, escolha outro modelo no painel"
      echo "modelo: $model" >> "$log"
    }
    claude_run() { (if [ -n "$home" ]; then export CLAUDE_CONFIG_DIR="$home"; fi; [ -n "$binary" ] || binary=claude; "$binary" -p --no-session-persistence --strict-mcp-config --model "$model" "$@" 2>> "$log"); }
    codex_run() { (if [ -n "$home" ]; then export CODEX_HOME="$home"; fi; [ -n "$binary" ] || binary=codex; "$binary" exec --ephemeral --ignore-user-config -c service_tier=default -m "$model" "$@" >> "$log" 2>&1); }
    [ "$(git branch --show-current)" = "$branch" ] || fail "a branch atual não é $branch"
    if [ "$push" = 1 ] && [ -n "$(git status --porcelain)" ]; then
      st stage
      run git add -A || fail "git add falhou"
      printf '%s\n' "$T3_BRANCH_AGENT_COMMIT_RULES" > "$work/rules.md"
      {
        echo "## Commits recentes"; git log -n 10 --format=%s
        echo; echo "## Arquivos"; git diff --cached --stat
        echo; echo "## Diff"
        git diff --cached | LC_ALL=C awk '{ bytes += length($0) + 1; if (bytes > 15000) exit; print }'
      } > "$work/prompt.md"
      st commit
      pick "$T3_BRANCH_AGENT_COMMIT_DRIVER" "$T3_BRANCH_AGENT_COMMIT_MODEL" "$T3_BRANCH_AGENT_COMMIT_HOME" "$T3_BRANCH_AGENT_COMMIT_INSTANCE" "$T3_BRANCH_AGENT_COMMIT_BIN"
      selected_effort=$T3_BRANCH_AGENT_COMMIT_EFFORT
      effort=$selected_effort
      [ -n "$effort" ] || effort=low
      if [ "$driver" = codex ]; then
        codex_run -s read-only --skip-git-repo-check -C "$work" -c model_reasoning_effort="$effort" -c model_instructions_file="$work/rules.md" -c project_doc_max_bytes=0 -o "$work/msg" - < "$work/prompt.md"
      elif [ "$driver" = claudeAgent ]; then
        (cd "$work" && claude_run --safe-mode --effort "$effort" --tools "" --system-prompt-file rules.md < prompt.md > msg)
      else
        cat "$work/rules.md" "$work/prompt.md" | panel_agent commit "$instance" "$model" > "$work/msg" 2>> "$log"
      fi || fail "$model não escreveu a mensagem de commit: $(cat "$work/msg" 2> /dev/null)"
      grep -v "^$(printf '\140\140\140')" "$work/msg" > "$work/commit-msg"
      [ -s "$work/commit-msg" ] || fail "mensagem de commit vazia"
      run git commit -q -F "$work/commit-msg" || fail "git commit falhou"
    fi
    remote=$(git config --get "branch.$base.remote")
    [ "$remote" = . ] && remote=
    if [ -z "$remote" ] && git rev-parse -q --verify "refs/remotes/origin/$base" > /dev/null; then remote=origin; fi
    ref=$base
    st fetch
    if [ -n "$remote" ]; then run git fetch "$remote" || fail "git fetch falhou"; ref=$remote/$base; fi
    tries=0
    while :; do
      tries=$((tries + 1))
      seen=$(git rev-parse -q --verify "$ref^{commit}") || fail "base $ref não encontrada"
      merged=0
      if ! git merge-base --is-ancestor "$ref" HEAD; then
        merged=1
        st merge
        if [ "$push" = 1 ]; then set -- --no-edit; else set -- --autostash --no-edit; fi
        if ! run git merge "$@" "$ref"; then
          files=$(git diff --name-only --diff-filter=U)
          [ -n "$files" ] || fail "git merge falhou"
          nfiles=$(printf '%s\n' "$files" | grep -c .)
          blocks=$(printf '%s\n' "$files" | while IFS= read -r f; do grep -c '^<<<<<<< ' -- "$f"; done | awk '{ s += $1 } END { print s + 0 }')
          effort=medium
          if [ "$nfiles" -gt ${config.severeConflictFiles} ] || [ "$blocks" -gt ${config.severeConflictBlocks} ]; then effort=high; fi
          selected_effort=$T3_BRANCH_AGENT_CONFLICT_EFFORT
          [ -z "$selected_effort" ] || effort=$selected_effort
          st conflict
          pick "$T3_BRANCH_AGENT_CONFLICT_DRIVER" "$T3_BRANCH_AGENT_CONFLICT_MODEL" "$T3_BRANCH_AGENT_CONFLICT_HOME" "$T3_BRANCH_AGENT_CONFLICT_INSTANCE" "$T3_BRANCH_AGENT_CONFLICT_BIN"
          echo "conflito em $nfiles arquivos e $blocks blocos: $model resolvendo com esforço $effort" >> "$log"
          {
            echo "O git merge de $ref na branch $branch parou com conflito nestes arquivos:"
            printf '%s\n\n' "$files"
            printf '%s\n' "$T3_BRANCH_AGENT_CONFLICT_RULES"
          } > "$work/conflict.md"
          if [ "$driver" = codex ]; then
            codex_run -s danger-full-access -c model_reasoning_effort="$effort" -o "$work/conflict-out" - < "$work/conflict.md"
          elif [ "$driver" = claudeAgent ]; then
            claude_run --setting-sources project --dangerously-skip-permissions --effort "$effort" < "$work/conflict.md" > "$work/conflict-out"
          else
            panel_agent conflict "$instance" "$model" < "$work/conflict.md" > "$work/conflict-out" 2>> "$log"
          fi
          st merge
          cat "$work/conflict-out" >> "$out" 2> /dev/null
          if git rev-parse -q --verify MERGE_HEAD > /dev/null; then fail "conflito não resolvido"; fi
          git merge-base --is-ancestor "$ref" HEAD || fail "o merge com $base foi abortado"
        fi
      fi
      check=$(git config --get kw.validate)
      if [ "$merged" = 1 ] && [ -n "$check" ]; then
        st verify
        echo "$ validar: $check" >> "$log"
        sh -c "$check" >> "$log" 2>&1 || fail "validação falhou: $check"
      fi
      if [ "$push" = 0 ]; then
        st sync
        echo "$branch atualizada com $ref." >> "$out"
        break
      fi
      st push
      if [ -n "$pr" ]; then
        run git push "$(git config --get "branch.$branch.remote" || echo origin)" HEAD || fail "git push falhou"
        if run gh pr merge --merge "$pr"; then echo "PR de $branch mergeado em $base." >> "$out"; break; fi
        err="gh pr merge falhou"
      elif [ -n "$remote" ]; then
        if run git push "$remote" "HEAD:$base"; then echo "$branch enviada para $ref." >> "$out"; break; fi
        err="push para $ref recusado"
      else
        wt=$(git worktree list --porcelain | awk -v b="branch refs/heads/$base" '/^worktree /{ w = substr($0, 10) } $0 == b { print w }')
        if [ -n "$wt" ]; then
          run git -C "$wt" merge --ff-only "$(git rev-parse HEAD)" || fail "não consegui avançar $base em $wt"
        else
          run git fetch . "HEAD:$base" || fail "não consegui avançar $base"
        fi
        echo "$branch integrada em $base (local, sem remoto)." >> "$out"
        break
      fi
      [ "$tries" -lt 3 ] || fail "$err"
      st fetch
      run git fetch "$remote" || fail "git fetch falhou"
      [ "$(git rev-parse "$ref")" != "$seen" ] || fail "$err"
      echo "$base mudou durante o envio: mesclando de novo ($tries/3)" >> "$log"
    done
  )
  echo "$?" > "$mark"
) &
if command -v python3 > /dev/null 2>&1; then printf '%s' ${chunkArgs} | python3 - "$mark" "$T3_BRANCH_AGENT_ACTION" "$T3_BRANCH_AGENT_BRANCH" "$T3_BRANCH_AGENT_BASE" "$log" "$steps"; fi
wait
code=$(cat "$mark"); [ -n "$code" ] || code=1
printf '\n'; cat "$out"
if [ "$code" != 0 ]; then printf '\n\033[2m--- log ---\033[0m\n'; tail -n 30 "$log"; fi
rm -rf "$log" "$out" "$mark" "$steps" "$work"
exit "$code"`;
}
