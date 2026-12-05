# Druckfrisch – Projektkontext für Claude Code

Übergabe aus einem Claude-Chat vom 25.–27.11.2026. Diese Datei enthält alles, was man zum Weiterarbeiten braucht: Ziel, Entscheidungen, Hardware-Befunde, Stand des Codes und die nächsten Schritte.

## Arbeitsweise (wichtig)

- **Immer zuerst einen Plan vorlegen und erst umsetzen, wenn Holger ihn freigibt.**
- Sprache: Deutsch. UI-Texte für ein 8-jähriges Kind: einfach, freundlich, **nicht zu kindlich**.
- Nach jeder Änderung `APP_VERSION` in `app.js` **und** `VERSION` in `sw.js` gemeinsam hochzählen, sonst kommt das Update nicht aufs Tablet.
- Committen erst nach Freigabe.

### Sicherung und Testversion (seit 04.12.2026 – die App ist „Produktion“, die Tochter nutzt sie täglich)

1. **Sicherung vor jeder neuen Version:** Bevor eine Datei geändert wird, den aktuellen, live laufenden Stand nach `Versionen/<Version>/` kopieren (App-Dateien, Icons, `manifest.json`, `README.md`, `labor/`, `ki/`; nicht `Versionen/`, `beta/`, `CLAUDE.md`, `IDEEN.md`). Der Ordner bleibt lokal und wird **nicht** zu GitHub hochgeladen. Zurück im Notfall: Dateien aus dem Ordner hochladen, am Tablet „Jetzt aktualisieren“. Erste Sicherung: `Versionen/1.2.5/`.
2. **Testversion für größere Schritte:** Neue Versionen zuerst als vollständige App-Kopie in `beta/` bauen (eigene `sw.js`, eigener Service-Worker-Bereich `/beta/`). Holger lädt `beta/` hoch und testet am Tablet im Chrome-Tab unter `…/beta/`, die installierte App bleibt unverändert. Erst nach Freigabe die Dateien aus `beta/` ins Hauptverzeichnis übernehmen (vorher Schritt 1). Beta und App teilen sich auf dem Tablet `localStorage` und IndexedDB (gleiche Herkunft): Einstellungen, „Meine Drucke“ und Zauber-Zähler sind gemeinsam – neue Einstellungs-Schlüssel nur ergänzen, nie umbenennen oder umdeuten.
3. Kleine Korrekturen dürfen direkt ins Hauptverzeichnis (nach Schritt 1).
4. Bei GitHub beim Hochladen als Commit-Nachricht die Version eintragen (z. B. „Version 1.3.0“). Notfall-Reserve: GitHub → Commits → „Browse files“ → „Code → Download ZIP“ beim gewünschten Stand.

## Ziel

Eigene Web-App (PWA) für einen Bluetooth-Mini-Thermodrucker als Ersatz für die Hersteller-App „Fun Print“, die schlecht übersetzt und voller Werbung ist. Die App ist ein Geburtstagsgeschenk für Holgers 8-jährige Tochter (Geburtstag Anfang Dezember 2026).

- **Gerät:** Android-Tablet mit Chrome und Web Bluetooth.
- **Hosting:** GitHub Pages (HTTPS), installiert über „App installieren“.
- **Datenschutz:** kein Konto, kein Tracking, alles bleibt auf dem Gerät.
- **Name:** „Druckfrisch“ ist ein Arbeitstitel. Die Tochter kann den App-Namen im Eltern-Bereich ändern.

## Hardware: AgoDeo Mini (BLE-Name `MXW01`)

Befunde aus Testdrucken am 27.11.2026:

| Thema | Ergebnis |
| --- | --- |
| BLE-Name | `MXW01`, Service `0xAE30`, Charakteristiken `AE01` (Befehle), `AE02` (Notify), `AE03` (Bilddaten) |
| Druckbreite | **384 Punkte** (48 Byte/Zeile im 1-Bit-Modus). Testdruck mit 384 px füllt genau die Breite. Mit 576 px bricht jede Zeile um, das Bild erscheint doppelt und schräg. |
| „300 dpi“ laut Hersteller | Falsch. 203 dpi horizontal **und vertikal, in beiden Modi** (Labor 27.11.: 240-Zeilen-Balken = 30 mm in Schnell und HD). Es gibt keinen HD-Zeilenabstand. |
| HD-Modus | 4 Bit pro Punkt, 16 Graustufen, 192 Byte/Zeile. Funktioniert (Labor 27.11.), siehe Übertragung unten. Halbbytes nicht tauschen. |
| Hitze (Labor 27.11.) | **Schnell 70** (60 = Stufen am besten, Schrift etwas braun; ab 85 laufen dunkle Stufen zu). **HD 100** (Maximum; sichtbar erst ab Stufe ~6, bei 85 erst ab ~9). |
| HD-Graustufen | Der Drucker zeigt nur etwa Stufe 6–15. Die App legt deshalb 1…15 auf `hdFloor`…15 (Standard 6), 0 bleibt weiß. HD-Fotos wirken sonst flau und bräunlich. |
| Übertragung Mac (Labor 27.11.) | 192-Byte-Pakete kommen nicht an → Drucker wartet 60 s, `AA` mit `fc`. 96 Byte / 12 ms: Pakete gehen verloren (Bild ab Mitte um halbe Zeile versetzt, `AA` `fe`). 96 Byte / 30 ms: sauber. |
| Übertragung Tablet (27.11., **Zielgerät**) | Android sendet langsamer. 96/30: nur ~2 KB/s, Puffer läuft leer, Drucker bricht nach ~35 s ab (`AA fc`, Bild abgeschnitten). 192/10: abgeschnitten nach ~13 mm, dazu viele `AE 00`. **96 Byte / 10 ms: vollständig**, 634 Zeilen in 44 s, `AA 00 c8 c8`. Schnell: 48 Byte / 12 ms. |
| Flusskontrolle | `AE` mit `10` = Puffer voll, warten; `AE` mit `00` = weiter (wie beim klassischen Protokoll). Seit 1.0.2 wartet die App darauf (max. 3 s). |
| Fun-Print-Kamera | Verzerrt die Vorschau und schneidet auf 1:1 zu. Unsere App druckt das Originalformat. |

