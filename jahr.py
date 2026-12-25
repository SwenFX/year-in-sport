"""Macht aus einem Strava-Export die Daten für das Video (web/daten.json, web/plan.js).

Erster Lauf:  python jahr.py <Export-ZIP oder -Ordner> --jahr 2026 --name MAX
              legt config.json mit Vorschlägen an und nennt die gefundenen Orte.
Danach:       config.json anpassen (Namen, Städte, Highlight) und nur noch: python jahr.py
"""
import argparse, csv, gzip, io, json, math, sys, urllib.request, zipfile
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).parent
CACHE, WEB, CONFIG = ROOT / "cache", ROOT / "web", ROOT / "config.json"
NE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson"
# Spalten des Exports über die Position, weil die Überschriften je nach Kontosprache anders heißen
ID, DATUM, NAME, TYP, DATEI, ZEIT, DIST, HM = 0, 1, 2, 3, 12, 16, 17, 20
DATUMSFORMATE = ["%d.%m.%Y, %H:%M:%S", "%b %d, %Y, %I:%M:%S %p", "%d %b %Y, %H:%M:%S", "%d/%m/%Y, %H:%M:%S", "%Y-%m-%d %H:%M:%S"]
# Reihenfolge zählt: "Skifahrt" ist kein Radfahren
ARTEN = [("SKI", ["ski", "snowboard"]), ("STRENGTH", ["weight", "gewicht", "kraft", "strength"]),
         ("RIDE", ["ride", "radfahr", "fahrt", "bike", "cycl", "vélo", "ciclis", "fiets"]),
         ("RUN", ["run", "lauf", "läuf", "course à pied", "corsa", "carrera"]), ("SWIM", ["swim", "schwimm", "natation"]),
         ("HIKE", ["hike", "wander", "randonn"]), ("WALK", ["walk", "spazier", "marche"])]


def km(a, b):
    (la, lo), (lb, lp) = a, b
    h = (math.sin(math.radians(lb - la) / 2) ** 2 +
         math.cos(math.radians(la)) * math.cos(math.radians(lb)) * math.sin(math.radians(lp - lo) / 2) ** 2)
    return 12742 * math.asin(math.sqrt(min(1, h)))


def art(typ):
    return next((k for k, w in ARTEN if any(x in typ.lower() for x in w)), "WORKOUT")


def datum(s):
    s = s.replace("\u202f", " ").replace("\xa0", " ").strip()
    for f in DATUMSFORMATE:
        try:
            return datetime.strptime(s, f).replace(tzinfo=timezone.utc).astimezone()
        except ValueError:
            pass
    sys.exit(f"Unbekanntes Datumsformat {s!r}: bitte in DATUMSFORMATE ergänzen.")


def zahl(s):
    s = (s or "").strip()
    if "," in s and "." not in s:
        s = s.replace(",", ".")
    return float(s.replace(",", "") or 0)


def spur(name, roh):
    """([(lat, lng)], indoor) aus FIT, GPX oder TCX."""
    if name.endswith(".gz"):
        roh = gzip.decompress(roh)
    if ".gpx" in name:
        return [(float(e.get("lat")), float(e.get("lon"))) for e in ET.fromstring(roh.strip()).iter() if e.tag.endswith("trkpt")], False
    if ".tcx" in name:
        w = lambda e, t: next(float(x.text) for x in e.iter() if x.tag.endswith(t))
        return [(w(e, "LatitudeDegrees"), w(e, "LongitudeDegrees")) for e in ET.fromstring(roh.strip()).iter() if e.tag.endswith("}Position")], False
    import fitdecode
    pts, indoor = [], False
    with fitdecode.FitReader(io.BytesIO(roh)) as r:
        for f in r:
            if not isinstance(f, fitdecode.FitDataMessage):
                continue
            if f.name == "session" and f.has_field("sub_sport"):
                indoor |= str(f.get_value("sub_sport")) in ("indoor_cycling", "virtual_activity", "treadmill", "indoor_running", "lap_swimming")
            if f.name == "record" and f.has_field("position_lat") and f.get_value("position_lat") is not None:
                pts.append((f.get_value("position_lat") * 180 / 2**31, f.get_value("position_long") * 180 / 2**31))
    return pts, indoor


