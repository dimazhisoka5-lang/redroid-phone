#!/usr/bin/env python3
"""Tes guest TikTok LIVE record pause/resume di Redroid.

Alur: onboarding tamu (age gate) -> masuk LIVE publik -> tap chip Rekam
-> 15 dtk -> tap pause -> 60 dtk (timer harus beku) -> tap resume
-> 15 dtk -> tahan berhenti -> tarik MP4, cek durasi ~= waktu aktif.
Hasil ditulis ke out/live-verdict.txt + screenshot tiap tahap.
"""
import os, re, subprocess, sys, time
import xml.etree.ElementTree as ET

SERIAL = "localhost:5555"
OUT = os.path.join(os.getcwd(), "out")
os.makedirs(OUT, exist_ok=True)
LOG = []

def log(msg):
    print(msg, flush=True)
    LOG.append(str(msg))

def adb(*args, timeout=60):
    r = subprocess.run(["adb", "-s", SERIAL] + list(args),
                       capture_output=True, text=True, timeout=timeout)
    return r.stdout or ""

def shell(cmd, timeout=60):
    return adb("shell", cmd, timeout=timeout)

def shot(name):
    shell(f"screencap -p /sdcard/{name}.png")
    adb("pull", f"/sdcard/{name}.png", os.path.join(OUT, name + ".png"))
    log(f"screenshot {name}")

def dump():
    shell("uiautomator dump /sdcard/ui.xml >/dev/null 2>&1")
    adb("pull", "/sdcard/ui.xml", "/tmp/ui.xml")
    nodes = []
    try:
        root = ET.parse("/tmp/ui.xml").getroot()
    except Exception as e:
        log(f"dump gagal: {e}")
        return nodes
    for n in root.iter("node"):
        b = n.get("bounds", "")
        m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", b)
        if not m:
            continue
        x1, y1, x2, y2 = map(int, m.groups())
        nodes.append({
            "text": n.get("text", "") or "",
            "desc": n.get("content-desc", "") or "",
            "clickable": n.get("clickable") == "true",
            "enabled": n.get("enabled") == "true",
            "bounds": (x1, y1, x2, y2),
            "cx": (x1 + x2) // 2, "cy": (y1 + y2) // 2,
            "w": x2 - x1, "h": y2 - y1,
        })
    return nodes

def find(nodes, *texts, contains=False):
    for t in texts:
        for n in nodes:
            for field in (n["text"], n["desc"]):
                if (t.lower() in field.lower()) if contains else (field.strip().lower() == t.lower()):
                    return n
    return None

def tap(node, wait=2):
    log(f"tap '{node['text'] or node['desc']}' @ {node['cx']},{node['cy']}")
    shell(f"input tap {node['cx']} {node['cy']}")
    time.sleep(wait)

def tap_xy(x, y, wait=2, label=""):
    log(f"tap {label} @ {x},{y}")
    shell(f"input tap {x} {y}")
    time.sleep(wait)

def swipe(x1, y1, x2, y2, dur=200, wait=1):
    shell(f"input swipe {x1} {y1} {x2} {y2} {dur}")
    time.sleep(wait)

def chip_node(nodes):
    for n in nodes:
        t = n["text"]
        if t.strip() in ("Record", "Rekam") or "●" in t or "⏸" in t or "Lanjut" in t:
            return n
    return None