### MXW01-Protokoll (aus Community-Projekten, u. a. matheisenheim/agodeo-web-printer, ramos-adrian/catprinter, veli-ozturk/mxw01-sticker-printer)

- **Rahmen:** `22 21 <cmd> 00 <len lo> <len hi> <data…> <crc8(data)> FF`, CRC-8 mit Polynom 0x07.
- **Ablauf:** `A2` Intensität → `A1` Status → `A9` Druckauftrag → Bilddaten auf `AE03` → `AD` Daten fertig → auf `AA` (Druck fertig) warten.
- **A2 Intensität:** Wertebereich **0–100** (0x00–0x64), empfohlen **93** (0x5D).
- **A9 Druckauftrag:** `[Zeilen lo, Zeilen hi, 0x30, Modus]`. Drittes Byte **immer `0x30`**, auch bei 4 Bit (wie catprinter und mxw01-sticker-printer; `0xC0` wird angenommen, druckt aber nicht). Modus: `0x00` = 1 Bit, `0x02` = 4 Bit. Die Antwort `A9` mit `data[0] == 0` heißt OK.
- **AA Druck fertig:** Nutzdaten[0] `00` = fertig (z. B. `00 6f 6f`, `00 c8 c8`), sonst abgebrochen (`fc …` Puffer leer/Daten fehlen, `fe …` verlorene Pakete). **Kann schon während des Sendens kommen** – die App hört deshalb ab A9 mit, stoppt bei Abbruch und wartet nach `AD` höchstens 10 s.
- **AE:** Flusskontrolle, siehe Tabelle oben.
- Während des Drucks schickt der Drucker von sich aus `A1`-Status (Zustand 01, Temperatur steigt bis ~50 °C).
- **1 Bit:** LSB zuerst, Bit 0 ist das linke Pixel, 1 = schwarz.
- **4 Bit:** zwei Pixel pro Byte, **linkes Pixel im oberen Halbbyte**, 15 = schwarz, 0 = weiß.
- **Minimum:** 90 Zeilen pro Auftrag, kürzere Aufträge mit weißen Zeilen auffüllen.
- **Senden:** Schnell 48 Byte pro Write mit 12 ms Pause, HD 96 Byte mit 30 ms (siehe Übertragung oben).
- **A1 Status (Nutzdaten ab Byte 6):** `[0]` Zustand (0 bereit, 1 druckt, 2 Vorschub, 3 Auswurf), `[3]` Akku %, `[4]` Kopf-Temperatur °C, `[6]` 0 = OK, `[7]` Fehler (0x01/0x09 kein Papier, 0x04 überhitzt, 0x08 Akku schwach).

## Repository-Inhalt

| Datei | Inhalt |
| --- | --- |
| `index.html` | Alle Bildschirme: Start, Kamera, Gestalten, Drucken, Meine Drucke, Eltern-Bereich |
| `app.css` | Gestaltung nach dem Screendesign |
| `app.js` | App-Logik, Navigation, Einstellungen (`localStorage df_settings`), Verlauf (IndexedDB `druckfrisch`), Eltern-Sperre, Updates. `APP_VERSION = '1.0.0'` |
| `render.js` | Bildaufbereitung: Auto-Tonwerte, Looks (Foto, Comic, Umriss), Rasterung, 11 Rahmen (für 384 logische px gezeichnet, skaliert), Beschriftung, Sticker-/Rollenlayout mit Schneidelinie, Testdruck |
| `printer.js` | BLE: Einrichten, gefilterte Auswahl, `getDevices`-Autoconnect, Wiederverbinden. Protokolle klassisch (`51 78`) und MXW01 (`22 21`). Einstellungen in `localStorage df_printer` |
| `sw.js` | Service Worker, Network-first für eigene Dateien, Schriften im Cache. `VERSION = 'df-1.0.0'` |
| `manifest.json`, `icon-192.png`, `icon-512.png` | PWA-Installation |
| `README.md` | Nutzer- und Betriebsanleitung (Einrichtung, Updates, Fehlersuche) |
| `labor/index.html` | **Drucker-Labor**, eigenständige Testseite nur für MXW01 (siehe unten) |

Ältere Prototyp-Dateien („Katzendrucker“, eine einzelne `index.html` mit 384-px-Druck) sind überholt und können weg, falls sie noch im Repo liegen.

## Stand

