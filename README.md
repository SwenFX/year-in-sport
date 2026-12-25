# Year in Sport

Macht aus deinem eigenen Strava-Export ein 16-Sekunden-Video (1080 x 1920) mit Karte, Zahlen und Musik. Alles läuft auf deinem Rechner.

**Am einfachsten:** Prompt von https://swenfx.github.io/year-in-sport/ kopieren und in Claude Code oder Codex einfügen.

**Von Hand** (Python 3.10+, Node 20+, ffmpeg und Google Chrome nötig):

```
pip install -r requirements.txt
npm ci
python jahr.py <Strava-Export.zip> --jahr 2026 --name MAX
```

Danach `config.json` anpassen: `name` und `orte` je Reise und Heimat (`orte` ist eine Liste aus `["STADT", Breite, Länge]`), `highlight.id` und `highlight.titel`. Optional ein Foto als `avatar.jpg` in den Ordner legen.

```
python jahr.py
node render.mjs bilder 2,7,9,12.5,14.8
node render.mjs video
```

**Privatsphäre:** Rund um Orte, an denen du mindestens dreimal gestartet oder angekommen bist, wird die Strecke im Umkreis von 500 m ausgeblendet (`privatzone_m`, weitere Zonen in `privatzonen` als `[Breite, Länge]`). Der Ort bleibt grob erkennbar. Kartenkacheln für deine Gegenden werden von OpenFreeMap und AWS geladen, deine Strecken werden nirgendwohin geschickt.

Karten: © OpenStreetMap, OpenMapTiles, OpenFreeMap, Natural Earth, Mapzen Terrain. Schrift: JetBrains Mono (OFL). Inoffizielles Fanprojekt, keine Verbindung zu Strava. Du darfst den Code frei nutzen und anpassen.