def selected_year(nodes):
    years = [n for n in nodes if re.fullmatch(r"(19|20)\d\d", n["text"].strip())]
    if not years:
        return None, None
    years.sort(key=lambda n: n["cy"])
    mid = years[len(years) // 2]
    return int(mid["text"].strip()), mid

def onboarding():
    onboarding.age_done = False
    onboarding.lets_back = False
    for i in range(30):
        nodes = dump()
        texts = [n["text"] for n in nodes if n["text"]]
        log(f"onboarding[{i}] teks: {texts[:14]}")
        if chip_node(nodes):
            return True
        got = find(nodes, "GOT IT", "Got it")
        if got:
            tap(got, 2)
            continue
        lets = find(nodes, "Let's go", "Let’s go")
        if lets:
            if not onboarding.lets_back:
                onboarding.lets_back = True
                log("dialog Let's go: coba back")
                shell("input keyevent 4")
                time.sleep(3)
                shot("lets-go-back")
            else:
                tap(lets, 5)
                shot("lets-go-tap")
            continue
        year, ynode = selected_year(nodes)
        cont = find(nodes, "Continue", "Lanjutkan")
        if cont and find(nodes, "Birthday", contains=True) and not onboarding.age_done:
            onboarding.age_done = True
            # roda tanggal tidak terbaca dump: swipe batch kolom tahun,
            # cek Continue enabled tiap batch (cukup umur)
            for (y1, y2) in [(575, 855), (855, 575)]:
                enabled = False
                for batch in range(8):
                    for _ in range(8):
                        swipe(540, y1, 540, y2, 120, 0.3)
                    shot(f"age-gate-{y1}-{batch}")
                    nodes = dump()
                    cont = find(nodes, "Continue", "Lanjutkan")
                    log(f"age gate y{y1} batch{batch} continue_enabled={bool(cont and cont['enabled'])}")
                    if cont and cont["enabled"]:
                        enabled = True
                        break
                if enabled:
                    break
            nodes = dump()
            cont = find(nodes, "Continue", "Lanjutkan")
            if cont and cont["enabled"]:
                tap(cont, 5)
            continue
        if year and cont:
            if year > 2007:
                # geser roda tahun turun (swipe ke bawah = tahun berkurang)
                swipe(ynode["cx"], ynode["cy"] - 140, ynode["cx"], ynode["cy"] + 140, 160, 1)
                nodes2 = dump()
                year2, _ = selected_year(nodes2)
                log(f"  tahun {year} -> {year2}")
                if year2 and year2 > year:
                    # arah kebalik: pakai swipe ke atas seterusnya
                    for _ in range(40):
                        y, yn = selected_year(dump())
                        if y is None or y <= 2000:
                            break
                        swipe(yn["cx"], yn["cy"] + 140, yn["cx"], yn["cy"] - 140, 160, 1)
                continue
            tap(cont, 4)
            continue
        # layar onboarding lain
        for label in ("Get started", "Mulai", "Skip", "Lewati", "Not now", "Nanti saja", "Deny", "Don't allow",
                      "Start watching", "Mulai menonton", "Next", "Berikutnya",
                      "Confirm", "Konfirmasi", "Agree", "Setuju", "OK"):
            n = find(nodes, label)
            if n and n["enabled"]:
                tap(n, 3)
                break
        else:
            if find(nodes, "LIVE") or find(nodes, "For You", "Untuk Anda", "Following", "Mengikuti"):
                log("feed tercapai")
                return True
            shot(f"onboarding-stuck-{i}")
            time.sleep(3)
    return False

def enter_live():
    for attempt in range(4):
        nodes = dump()
        if chip_node(nodes):
            return True
        live_tab = find(nodes, "LIVE")
        if live_tab and attempt == 0:
            tap(live_tab, 6)
            shot("live-tab")
            nodes = dump()
            if chip_node(nodes):
                return True
        # tap thumbnail live: node clickable besar di area atas-tengah
        cands = [n for n in nodes if n["clickable"] and n["w"] > 200 and n["h"] > 200
                 and 150 < n["cy"] < 1000]
        cands.sort(key=lambda n: (n["cy"], n["cx"]))
        if cands:
            pick = cands[min(attempt, len(cands) - 1)]
            tap(pick, 8)
        else:
            tap_xy(180 + attempt * 180, 420, 8, "thumbnail-live")
        shot(f"live-room-{attempt}")
        nodes = dump()
        if chip_node(nodes):
            return True
        # mungkin kena dialog login: cari tutup/skip
        for label in ("Get started", "Mulai", "Skip", "Not now", "Log in later", "Nanti saja"):
            n = find(nodes, label)
            if n:
                tap(n, 3)
                break
        shell("input keyevent 4")
        time.sleep(3)
    return chip_node(dump()) is not None

def main():
    verdict = []
    def v(line):
        verdict.append(line)
        log(line)

    shot("guest-awal")
    if not onboarding():
        v("LIVE_NOT_REACHED onboarding mentok")
        open(os.path.join(OUT, "live-verdict.txt"), "w").write("\n".join(verdict) + "\n")
        return 0
    shot("guest-feed")
    if not enter_live():
        v("LIVE_NOT_REACHED chip Rekam tidak ketemu")
        shot("live-gagal")
        open(os.path.join(OUT, "live-verdict.txt"), "w").write("\n".join(verdict) + "\n")
        return 0

    nodes = dump()
    chip = chip_node(nodes)
    v(f"chip_awal={chip['text']!r} @ {chip['cx']},{chip['cy']}")
    tap(chip, 3)
    shot("rekam-mulai")
    time.sleep(12)
    nodes = dump(); chip = chip_node(nodes)
    v(f"chip_rekam={chip['text'] if chip else None!r}")
    shot("rekam-15dtk")
    if not chip:
        v("LIVE_PAUSE_FAIL chip hilang saat rekam")
        open(os.path.join(OUT, "live-verdict.txt"), "w").write("\n".join(verdict) + "\n")
        return 0

    tap(chip, 3)  # pause
    nodes = dump(); chip = chip_node(nodes)
    pause_text_1 = chip["text"] if chip else None
    v(f"chip_pause={pause_text_1!r}")
    shot("pause-mulai")
    time.sleep(57)
    nodes = dump(); chip = chip_node(nodes)
    pause_text_2 = chip["text"] if chip else None
    v(f"chip_pause_60dtk={pause_text_2!r}")
    shot("pause-60dtk")
    timer_frozen = pause_text_1 is not None and pause_text_1 == pause_text_2
    v(f"timer_beku={timer_frozen}")

    if not chip:
        v("LIVE_PAUSE_FAIL chip hilang saat pause")
        open(os.path.join(OUT, "live-verdict.txt"), "w").write("\n".join(verdict) + "\n")
        return 0
    tap(chip, 3)  # resume
    time.sleep(12)
    nodes = dump(); chip = chip_node(nodes)
    v(f"chip_resume={chip['text'] if chip else None!r}")
    shot("resume-15dtk")
    if not chip:
        v("LIVE_PAUSE_FAIL chip hilang sesudah resume")
        open(os.path.join(OUT, "live-verdict.txt"), "w").write("\n".join(verdict) + "\n")
        return 0

    # tahan = berhenti
    log(f"long-press chip @ {chip['cx']},{chip['cy']}")
    swipe(chip["cx"], chip["cy"], chip["cx"], chip["cy"], 900, 10)
    shot("sesudah-berhenti")
    nodes = dump(); chip = chip_node(nodes)
    v(f"chip_selesai={chip['text'] if chip else None!r}")

    # cari MP4 hasil rekaman
    listing = shell("find /sdcard/Movies /sdcard/Download /sdcard/DCIM /sdcard/Pictures "
                    "-name '*.mp4' -mmin -30 2>/dev/null; ls -lt /sdcard/Movies /sdcard/Download 2>/dev/null | head -30")
    v("mp4_listing:\n" + listing)
    paths = [l.strip() for l in listing.splitlines() if l.strip().endswith(".mp4") and l.strip().startswith("/")]
    dur = None
    if paths:
        src = paths[0]
        adb("pull", src, os.path.join(OUT, "recording.mp4"))
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration,size",
             "-show_entries", "stream=codec_type,codec_name,width,height",
             "-of", "default=noprint_wrappers=1", os.path.join(OUT, "recording.mp4")],
            capture_output=True, text=True)
        v("ffprobe:\n" + (probe.stdout or probe.stderr))
        m = re.search(r"duration=([\d.]+)", probe.stdout or "")
        if m:
            dur = float(m.group(1))
    v(f"durasi_mp4={dur} (aktif ~30 dtk, dinding ~90 dtk)")
    ok = timer_frozen and dur is not None and 20 <= dur <= 45
    v("LIVE_PAUSE_OK" if ok else "LIVE_PAUSE_FAIL")
    open(os.path.join(OUT, "live-verdict.txt"), "w").write("\n".join(verdict) + "\n")
    open(os.path.join(OUT, "live-test.log"), "w").write("\n".join(LOG) + "\n")
    return 0

if __name__ == "__main__":
    try:
        rc = main()
    finally:
        open(os.path.join(OUT, "live-test.log"), "w").write("\n".join(LOG) + "\n")
    sys.exit(rc)