**Arbeitsweise seit 27.11.:** Kein Git. Holger kopiert die Dateien manuell nach GitHub. Nach Änderungen sagen, welche Dateien hochzuladen sind. Version 1.1.0 erst, wenn am Tablet alles passt; Zwischenstände 1.0.x.

### Version 1.0.3 (27.11.2026) – gebaut, nicht am Gerät getestet

- Schön: `Render.forPrint(img, true, hdFloor)` rastert direkt auf die Druckerstufen 0 und `hdFloor`…15 (Floyd–Steinberg mit Palette). Tinte < 16 bleibt papierweiß, sehr helle Töne werden zwischen Weiß und `hdFloor` gerastert (kein grauer Hintergrund mehr). `printer.js` packt nur noch. Vorschau zeigt die Druckerstufen mit ihrer angenommenen Helligkeit.
- Rückmeldung Holger nach 1.0.2-Druck: Schön wird in den Mitteltönen schnell dunkel (Augen besser bei Schnell).

### Etappe 2 – Plan freigegeben am 27.11.2026, Umsetzung in drei Schritten

Druckteil gilt mit 1.0.4 als fertig („passt erstmal so“). Etappe 2 endet mit 1.2.0.
1. **1.1.1 Sticker – gebaut, im Browser getestet, nicht am Tablet.** `stickers.js`: 32 eigene SVG-Strichzeichnungen (viewBox 100, weiße Füllung, schwarze Linien), Kategorien Gesichter, Sprechblasen, Tiere, Deko. Reiter „Smileys“ im Editor. `ed.items` = `{kind:'sticker', id, x, y, s, r}` in logischen Koordinaten (Breite 384, Mitte, Größe, Drehung). `Render.compose({…, items})` legt sie nach Foto und Rahmen als reines Schwarz/Weiß darüber (`overlayItems`); Foto-Aufbereitung wird gecacht (`photoContent`). Bedienung: antippen = auswählen (nach vorne), ziehen, zwei Finger = drehen/größer, Mausrad (+Umschalt) am Computer, Papierkorb am Auswahlrahmen (`#sel`, nur Anzeige), Rückgängig für alles. Zeichnen per `requestAnimationFrame`.
   1.1.1 am Tablet getestet: passt. Holger wünschte zusätzlich Kackhaufen, Sonnenbrille, Daumen hoch → in 1.1.2 ergänzt (Gesichter bzw. Deko, jetzt 35 Sticker).
2. **1.1.2 Text – gebaut, im Browser getestet, nicht am Tablet.** Reiter „Text“: Eingabefeld (Tippen legt sofort einen Text an bzw. ändert den ausgewählten), „+ Neuer Text“, 6 Schriften (`Render.FONTS`: Bangers „Comic“, Permanent Marker „Filzstift“, Press Start 2P „Pixel“ ×0,7, Pacifico „Schwung“, Rubik Mono One „Block“ ×0,8, Gochi Hand „Handschrift“), Effekte Normal/Umriss/Negativ, Größenregler. Text = `{kind:'text', text, font, fx, x, y, s, r}`, `Render.itemSize` misst für Auswahlrahmen/Antippen. Zu breiter Text wird automatisch verkleinert (`fitText`, max. 368 logische px). Schriften per Google Fonts, beim Start einmal geladen → Service Worker legt sie in `df-fonts` ab (offline erst nach dem ersten Start mit Internet).
   1.1.3 (28.11.): Kamera-Vorschau „Wie gedruckt“ immer in Schön; Kopfzeile (`.bar`) auf allen Bildschirmen sticky.
3. **1.2.0 Text fertig – am Tablet getestet (28.11.): Banner passt.** Start-Kachel „Text“ freigeschaltet: öffnet Gestalten mit leerem weißem Blatt (800×500), Reiter Text, Tastatur geht auf (`ed.textMode`). Nur dort Umschalter „Zettel / Banner“ (`ed.banner`, mit Rückgängig). Banner = `Render.banner`: alle Texte hintereinander, Schrift und Effekt vom ersten Text, Buchstabenhöhe ≈ 72 % der Papierbreite, um 90° gedreht, Streifenlänge = Textlänge (z. B. „Happy Birthday Lena!“ ≈ 26 cm), gestochen schwarz/weiß. Lesen: Streifen quer halten, Anfang links. Im Banner kein Verschieben, keine Größe; Druck nur als Rolle (Sticker-Knopf gesperrt).

Weitere Ideen mit Design-Entwürfen: `IDEEN.md` (Zuschnitt, Sprechblase mit Freitext, Malen, Ausmalbild, Fotostreifen u. a.).

### Version 1.0.4 (27.11.2026) – am Tablet getestet: Schön mit guten Mitteltönen, passt

- Schön: Mitteltöne heller. Angenommene Dunkelheit einer Druckerstufe = t^`hdGamma` (Standard 0,6, unter „Erweitert“ „Schön: Mitteltöne“, 0,3–1,5). Wirkung bei hdFloor 6: Tinte 64 → Stufe 6 (vorher 8), 128 → 8 (vorher 10), 192 → 11 (vorher 13); Weiß und Schwarz unverändert.

### Version 1.0.2 (27.11.2026) – am Tablet getestet: beide Modi vollständig, Balken/Fenster ok

