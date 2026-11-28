# KI-Labor einrichten (Cloudflare Workers AI)

Der Worker ist ein kleines Programm bei Cloudflare. Er nimmt den Text aus der App an, prüft ihn, übersetzt ihn auf Wunsch ins Englische, lässt das Bild erzeugen und schickt es zurück. Die Zugangsdaten zu Cloudflare bleiben dabei bei Cloudflare. Die App und GitHub kennen nur die Worker-Adresse und ein selbst gewähltes App-Token.

**Kosten:** Workers AI hat ein Gratis-Kontingent von 10.000 „Neurons“ pro Tag. Ein Bild mit FLUX.1 schnell braucht nur wenige davon. Ist das Kontingent verbraucht, schlägt der Aufruf bis Mitternacht (UTC) fehl. Es wird nichts automatisch berechnet, solange kein bezahlter Plan aktiv ist.

## 1. Worker anlegen (im Browser, etwa 5 Minuten)

1. Auf [dash.cloudflare.com](https://dash.cloudflare.com) anmelden.
2. Links **Workers & Pages** → **Erstellen** (Create) → **Worker erstellen** → Vorlage „Hello World“.
3. Als Namen z. B. `druckfrisch-ki` eingeben → **Bereitstellen** (Deploy).
4. **Code bearbeiten** (Edit code): den ganzen Inhalt löschen, den Inhalt von `ki/worker.js` einfügen → **Bereitstellen**.

## 2. Workers AI anbinden

1. Im Worker: **Einstellungen** (Settings) → **Bindungen** (Bindings) → **Bindung hinzufügen** → **Workers AI**.
2. Variablenname: **`AI`** (genau so, Großbuchstaben) → speichern.

## 3. Absichern

Unter **Einstellungen** → **Variablen und Geheimnisse** (Variables and Secrets):

| Name | Typ | Wert |
| --- | --- | --- |
| `APP_TOKEN` | **Secret** (Geheimnis) | ein frei gewähltes Passwort, z. B. 20 zufällige Zeichen |
| `ALLOWED_ORIGINS` | Text | `https://DEINNAME.github.io,http://localhost:8000` (die Adresse deiner GitHub-Pages-Seite, ohne Pfad und ohne `/` am Ende) |

Danach den Worker einmal neu **bereitstellen**, falls Cloudflare das nicht automatisch macht.

> **Häufigster Fehler:** In `ALLOWED_ORIGINS` gehört **nur** `https://DEINNAME.github.io`, **ohne Repo-Namen** dahinter. Richtig: `https://deinname.github.io`. Falsch: `https://deinname.github.io/druckfrisch`. Die Herkunft einer Seite besteht nur aus Schema und Host, der Pfad gehört nicht dazu. Bei einem falschen Eintrag zeigt die Testseite nur „Failed to fetch“.

**Optional – Tageslimit:** Unter **Speicher & Datenbanken** → **KV** einen Namespace anlegen (z. B. `druckfrisch-limits`). Im Worker unter Bindungen eine **KV-Bindung** mit dem Namen **`LIMITS`** hinzufügen und eine Variable **`DAILY_LIMIT`** (z. B. `20`) setzen. Ohne diese beiden Einträge gibt es kein Limit.

## 4. Testen

1. Die Worker-Adresse steht oben im Worker, z. B. `https://druckfrisch-ki.DEINNAME.workers.dev`.
2. Die Dateien `ki/index.html` und `ki/worker.js` ins GitHub-Repo hochladen (Ordner `ki`). `worker.js` enthält keine Geheimnisse und darf ins Repo.
3. Am Tablet `https://DEINNAME.github.io/REPO/ki/` öffnen.
4. Abschnitt 1: Worker-Adresse und App-Token eintragen → **Verbindung testen**. Grüner Punkt = alles gut.
5. Etwas sagen oder schreiben → **Bild zaubern**.

## Fehlermeldungen

| Meldung | Ursache | Lösung |
| --- | --- | --- |
| App-Token stimmt nicht | Token in der Seite ≠ `APP_TOKEN` im Worker | in beiden gleich eintragen |
| Diese Seite ist im Worker nicht erlaubt | Adresse fehlt in `ALLOWED_ORIGINS` | genaue Adresse (Schema + Host) ergänzen |
| Im Worker fehlt das Workers-AI-Binding | Schritt 2 fehlt oder falscher Name | Bindung mit Namen `AI` anlegen |
| Failed to fetch | meist `ALLOWED_ORIGINS` falsch (z. B. mit Repo-Namen), sonst Worker-Adresse falsch oder nicht bereitgestellt | `ALLOWED_ORIGINS` ohne Pfad eintragen; `…/health` in der Adresszeile öffnen: `origin_not_allowed` = Worker läuft, „Hello World!“ = alter Code |
| Für heute sind alle Bilder verbraucht | eigenes Tageslimit oder Gratis-Kontingent erreicht | morgen wieder |

## Was der Worker prüft

- Nur Anfragen von erlaubten Seiten (`ALLOWED_ORIGINS`) mit richtigem App-Token.
- Ein einfacher Wortfilter (Deutsch/Englisch) gegen Gewalt, Nacktheit, Drogen und Gruseliges, auch nach der Übersetzung.
- Text höchstens 400 Zeichen, Ergänzungen höchstens 600.
- Optional ein Tageslimit.

**Wichtig:** Kein Anbieter prüft das fertige Bild automatisch. Deshalb ist für die spätere App eine Freigabe durch Erwachsene geplant.