def lesen(quelle, jahr):
    """Aktivitäten des Jahres mit Spur. Spuren liegen danach im Cache."""
    q = Path(quelle).expanduser()
    if q.is_dir():
        hol = lambda n: (q / n).read_bytes()
    else:
        z = zipfile.ZipFile(q)
        hol = z.read
    (CACHE / "spuren").mkdir(parents=True, exist_ok=True)
    alle = []
    for r in list(csv.reader(io.StringIO(hol("activities.csv").decode("utf-8-sig"))))[1:]:
        d = datum(r[DATUM])
        if d.year != jahr:
            continue
        a = dict(id=r[ID], start=d.isoformat()[:19], name=r[NAME], typ=art(r[TYP]), dist=zahl(r[DIST]), sec=zahl(r[ZEIT]), hm=zahl(r[HM]),
                 indoor=any(x in r[TYP].lower() for x in ("virtu", "indoor")), track=[])
        if r[DATEI]:
            c = CACHE / "spuren" / f"{r[ID]}.json"
            if not c.exists():
                try:
                    c.write_text(json.dumps(spur(r[DATEI], hol(r[DATEI]))), encoding="utf-8")
                except Exception as e:  # eine kaputte Datei soll nicht das ganze Jahr verhindern
                    print(f"Spur nicht lesbar, zählt nur mit Werten: {r[DATEI]} ({type(e).__name__}: {e})")
                    c.write_text("[[], false]")
            a["track"], ind = json.loads(c.read_text(encoding="utf-8"))
            a["indoor"] |= ind
        a["track"] = [] if a["indoor"] else [p for p in a["track"] if p[0] or p[1]]
        alle.append(a)
    alle.sort(key=lambda a: a["start"])
    return alle


def heimat(akt):
    """Mitte der häufigsten Startgegend (Raster ca. 10 km)."""
    n = Counter((round(a["track"][0][0], 1), round(a["track"][0][1], 1)) for a in akt)
    z = n.most_common(1)[0][0]
    return [round(z[0], 2), round(z[1], 2)]


def reisen(akt, heim):
    """Bis zu vier Gegenden mit den meisten Kilometern, die mehr als 60 km von zu Hause liegen."""
    gruppen = []
    for a in akt:
        s = a["track"][0]
        if km(s, heim) < 60:
            continue
        g = next((g for g in gruppen if km(g[0]["track"][0], s) < 70), None)
        gruppen.append([a]) if g is None else g.append(a)
    gruppen = sorted(gruppen, key=lambda g: -sum(a["dist"] for a in g))[:4]
    return sorted(gruppen, key=lambda g: g[0]["start"])


def privat(akt, extra, radius):
    """Zonen um jeden Startpunkt, der mindestens dreimal vorkommt (Zuhause, Arbeit), plus eigene aus config.json."""
    zonen = [tuple(p) for p in extra]
    rest = [a["track"][0] for a in akt] + [a["track"][-1] for a in akt]
    while rest:
        p = max(rest[:400], key=lambda p: sum(km(p, q) < .2 for q in rest))
        nah = [q for q in rest if km(p, q) < .2]
        if len(nah) < 3:
            break
        zonen.append(tuple(sum(x) / len(nah) for x in zip(*nah)))
        rest = [q for q in rest if km(p, q) >= .2]
    return lambda track: [p if all(km(p, z) * 1000 > radius for z in zonen) else None for p in track]


def teilen(track):
    """Trennt die Linie an Privatzonen und Aufzeichnungslücken über 1 km."""
    teile = [[]]
    for p in track:
        if p is None or (teile[-1] and km(teile[-1][-1], p) > 1):
            teile.append([])
        if p is not None:
            teile[-1].append(p)
    return [t for t in teile if len(t) > 1]


def vereinfachen(t, tol=0.012):
    """Douglas-Peucker, Toleranz in km."""
    k = math.cos(math.radians(t[0][0])) * 111.32
    xy = [(q * k, p * 110.57) for p, q in t]
    behalten, stapel = {0, len(t) - 1}, [(0, len(t) - 1)]
    while stapel:
        a, b = stapel.pop()
        (ax, ay), (bx, by) = xy[a], xy[b]
        n = (bx - ax) ** 2 + (by - ay) ** 2
        best, idx = tol, None
        for i in range(a + 1, b):
            x, y = xy[i]
            u = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / n)) if n else 0
            d = math.hypot(x - ax - u * (bx - ax), y - ay - u * (by - ay))
            if d > best:
                best, idx = d, i
        if idx:
            behalten.add(idx)
            stapel += [(a, idx), (idx, b)]
    return [t[i] for i in sorted(behalten)]