Nach dem ersten Tablet-Test von 1.0.1 (beide Modi drucken; Schön war bei 96/30 abgeschnitten, Fenster blieb offen, Balken hinkte):
- Standard Schön: 96 Byte / 10 ms. Flusskontrolle über `AE` (max. 3 s warten).
- `AA` ab A9 mithören; `00` = fertig, sonst Meldung „Das hat nicht ganz geklappt. Bitte nochmal drucken.“; ohne `AA` nach 10 s „Fertig“.
- Balken zählt nur Bildzeilen, danach „Gleich fertig …“. Vorschub Schön 1 cm (81 Zeilen), Schnell 1,5 cm.
- Log: Paketgröße/Pause, Sendedauer, KB/s, Anzahl Bremsungen, Fertig/Abbruch.

### Version 1.0.1 (27.11.2026) – am Tablet getestet, siehe 1.0.2

Umsetzung des 1.1-Plans mit den Labor-Ergebnissen:
- Bilder sind intern „Tinte“ 0–255 (`{ink,w,h}`). `Render.forPrint(img, hd)` macht daraus `{bits}` (Floyd–Steinberg, Schnell) oder `{lv}` 0–15 (Schön). Rahmen, Schrift, Schneidelinie immer schwarz. Comic und Umriss bleiben Schwarz-Weiß.
- Drucken-Bildschirm: Auswahl „Schön“ (weiche Grautöne, Standard) / „Schnell“ (`S.quality`), nur beim MXW01. Vorschau, Gestalten und Kamera zeigen den gewählten Modus.
- `printer.js`: A1 vor jedem Druck (Fehler → kindgerechte Meldung), Hitze 0–100, A9 mit `0x30`, Pakete/Pausen pro Modus (`pkFast/dlFast/pkHd/dlHd`), `hdFloor`, Status alle 60 s, Akku im Statuspunkt.
- Einstellungen neu: `width` (auto = 384 beim MXW01), `heatFast` 70, `heatHD` 100. Alte Schlüssel aus 1.0.0 werden ignoriert. Druckbreite und Übertragung unter „Erweitert“.
- Testdruck: Lineal + 16 Graustufen, einmal Schnell, einmal Schön, mit Erklärung im Eltern-Bereich.
- Fertig-Fenster: „Zum Start“ (springt direkt zur Startseite) und „Nochmal drucken“.
- „Meine Drucke“ speichert Graustufen-PNG; „Nochmal“ geht in beiden Modi.
- Offen: Test am Android-Tablet (Übertragungswerte, Bildwirkung HD/Schnell, Feinschliff `hdFloor` und Helligkeit).

### Version 1.0.0 (Etappe 1) – gebaut, am Gerät teilweise getestet

- **Start:** Kacheln Foto, Kamera und Text (Text als „bald“ gesperrt), Druckerstatus, letzte Drucke.
- **Kamera:** getUserMedia, Umschalter „Wie gedruckt“, Kamerawechsel, Galerie.
- **Gestalten:** Reiter Rahmen (11 Rahmen + Beschriftung) und Look (Foto, Comic, Umriss + Helligkeit + Zurücksetzen). Reiter Smileys und Text sind als „bald“ gesperrt. Rückgängig.
- **Drucken:** Rolle oder Sticker, Größen Klein/Mittel/Groß (Standard 30/50/80 mm), Anzahl 1–9, Vorschau, Fertig-Overlay.
- **Meine Drucke:** IndexedDB, max. 40 Einträge, „Nochmal“.
- **Eltern-Bereich:** Zahnrad 2 s halten, dann Rechenaufgabe oder PIN. Enthält Drucker einrichten, Autoconnect, Druckbreite, Testdruck, Hitze je Papier und Obergrenze, Sticker-Größen, App-Name, Akzentfarbe, Version und „Jetzt aktualisieren“, PIN, Erweitert (Protokoll, Paketgröße, Pause, Bitreihenfolge, Vergessen, Log).

### Bekannte Fehler in 1.0.0 (in 1.0.1 behoben)

1. **Druckbreite:** Standard ist 576 px. Für MXW01 muss es 384 sein.
2. **Hitze beim MXW01:** `printer.js` schickt bei `A2` den Wert `heat/100*255`. Erlaubt sind 0–100, deshalb druckt alles zu dunkel.
3. **A9 beim MXW01:** Bytes pro Zeile sind fest `0x30`, Modus fest `0x00`. Es gibt keinen 4-Bit-Modus.
4. **Übertragung:** Daten gehen in 128-Byte-Stücken statt zeilenweise.
5. **Status:** A1-Status (Akku, Fehler) wird nicht ausgewertet.

### Drucker-Labor (`labor/index.html`) – am 27.11. am Mac mit dem Drucker getestet (Ergebnisse siehe Hardware-Tabelle)

Seit 27.11. mit Einstellung „HD: A9-Zeilenbyte“ (Standard `0x30`), Klartext-Log für A9/AA und mindestens 90 s Wartezeit auf AA. Für HD Paketgröße 96 und Pause 30 einstellen.

Mit simuliertem Drucker geprüft. Funktionen:
- Verbinden (Filter `namePrefix: 'MXW'`) mit Status-Anzeige
- Kalibrier-Streifen in Schnell und HD: Lineal, 16 Graustufen, senkrechter Balken von 240 Zeilen (= 30 mm bei 203 lpi). Ein Eingabefeld rechnet aus der gemessenen Länge die Zeilen pro Zoll aus.
- Hitze-Reihe
- Testfoto in beiden Modi mit Helligkeit, Gamma und Rasterwahl
- Einstellungen: Hitze, HD-lpi, Halbbytes tauschen, Bitreihenfolge, Paketgröße, Pause
- Log mit Kopieren-Knopf

**Ausstehende Rückmeldung von Holger:**
- gemessene Balkenlänge in Schnell und in HD
- beste Hitze
- ob „Halbbytes tauschen“ nötig war
- Fotos der Drucke

## Nächste Schritte

### Druckfrisch 1.1 (Plan mit Holger abgestimmt, Umsetzung nach den Labor-Ergebnissen)

1. **Schalter „Schön“ / „Schnell“ auf dem Drucken-Bildschirm** (nicht im Eltern-Bereich), neben Rolle/Sticker. „Schön“ = HD mit 4 Bit und 16 Graustufen, „Schnell“ = 1 Bit gerastert. Die Vorschau zeigt den jeweiligen Modus. Nur sichtbar, wenn der Drucker HD kann (MXW01). Beide Modi haben laut Holger ihre Berechtigung.
2. **Druckbreite:** bei MXW01 automatisch 384 px. Die Auswahl wandert nach „Erweitert“.
3. **Hitze:** Bereich 0–100, Startwert 93 oder der Wert aus dem Labor. Die Obergrenze entfällt. Der Testdruck bekommt 16 Graustufen. Holger kann die Hitze selbst nicht einschätzen, deshalb hilft der Testdruck mit einer Erklärung im Eltern-Bereich.
4. **HD-Zeilenabstand:** Einstellung unter „Erweitert“ (203 oder 300 Zeilen pro Zoll), festgelegt nach der Messung im Labor. Sie wirkt auf Seitenverhältnis und Sticker-Längen im HD-Modus.
5. **Schnell-Modus heller:** Fotos vor dem Rastern aufhellen bzw. Gamma anpassen, gegen Punktzuwachs auf Thermopapier.
6. **Übertragung:** zeilenweise mit ca. 12 ms Pause, mindestens 90 Zeilen.
7. **Status:** Akku neben „Drucker bereit“ anzeigen, kindgerechte Meldungen bei leerem Papier, Überhitzung oder schwachem Akku.
8. **Pipeline:** `render.js` soll neben 1-Bit-Daten auch Graustufen (0–15) liefern. Rahmen und Schrift immer 15 (schwarz), Foto-Inhalt im HD-Modus ungerastert.
9. **Version** auf 1.1.0 setzen.

### Etappe 2 (bis zum Geburtstag gewünscht)

- **Smileys und Sticker aufs Bild:** antippen, ziehen, mit zwei Fingern drehen und vergrößern, Kategorien Gesichter, Sprechblasen, Tiere, Deko. Eigene Schwarz-Weiß-Linien-SVGs, z. B. auf Basis von OpenMoji-Outlines (CC BY-SA). Rückgängig.
- **Text in witzigen Schriften:** Bangers, Permanent Marker, Press Start 2P, Pacifico, Rubik Mono One, Gochi Hand (offline cachen). Effekte Normal, Umriss, Negativ und Banner (quer über einen langen Streifen). Größenregler. Start-Kachel „Text“ freischalten.
- Kontrast-Regler: bewusst **weggelassen**. Es gibt Look-Voreinstellungen plus Helligkeit.

### Etappe 3 – KI-PoC (28.11.2026, gebaut, nur mit simuliertem Worker getestet)