def karte():
    """Ländergrenzen einmal laden und auf Kürzel und Koordinaten eindampfen."""
    ziel = WEB / "laender.json"
    if not ziel.exists():
        print("Lade Ländergrenzen (Natural Earth, 13 MB) ...")
        roh = json.load(urllib.request.urlopen(NE, timeout=120))
        rund = lambda c: [rund(x) for x in c] if isinstance(c[0], list) else [round(c[0], 4), round(c[1], 4)]
        for f in roh["features"]:
            p = f["properties"]
            f["properties"] = dict(a=p["ADM0_A3"], n=(p["NAME"] if len(p["NAME"]) < 16 else p["ABBREV"] or p["NAME"]).upper())
            f["geometry"]["coordinates"] = rund(f["geometry"]["coordinates"])
        ziel.write_text(json.dumps(dict(type="FeatureCollection", features=roh["features"]), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    laender = []
    for f in json.loads(ziel.read_text(encoding="utf-8"))["features"]:
        g = f["geometry"]
        for poly in g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]:
            xs, ys = zip(*poly[0])
            laender.append((f["properties"], (min(xs), min(ys), max(xs), max(ys)), poly))
    return laender


def drin(x, y, ring):
    innen = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            innen = not innen
    return innen


def land(p, laender):
    y, x = p
    return next((e["a"] for e, (a, b, c, d), poly in laender if a <= x <= c and b <= y <= d and drin(x, y, poly[0]) and not any(drin(x, y, r) for r in poly[1:])), None)


def laender_von(akt, laender):
    n = Counter()
    for a in akt:  # Stichprobe von höchstens 40 Punkten je Strecke
        n.update({land(p, laender) for p in a["track"][::max(1, len(a["track"]) // 40)]} - {None})
    return [k for k, _ in n.most_common()]


def schwerpunkt(code, laender):
    poly = max((p for e, _, p in laender if e["a"] == code), key=lambda p: abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p[0], p[0][1:]))))[0]
    f = [(a[0] * b[1] - b[0] * a[1], a, b) for a, b in zip(poly, poly[1:])]
    s = sum(x[0] for x in f)
    return [round(sum((a[i] + b[i]) * w for w, a, b in f) / (3 * s), 2) for i in (0, 1)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("export", nargs="?")
    ap.add_argument("--jahr", type=int, default=date.today().year)
    ap.add_argument("--name", default="MY YEAR")
    o = ap.parse_args()
    neu = not CONFIG.exists()
    cfg = {} if neu else json.loads(CONFIG.read_text(encoding="utf-8"))
    if neu and not o.export:
        sys.exit("Beim ersten Lauf bitte den Strava-Export angeben: python jahr.py <ZIP oder Ordner> --jahr 2026 --name MAX")
    if neu:
        cfg = dict(export=str(Path(o.export).expanduser().resolve()), jahr=o.jahr, name=o.name.upper())
    akt = lesen(cfg["export"], cfg["jahr"])
    mit = [a for a in akt if len(a["track"]) > 10]
    if not mit:
        sys.exit(f"Keine Aktivitäten mit GPS-Spur in {cfg['jahr']} gefunden ({len(akt)} Aktivitäten insgesamt).")
    if neu:
        heim, hl = heimat(mit), max(mit, key=lambda a: a["dist"])
        cfg |= dict(heimat=dict(name="HOME", mitte=heim, orte=[]),
                    reisen=[dict(name=f"TRIP {i + 1}", mitte=[round(sum(a["track"][0][k] for a in g) / len(g), 3) for k in (0, 1)], orte=[]) for i, g in enumerate(reisen(mit, heim))],
                    highlight=dict(id=hl["id"], titel=hl["name"].upper()[:26]), privatzone_m=500, privatzonen=[])
        CONFIG.write_text(json.dumps(cfg, ensure_ascii=False, indent=1), encoding="utf-8")
    laender, heim, orte = karte(), cfg["heimat"]["mitte"], [r["mitte"] for r in cfg["reisen"]]
    HEIM = len(orte)
    if HEIM > 4:
        sys.exit("config.json: höchstens vier Reisen.")
    for a in akt:
        a["nah"] = a in mit and km(a["track"][0], heim) < 60
        nah = [] if a["nah"] or a not in mit else sorted((km(a["track"][0], m), i) for i, m in enumerate(orte) if km(a["track"][0], m) < 70)
        a["station"] = nah[0][1] if nah else HEIM
        a["highlight"] = a["id"] == str(cfg["highlight"]["id"])
    hl = next((a for a in mit if a["highlight"]), None)
    if not hl:
        sys.exit("config.json: highlight.id gehört zu keiner Aktivität mit GPS-Spur in diesem Jahr.")
    ohne = privat(mit, cfg["privatzonen"], cfg["privatzone_m"]) if cfg["privatzone_m"] else (lambda t: t)
    liste = lambda i: [a for a in mit if a["station"] == i and (i < HEIM or a["nah"])]

    def station(i, s):
        g = liste(i)
        if not g:
            sys.exit(f"config.json: Zu {s['name']} gehört keine Aktivität mit GPS-Spur.")
        dist = sum(a["dist"] for a in g) / 1000 or 1
        return dict(name=s["name"].upper(), mitte=[s["mitte"][1], s["mitte"][0]], laender=laender_von(g, laender)[:3],
                    orte=[[n.upper(), lo, la] for n, la, lo in s["orte"]], relief=round(min(1, max(.1, sum(a["hm"] for a in g) / dist / 12)), 2))

    stationen = [station(i, s) for i, s in enumerate([*cfg["reisen"], cfg["heimat"]])]
    aus = []
    for a in sorted(akt, key=lambda a: (a["station"], a["start"])):
        d, sport = date.fromisoformat(a["start"][:10]), a["typ"] not in ("STRENGTH", "WORKOUT") or a["dist"] > 0
        x = dict(tag=d.timetuple().tm_yday - 1, datum=d.strftime("%d.%m"), start=a["start"], sport=a["typ"] if sport else None, typ=a["typ"],
                 dist=a["dist"], sec=a["sec"], hm=a["hm"], indoor=a["indoor"] or (sport and a not in mit), station=a["station"], nah=a["nah"], highlight=a["highlight"],
                 teile=[[[round(q, 5), round(p, 5)] for p, q in vereinfachen(t)] for t in teilen(ohne(a["track"]))])
        x["nah"] &= bool(x["teile"])
        if a["highlight"]:
            x["titel"] = cfg["highlight"]["titel"].upper()
            if not x["teile"]:
                sys.exit("Das Highlight liegt ganz in der Privatzone: bitte ein anderes wählen.")
        aus.append(x)
    summe = dict(dist=sum(a["dist"] for a in aus), sec=sum(a["sec"] for a in aus), hm=sum(a["hm"] for a in aus), anzahl=len(aus), tage=len({a["tag"] for a in aus}))
    p = [q for t in next(x for x in aus if x["highlight"])["teile"] for q in t]
    codes = laender_von(mit, laender)
    namen = {e["a"]: e["n"] for e, _, _ in laender}
    out = dict(jahr=cfg["jahr"], tage=date(cfg["jahr"], 12, 31).timetuple().tm_yday, name=cfg["name"], ort=cfg["heimat"]["name"].upper(), heimat=[heim[1], heim[0]],
               summe=summe, stationen=stationen, laender=[dict(code=c, name=namen[c], mitte=schwerpunkt(c, laender)) for c in codes],
               hlLaender=laender_von([hl], laender), hlMitte=[sum(q[i] for q in p) / len(p) for i in (0, 1)], aktivitaeten=aus)
    (WEB / "daten.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    (WEB / "plan.js").write_text(f"export const REISEN = {HEIM};\n", encoding="utf-8")

    print(f"{cfg['jahr']}: {len(aus)} Aktivitäten, {summe['dist'] / 1000:.1f} km, {summe['hm']:.0f} hm, {summe['sec'] / 3600:.0f} h, {summe['tage']} aktive Tage, Länder {codes}")
    for i, s in enumerate(stationen):
        g = liste(i)
        print(f"  {s['name']}: Mitte {s['mitte'][1]}, {s['mitte'][0]}, {len(g)} Strecken, {sum(a['dist'] for a in g) / 1000:.0f} km, {g[0]['start'][:10]} bis {g[-1]['start'][:10]}")
    print(f"  Highlight: {hl['titel'] if 'titel' in hl else cfg['highlight']['titel']}, {hl['dist'] / 1000:.1f} km am {hl['start'][:10]}")
    print("Längste Strecken als Auswahl fürs Highlight:")
    for a in sorted(mit, key=lambda a: -a["dist"])[:8]:
        print(f"  {a['id']}  {a['start'][:10]}  {a['dist'] / 1000:6.1f} km  {a['name']}")


if __name__ == "__main__":
    assert abs(km((49, 8), (50, 8)) - 111.2) < 0.2
    assert [art(t) for t in ("Radfahrt", "Skifahrt", "Trail Run", "Krafttraining", "Hike", "Yoga")] == ["RIDE", "SKI", "RUN", "STRENGTH", "HIKE", "WORKOUT"]
    assert [len(t) for t in teilen([(49, 8), (49.004, 8), None, (49.006, 8), (49.007, 8), (49.03, 8)])] == [2, 2]
    assert zahl("12,5") == 12.5 and zahl("1,234.5") == 1234.5 and zahl("") == 0
    main()