Entscheidung: **Cloudflare Workers AI** (Holger hat ein Konto) statt Pollinations. Pollinations erlaubt seit 01.11.2026 keine `pk_`-Schlüssel mehr für Aufrufe, `sk_`-Schlüssel gehören nicht in Browser-Code. Cloudflare: 10.000 Neurons/Tag gratis, Schlüssel bleiben im Worker.
- `ki/worker.js`: Cloudflare Worker. Binding `AI` (Pflicht), Secret `APP_TOKEN` (Header `x-app-token`), Variable `ALLOWED_ORIGINS` (CORS), optional KV `LIMITS` + `DAILY_LIMIT`. `GET /health`, `POST /generate` `{prompt, suffix, translate, model, steps, seed}` → `{image (data-URL), prompt, translated, model, seed, ms}`. Übersetzung DE→EN mit `@cf/meta/m2m100-1.2b`. Modelle: `flux-1-schnell` (Standard, steps 1–8), `lucid-origin`, `phoenix-1.0` (Test, 768×1024). Wortfilter (Wortanfänge, DE/EN, auch nach Übersetzung) → `{error:'blocked', word}` – prüft **nur den Kinder-Prompt**, nicht die Ergänzungen (die enthalten z. B. „nothing scary“). FLUX.1 schnell lehnt `seed` ab (Fehler 5006) → kein seed; lehnt ein Modell eine Einstellung ab, wiederholt der Worker ohne sie (`dropped`). Einrichtungsfehler bei Holger: Repo-Name in `ALLOWED_ORIGINS` → „Failed to fetch“.
- Am Tablet getestet (28.11.): alle drei Modelle laufen, **FLUX.1 schnell gefällt Holger**. Problem: m2m100 übersetzt schlecht („Nilpferd“ → „Nile horse“ → Pferdebild).
- Übersetzung seither: `translate` = `off` | `simple` (m2m100) | `smart` (Sprachmodell übersetzt genau, Standard) | `vivid` (übersetzt + schmückt zu Bildbeschreibung aus, max. 35 Wörter). Sprachmodell `@cf/meta/llama-3.3-70b-instruct-fp8-fast`, Fallback `llama-3.1-8b-instruct`, überschreibbar mit Variable `TRANSLATE_MODEL`. Neuer Endpunkt `POST /translate` (zählt nicht zum Limit); `/generate` nimmt `english` (von Hand korrigiert) an. Testseite: Umschalter, „Erst übersetzen“ mit änderbarem Feld, „Verstanden als: …“ unter dem Bild.
- Tablet-Test 29.11.: „Klug“ (Llama 3.3 70B, ~0,5 s) übersetzt „Nilpferd … Gartentor“ richtig. „Ausschmücken“ war zuerst kaum länger; nach der Anpassung (20–35 Wörter, 2–3 Details) kamen Farbwörter dazu → buntes Bild trotz „Thermodruck“. Jetzt: Ausschmücken nennt nie Farben (außer das Kind nennt sie); enthält die Ergänzung „black and white“/„line art“/„coloring book“, beginnt der Prompt mit „Black and white illustration:“. Fallen beide Sprachmodelle aus, übersetzt m2m100 als Notfall.
- `ki/index.html`: eigenständige Testseite, kein Druck. Worker-Adresse/Token in `localStorage df_ki`. Spracheingabe per Web Speech API (`de-DE`, läuft über Google), Schalter „Auf Englisch übersetzen“, 9 Ergänzungen als Schalter mit änderbarem Text (Kindgerecht, Familienfreundlich, Thermodruck an; Ausmalbild, Comic, Strichmännchen, Sticker, Kinderzeichnung, Pixel-Art), eigene Ergänzung, Anzeige des fertigen Prompts, Modellwahl, „Nochmal anders“, Ansicht Original / „Wie gedruckt“ Schön/Schnell (nutzt `../render.js`), Verlauf der Sitzung, Log.
- `ki/ANLEITUNG.md`: Einrichtung im Cloudflare-Dashboard und Fehlertabelle.
- Offen: echter Test mit Holgers Worker; Bildwirkung der Ergänzungen auf Thermopapier; später Integration in die App (Eltern-Freigabe, Tageslimit, Ausgabe-Prüfung).

### Etappe 3 – Zauberbilder in der App (Plan freigegeben 29.11.2026)

Entscheidungen: Freigabe-Art **A** (Eltern schalten einmal frei + Tageslimit, keine Freigabe pro Bild). Sprechen per **Knopf gedrückt halten** (Walkie-Talkie). Einstellungen wie im PoC: FLUX.1 schnell, 4 Schritte, Übersetzung „Klug + ausschmücken“, Ergänzungen Kindgerecht + Thermodruck.
1. **1.2.1 – gebaut, im Browser mit simuliertem Worker getestet, nicht am Tablet.** Kachel „Zaubern“ (lila, Zauberstab; nur sichtbar wenn `S.magicOn` und `S.magicUrl`; Startseite dann 2×2 über `.tiles.four`). Bildschirm `#s-magic`: runder Sprechknopf (`pointerdown` startet Web Speech `de-DE` continuous, `pointerup`/`pointercancel`/Finger rutscht raus → `stop()`, < 0,5 s → `abort()` + Hinweis), Textfeld, „Zaubern“, Warte-Animation, Ergebnis als Druckvorschau, eigener deutscher Satz darunter, „Nochmal anders“, „Das nehme ich“ → `openEditor`. Kindgerechte Meldungen (gesperrtes Wort, Limit, offline, nicht erreichbar). Eltern-Karte „Zauberbilder (KI)“: Ein/Aus, Worker-Adresse, App-Token, Testen, Bilder pro Tag (Standard 10, gezählt in `S.magicCount`), Übersetzung, Ergänzungen (Schalter), eigene Ergänzung, zuletzt gezaubert. Einstellungen in `df_settings` (`magicOn, magicUrl, magicToken, magicLimit, magicTr, magicPresets, magicExtra, magicCount, magicLast`).
   **1.2.2:** Sprechen ging in der installierten App (Android) nicht. Umbau: `continuous=false`, solange der Finger drauf ist wird nach jeder Pause neu gestartet und Text gesammelt (`sp.text`); bei `not-allowed`/Startfehler → Hinweis „einmal kurz antippen“, der `click` holt die Freigabe über `getUserMedia` (Android erlaubt das Mikrofon erst nach vollständigem Antippen). Eltern-Karte zeigt „Spracheingabe – letzte Ereignisse“ (`sp.diag`). Beim Öffnen von „Zaubern“ sind Feld und altes Bild leer (Wunsch Holger). Mit simulierter Android-Erkennung getestet, nicht am Tablet.
   **1.2.3:** Schritte im Eltern-Bereich einstellbar („Qualität (Schritte)“, 1–8, `S.magicSteps`, Standard **4**). Beobachtung Holger: Bilder im KI-Labor wirken besser als in der App – dort waren 8 Schritte eingestellt und die Ansicht „Original“, die App zeigt die Druckvorschau. FLUX.1 schnell zählt schlecht (8 Kinder → 6, mit 8 Schritten 7). Cloudflare-Gratiskontingent (10.000 Neurons/Tag) war am 29.11. nach ~45 Aufrufen aufgebraucht (v. a. Leonardo-Modelle, 8 Schritte, Llama 70B) → Holger hat **Workers Paid** abgeschlossen.
   **1.2.4 – gebaut, im Browser getestet, nicht am Tablet:** Linien dicker (Wunsch Holger): `Render.thicken(img, level, printW)` = Minimum-Filter, Stärke in Druckpunkten (0 normal / 1 dicker = Standard / 2 sehr dick, `S.magicLines`, Eltern „Linien“; ~50 ms bei 1024²), auch im KI-Labor als Auswahl „Linien“ für „Wie gedruckt“. Ergänzung „Thermodruck“ jetzt „very thick bold black outlines like a thick marker, few details …“ (App und KI-Labor). Protokoll der letzten 10 Zauber-Anfragen in der Eltern-Karte (`S.magicLog`: Zeit, Satz, Übersetzung, via, Dauer, Schritte bzw. Fehler/gesperrtes Wort, „Liste leeren“; ersetzt `magicLast`). Eltern-Karte „App“: „Meine Drucke – Alle löschen“ mit Sicherheitsabfrage (`DB.clear`, Einstellungen bleiben). Schließen-Knopf (✕) oben auf der Startseite: `window.close()`, sonst Hinweis auf Wischgeste/Zurück-Taste.
   **1.2.5 + Worker:** Schutz erweitert (Wunsch Holger). Wortfilter jetzt `STEMS` (Wortanfang) + `WORDS` (ganzes Wort, z. B. war/kill/gun/tit, damit „warm“, „killer whale“, „title“ erlaubt bleiben); neu Geschlechtsteile (Fach- und Kinderwörter DE/EN). **Bikini und Po/Popo erlaubt.** Zweite Stufe: **Llama Guard** (`@cf/meta/llama-guard-3-8b`) prüft Übersetzung bzw. Satz des Kindes (nicht die Ergänzungen) → `{error:'blocked', word:'', reason:'safety'}`; Variable `SAFETY_CHECK=off` schaltet ab; ist Guard nicht erreichbar, geht es ohne weiter. App-Protokoll zeigt „gesperrt (Wortfilter: „…“)“ bzw. „gesperrt (KI-Sicherheitsprüfung)“.
2. **1.3.0 – am 04.12. aus `beta/` (beta4, am Tablet getestet) ins Hauptverzeichnis übernommen** (Holgers Freigabe). Vorheriger Live-Stand gesichert in `Versionen/1.2.5/`. Hauptverzeichnis = Beta bis auf `APP_VERSION '1.3.0'`, `sw.js` (`VERSION 'df-1.3.0'`, PROD-Aufräumfilter) und `manifest.json` (Name „Druckfrisch“, `orientation: any`). **Am 04.12. hochgeladen, läuft am Tablet.** Sicherung des Live-Stands: `Versionen/1.3.0/`.
3. **1.3.1 (04.12.) – direkt im Hauptverzeichnis (Wunsch Holger), im Browser getestet, nicht am Tablet.** Sicherung davor: `Versionen/1.3.0/`.
   - Drucken-Bildschirm: Regler **„Helligkeit“** (`#pr-bright`, `pr.bright` −50…50, beim Öffnen wieder 0). Wirkt auf das fertige Bild über `prComp` = `Render.lighten(pr.comp(w), b)`: Kurve Tinte^(2^(b/50)), nur Mitteltöne, Weiß/Schwarz bleiben. Gilt auch für „Nochmal“ und Zauberbilder; „Meine Drucke“ speichert mit Helligkeit.
   - „Meine Drucke“: Papierkorb oben rechts im Bild (56 px), löscht sofort ohne Nachfrage; `toast(msg, ms, {label, fn})` zeigt 6 s „Rückgängig“ (legt den Eintrag mit `DB.put` wieder an).
   - **1.3.2 (05.12.)**, Sicherung davor `Versionen/1.3.1/`: „Meine Drucke“ im Querformat 4 statt 6 Karten pro Reihe (am Tablet passte „Nochmal“ nicht in die schmalen Karten).
   - **Querformat** (`@media (orientation: landscape) and (min-width: 900px)` am Ende von `app.css`): `#app` bis 1600 px breit; Start 4 Kacheln in einer Reihe + „Meine Drucke“ 6er-Reihe; Kamera Sucher links, Bedienleiste senkrecht rechts; Gestalten Vorschau links (Größe per `fitEditPreview()`), Panel rechts scrollt in sich; Drucken Vorschau links, Optionen rechts (`.print-body{display:contents}`); Zaubern Wunsch links, Bild rechts; Eltern zweispaltig. Alle Kinder-Bildschirme ohne Scrollen bei 1280×800. Design-Entwurf: https://claude.ai/artifact/AougmDRF7CXSjRXpiSjRnA
   - **Längs drucken:** Tablet beim Drucken quer (`matchMedia('(orientation: landscape)')`) und Bild breiter als hoch → `lengthwise(comp)` komponiert in passender Breite und dreht per `Render.rotateCW` (wie Banner: Streifen quer, Anfang links). Vorschau bleibt aufrecht (Wunsch Holger). Banner ausgenommen. „Meine Drucke“ speichert das aufrechte Bild.
   - **Griffe** am Auswahlrahmen: Papierkorb oben rechts, Größe (⤡) unten rechts, Drehen (↻) unten links, je 56 px, Symbole bleiben aufrecht (`--r`), Drehen rastet bei 0/90/180/270° ein (±0,1 rad), Rückgängig. Rahmen mind. 96 px. Zwei Finger gehen weiter.
   - beta2: Text-Kachel im Querformat war höher (geerbte `min-height` aus `.tiles.four .tile.wide`) → behoben.
   - beta3: Eltern „Hitze und Papier“ → Schalter **„Stickerpapier verwenden“** (`S.stickerPaper`, Standard an; `false` = immer Rolle, „Rolle / Sticker“ und Sticker-Größen ausgeblendet, Titel „Fertig zum Drucken?“, gilt auch für „Nochmal“ aus Meine Drucke).
   - beta4: Eltern „App“ → Zeile **„Kamera liefert“**: tatsächliche Auflösung je Kamera (`S.camInfo` = `{environment|user: {w,h,quer,at}}`, gespeichert beim Kamerastart per `noteCamera`), mit Seitenverhältnis und Haltung. Angefordert wird weiter `ideal 1920×1440` (4:3). Tablet: Samsung Galaxy Tab A11+ – gemessen 04.12.: Rückseite 1920 × 1440 (quer), Vorderseite 1440 × 1920 (hochkant), beide 4:3 und richtig mit der Haltung gedreht → keine Änderung nötig.
   - `manifest.json`: `"orientation": "any"` (vorher `portrait` – sperrt die installierte App eigentlich aufs Hochformat). Beta: Name „Druckfrisch Beta“, `sw.js` mit `VERSION 'df-beta-1.3.0'`, räumt nur `df-beta-*`-Caches auf.
   - **Übernahme nach PROD** (nach Holgers Freigabe): neue Sicherung nur falls Hauptverzeichnis sich seit `Versionen/1.2.5/` geändert hat; dann `index.html, app.css, app.js, render.js, printer.js, stickers.js` aus `beta/` ins Hauptverzeichnis; dort `APP_VERSION '1.3.0'`, `sw.js` `VERSION 'df-1.3.0'` (Aufräum-Filter der PROD-`sw.js` unverändert lassen), `manifest.json` nur `orientation` → `any` (Name bleibt). Holger lädt diese Dateien hoch (Commit „Version 1.3.0“), am Tablet „Jetzt aktualisieren“; das Manifest übernimmt Android beim nächsten App-Update, notfalls App neu installieren. Offen: kindgerechte Meldung bei Fehler 4006 (Kontingent), Leonardo im KI-Labor als teuer markieren/entfernen. FLUX.2 nicht gewünscht (Holger, 29.11.) – FLUX.1 schnell bleibt.

### Etappe 3 (ursprüngliche Notiz)

KI-Bilder im Comic- oder Strichmännchen-Stil, nur mit Freigabe durch die Eltern, mit Tageslimit und Kinderschutzfilter. Der Prototyp nutzte Pollinations. Anonym gab es 403-Fehler, deshalb einen eigenen Schlüssel von enter.pollinations.ai einplanen (Parameter `key`, Endpunkt `gen.pollinations.ai/image/…`).

## Design

- **Screendesign** (9 Tablet-Bildschirme 800 × 1280): https://claude.ai/artifact/7VHedJgwB5TQXQ478xXyC7
- **Konzept-Dokument** (Funktionsumfang, Skribbles, Technik, Fahrplan): https://claude.ai/artifact/2a98QukVqRXEG3b2rhZ7kN
- **Farben:** Hintergrund `#f6f3ec`, Text `#1d1b18`, Akzent Pink `#ff2d87` (Aktion, Auswahl, Drucken-Knopf, Schneidelinie), Blau `#2f5bff` (Navigation, aktive Reiter, Weiter), Türkis `#19d3c5` (Kamera-Kachel, Nebenakzente). Die Akzentfarbe ist im Eltern-Bereich wählbar (Pink, Türkis, Lila `#7a5af8`, Blau).
- **Schrift:** Lexend (gut lesbar für Leseanfänger).
- **Prinzipien:** ein Schritt pro Bildschirm, Symbol plus Wort, Tippflächen mindestens 56 px, Vorschau = Druck, nichts kann kaputtgehen (Rückgängig, keine Löschfragen), Erwachsenenkram hinter der Eltern-Sperre.
- **Bluetooth ohne Geräteliste für das Kind:** Eltern richten einmal ein. Danach gefilterte Auswahl mit genau einem Gerät, automatisches Wiederverbinden, `getDevices()` beim Start (ggf. Chrome-Flags `enable-web-bluetooth-new-permissions-backend` und `enable-experimental-web-platform-features`) und Verbinden beim Tippen auf „Drucken“.

## Testen

- Lokal: `python3 -m http.server 8000`, dann `http://localhost:8000` bzw. `/labor/`.
- Headless-Tests mit Playwright gehen, wenn man `navigator.bluetooth` und das `Printer`-Objekt mockt. Beim Labor reicht ein Mock-Gerät, das auf `A1`, `A9` und `AD` mit Notifications antwortet.
