# Anreise-CO₂-Tracking

Erfasst die Anreise der Mitarbeitenden über Tablets an den Eingängen und zeigt
den CO₂-Ausstoß pro Tag und Jahr im Empfangsbereich an.

| Seite | Adresse | Zweck |
|---|---|---|
| Erfassung | `https://<server>/kiosk` | Tablets an den Eingängen: Name → Verkehrsmittel (Anmeldung mit einem Konto der Rolle `kiosk`, einmalig pro Tablet) |
| Anreise-Dashboard | `https://<server>/dashboard/commute` | Empfang: CO₂ tatsächlich vs. „alle mit dem Auto“, Ø g CO₂/km, Beteiligung, Verkehrsmittel-Anteile, Strecke mit Vergleichen, Flug-Vergleich, Rekorde |
| Verpflegungs-Dashboard | `https://<server>/dashboard/meals` | CO₂ der vegetarischen Verpflegung vs. Mischkost (tagesgenau aus dem Essensplan, sonst Pauschale), Bio-Anteil |
| PV-Dashboard | `https://<server>/dashboard/pv` | Sonnenstrom: aktuelle Leistung, Tagesverlauf, Jahresertrag, Eigenverbrauch, Einspeisung, vermiedenes CO₂ |
| (Startseite) | `https://<server>/` | leitet zum Anreise-Dashboard weiter |
| Selbsteintragung | `https://<server>/signup/<code>` | Mitarbeitende tragen Name (gern Spitzname) und Strecke selbst ein. Geheimer Link aus der Verwaltung, kein Passwort |
| Verwaltung | `https://<server>/admin` | Mitarbeitende, Strecken, Verkehrsmittel, Emissionsfaktoren, Essensplan, PV, Benutzer, CSV-Export (Anmeldung) |

Die alten Adressen `/dashboard/anreise`, `/dashboard/verpflegung`, `/eintragen/<code>` und `?empfang` leiten weiter.

## Datenschutz – was gespeichert wird

- **Gespeichert:** Stammdaten (Name, Gesamtstrecke hin + zurück) und je Tag und
  Verkehrsmittel nur **Summen**: Anzahl Anreisen, km, CO₂ und Vergleichswert.
- **Nicht gespeichert:** wer an welchem Tag womit gekommen ist. Der angetippte
  Name wird nur benutzt, um die Strecke nachzuschlagen, und dann verworfen.
  Es gibt keine Einzelbuchungen in der Datenbank. Der Server schreibt keine
  Zugriffsprotokolle.
- **Storno:** Damit eine Buchung 20 Sekunden lang rückgängig gemacht werden kann, hält der
  Server nur im Arbeitsspeicher eine zufällige Storno-Marke mit Tag, Verkehrsmittel, km und
  CO₂-Werten, ohne Name. Die Marke verfällt nach 30 Sekunden (20 s plus Puffer für die
  Übertragung) und geht bei einem Neustart verloren.
- **Schwelle für Tageswerte:** Die Anreisen des laufenden Tages erscheinen im Anreise-Dashboard
  erst, wenn mindestens 3 erfasst sind (in der Verwaltung einstellbar). Bis dahin fließen sie
  nirgends ein, auch nicht in Jahreswerte, Anteile, Verlauf oder Rekorde, und sind auch über die
  Schnittstelle nicht abrufbar. Das Dashboard zeigt dann „Stand: bis gestern“.
- **Einschränkung:** Ab der Schwelle wird jede weitere Buchung sofort sichtbar. Wer das Dashboard
  direkt vor und nach einer Buchung vergleicht, kann weiterhin auf diese eine Anreise schließen.
  Bei wenigen Personen sind außerdem Rückschlüsse aus den Summen möglich, etwa wenn nur eine
  Person mit dem Motorrad kommt.
- Anmeldung mit Benutzerkonten und Rollen (`admin`, `housekeeping`, `kiosk`). Jedes Tablet
  meldet sich einmal mit einem Konto der Rolle `kiosk` an und bleibt bis zu 400 Tage angemeldet,
  auch über Neustarts hinweg. Andere Anmeldungen laufen nach 12 Stunden ab. Die Hauswirtschaft
  (`housekeeping`) sieht in der Verwaltung nur den Essensplan.

## Berechnung

`CO₂ = Strecke (km, hin+zurück) × Faktor des Verkehrsmittels (g CO₂e/Pkm)`
`Vergleich = Strecke × Faktor des als „Vergleich“ markierten Verkehrsmittels (Standard: Auto (Verbrenner))`

Der CO₂-Wert wird beim Buchen mit dem dann gültigen Faktor festgeschrieben.
Spätere Faktoränderungen wirken nur auf neue Anreisen.

### Voreingestellte Faktoren (in der Verwaltung änderbar)

Quelle, soweit nicht anders angegeben: Umweltbundesamt, TREMOD 6.71B (10/2025), Bezugsjahr 2024,
g CO₂-Äquivalente pro Personenkilometer inkl. Energievorkette.

| Verkehrsmittel | g/Pkm | Herkunft |
|---|---|---|
| zu Fuß | 0 | keine direkten Emissionen |
| Fahrrad/E-Bike | 0 | keine direkten Emissionen, E-Bike-Strom vernachlässigt |
| Bus | 90 | UBA Linienbus Nahverkehr |
| Bus + Bahn | 67 | **Annahme:** je halbe Strecke Bus (90) und Eisenbahn Nahverkehr (44) |
| Auto (Verbrenner) | 230 | **abgeleitet, Alleinfahrt:** UBA Pkw 164 g/Pkm × 1,4 Personen/Pkw |
| E-Auto | 98 | **abgeleitet, Alleinfahrt:** UBA Elektro-Pkw 70 g/Pkm × 1,4 Personen/Pkw |
| Fahrgemeinschaft Auto | 115 | **abgeleitet:** 230 ÷ 2 Personen |
| Fahrgemeinschaft E-Auto | 49 | **abgeleitet:** 98 ÷ 2 Personen |
| Motorrad/Roller | 140 | **abgeleitet, kein UBA-Wert:** UK DESNZ 2024 Motorrad-Durchschnitt 114 g/km (nur direkte Emissionen) + ca. 25 % Vorkette (eigene Schätzung), 1 Person. Nur Roller < 125 cm³: ca. 105 (DESNZ klein 83 g/km + 25 %) |

Hinweis: Der UBA-Pkw-Wert (164 g/Pkm) unterstellt 1,4 Personen pro Auto. Da Pendler
meist allein fahren, wird er auf eine Person umgerechnet (164 × 1,4 ≈ 230 g/Pkm).
Das E-Auto wird genauso umgerechnet (70 × 1,4 ≈ 98 g/Pkm). Der Verbrenner-Wert gilt auch für den Vergleichsbalken „alle mit dem Auto“.

## Anreise-Dashboard

- **Heute / Jahr:** eingespartes CO₂, Balken tatsächlich vs. alle mit dem Auto, Ø g CO₂ pro km,
  heute die Beteiligung („erfasst X von Y“), im Jahr der Anteil klimafreundlicher Anreisen.
- **Verkehrsmittel:** Anteil an allen Anreisen des Jahres. Bewusst nur fürs Jahr, nicht pro Tag,
  damit sich einzelne Personen nicht erkennen lassen.
- **Gefahrene Strecke / Mit Muskelkraft:** Jahres-km mit anschaulichem Vergleich (Luftlinie).
  Die Vergleichslisten stehen in `server/src/commute/comparisons.ts`.
- **Eingespartes CO₂ als Flüge** ab München, einfache Strecke, pro Person. Näherung:
  Entfernung × 290 g/km (UBA Inlandsflug 2024) bzw. × 210 g/km (abgeleitet aus dem
  UBA-Beispiel Frankfurt–New York).
- **Ø g CO₂/km je Monat** als Verlauf, mit dem Vorjahresdurchschnitt als gestrichelter Linie
  (sobald Daten aus dem Vorjahr vorliegen).
- **Rekorde:** bester Tag nach Anteil klimafreundlich und längste Serie von Tagen mit
  mindestens 50 % klimafreundlich. Gezählt werden nur Tage mit mindestens 5 Anreisen;
  Tage ohne genug Daten (Wochenende) unterbrechen die Serie nicht.
- Welche Verkehrsmittel als „klimafreundlich“ bzw. „Muskelkraft“ zählen, ist in der Verwaltung
  einstellbar (Standard: zu Fuß, Rad, Bus, Bus + Bahn bzw. zu Fuß, Rad).

## Verpflegungs-Dashboard

### Essensplan (tagesgenau)

Den Hauswirtschafts-Monatsplan (Excel, .xlsx) unverändert unter Verwaltung → „Essensplan“
hochladen. Eine Datei darf mehrere Monate als Blätter enthalten. Ablauf:

1. **Hochladen und prüfen:** Jedes sichtbare Blatt mit einer Tageszeile 1, 2, 3, … ist ein Monat.
   - Monat: Feld „Monat:“, sonst aus dem Blattnamen (z. B. „Hauswirtschaftsplan Okt“).
   - Jahr: Feld „Jahr:“, sonst Jahreszahl im Blattnamen, sonst aus den Wochentagen unter der
     Tageszeile (Vorjahr, laufendes Jahr oder Folgejahr; eindeutig). Liegt das Jahr nicht im
     laufenden Jahr, erscheint ein Hinweis.
   - Zeilen über die Beschriftung in Spalte A: Anreise, Abreise, Frühstück, Mittagessen, Lunch,
     Kaffee, Kuchen, Abendessen, Brotzeit. Pflicht: Frühstück, Mittagessen, Abendessen.
     Leere Zellen zählen als 0.
   - Ein Blatt wird abgelehnt, wenn Tage fehlen, die Wochentage nicht passen oder eine Zelle
     keine ganze Zahl ≥ 0 enthält. Die übrigen Blätter lassen sich trotzdem übernehmen.
   - Die ältere Vorlage „Dienstplan Hauswirtschaft“ ohne Zeile „Lunch“ wird weiter erkannt;
     dort gilt Lunchpakete = Frühstück − Mittagessen.
2. **Vorschau:** Summen je Monat und alle Tage. Hinweise (kein Fehler) z. B. bei mehr Abreisen
   als Frühstück. Noch nichts gespeichert.
3. **Übernehmen:** Die Monate werden vollständig ersetzt.
4. **Korrigieren:** In der Liste der importierten Monate lassen sich einzelne Werte ohne neuen
   Upload ändern. Ein späterer Upload desselben Monats überschreibt diese Korrekturen; die
   Vorschau warnt davor.

Regeln:
- Nur Gäste; Essen der Mitarbeitenden (Reste) wird nicht gezählt.
- Das Dashboard zählt nur Tage bis heute. Tage ohne Einträge im Planmonat zählen als 0.
- CO₂ pro Mahlzeit = kg pro Verpflegungstag × Anteil der Mahlzeit. Voreinstellung: Frühstück
  25 %, Mittagessen 40 %, Lunchpaket 40 %, Abendessen 35 %, Brotzeit 25 %, Kaffee 3 %,
  Kuchen 8 %. Die Anteile sind Annahmen (grob nach Kalorien), keine belastbare Quelle, und in
  der Verwaltung änderbar.
- Kaffee und Kuchen zählen im Vergleich „mit Fleisch“ gleich, bringen also keine Ersparnis.

### Pauschale (Monate ohne Essensplan)

Einstellbar unter Verwaltung → „Verpflegung, Empfangsbildschirm & Datenschutz“:
Übernachtungen mit Vollpension pro Jahr (Standard 20.000), geschlossene Monate (Standard
Dezember), Bio-Anteil (Standard 50 %) und kg CO₂e pro Verpflegungstag. Der Jahreswert wird
gleichmäßig auf die Öffnungstage verteilt (je Gast Frühstück, Lunchpaket, Abendessen). Im
Dashboard steht in der Fußnote, welche Monate nach Plan und welche geschätzt sind.

Vergleich: vegetarisch 3,81 kg vs. Mischkost mit mittlerem Fleischkonsum 5,63 kg CO₂e pro Tag
(Scarborough u. a. 2014, *Climatic Change*, je 2.000 kcal). Für Bio wird bewusst kein
CO₂-Vorteil angerechnet, da die Studienlage pro kg Lebensmittel uneinheitlich ist; angezeigt
wird nur der Anteil.

## Empfangsbildschirm

Den Bildschirm auf `https://<server>/?reception` stellen. Dann wechseln Anreise- und
Verpflegungs-Dashboard automatisch (Standard alle 30 s, in der Verwaltung einstellbar, 0 = aus).
In der Kopfzeile zeigt ein Countdown, wann zum nächsten Dashboard gewechselt wird.
Ohne `?reception` bleibt jede Seite stehen.

## PV-Dashboard

Datenquelle ist die lokale **Fronius Solar API** des Wechselrichters (Fronius Verto Plus, mit
Fronius Smart Meter IP). Sie ist nur lesend und muss im Menü des Wechselrichters aktiviert werden
(Kommunikation → Solar API). In der Verwaltung unter „PV-Anlage“ die IP-Adresse eintragen; mit
`demo` läuft eine simulierte Anlage zum Testen. Der Server fragt jede Minute ab.

- Fronius-Hybridgeräte liefern keine fertigen Tages-/Jahreswerte, nur Gesamtzähler. Der Server
  speichert deshalb Tagessummen (Erzeugung, Netzbezug, Einspeisung) selbst. Ohne Zählerstand
  wird die Energie aus der Leistung zwischen zwei Abfragen berechnet.
- Eigenverbrauch = Erzeugung − Einspeisung; Hausverbrauch = Eigenverbrauch + Netzbezug.
  Eigenverbrauchsquote = Eigenverbrauch / Erzeugung; Autarkiegrad = Eigenverbrauch / Hausverbrauch.
- Vermiedenes CO₂ = Erzeugung × 344 g/kWh (UBA, Strommix 2025, erste Schätzung; einstellbar).
- Das PV-Dashboard wird in den Seitenwechsel am Empfang aufgenommen, sobald eine Quelle eingetragen ist.
- Fällt der Wechselrichter aus (z. B. nachts im Standby oder ohne Netz), zeigt „Jetzt“ „Keine
  aktuellen Daten“; Ausfallzeiten fehlen in den Summen, sofern keine Zählerstände verfügbar sind.

## Betrieb und Entwicklung

Die Anwendung liegt in `server/` (NestJS, Node 26, pnpm). Befehle, Konfiguration und Deployment
beschreibt [server/README.md](server/README.md). Produktiv läuft sie als systemd-Dienst `co2tracking`;
jeder Tag `vX.Y.Z` wird über GitLab CI ausgeliefert, mit Datenbanksicherung, Health-Check und
automatischem Zurückrollen.

Die Uhrzeit des Servers muss stimmen, da das Datum (Zeitzone `ANREISE_TIMEZONE`, Standard
Europe/Berlin) den Tag der Buchung bestimmt.

## Tablets einrichten (Android)

Empfohlen ist eine Kiosk-Browser-App, z. B. **Fully Kiosk Browser**:
Start-URL `https://<server>/kiosk`, Kiosk-Modus an, Bildschirm dauerhaft an,
Start beim Booten. Ohne Kiosk-App: Chrome öffnen, Seite aufrufen, „Zum Startbildschirm
hinzufügen“ und Android-Bildschirmfixierung („App anpinnen“) nutzen.

Beim ersten Aufruf fragt die Seite nach der Anmeldung (Konto mit Rolle `kiosk`, angelegt in der Verwaltung unter „Benutzer“). Danach bleibt das Tablet
angemeldet, solange die Browserdaten (Cookies) nicht gelöscht werden.

Ablauf am Tablet: Name antippen → Verkehrsmittel antippen (mit „← Zurück“ geht es zur
Namensauswahl, falls die falsche Person gewählt wurde) → Bestätigung mit Knopf
„Rückgängig? 20 s“ und „Fertig“. Der Countdown läuft ab, bei 0 s erscheint wieder die
Namensauswahl. „Rückgängig“ storniert die Buchung, „Fertig“ springt sofort zur
Namensauswahl (für die nächste Person). Auf der Verkehrsmittel-Seite geht es nach
20 s ohne Eingabe ebenfalls zurück zur Namensauswahl. Die Seite und lädt sich alle 15 Minuten neu, damit Änderungen aus der
Verwaltung ankommen.

## Selbsteintragung durch Mitarbeitende

Unter Verwaltung → Mitarbeitende → „Link zum Selbsteintragen“ steht ein Link mit einem
zufälligen Code (z. B. `https://<server>/signup/fJ0H0I_g9wER`). Diesen an die Mitarbeitenden
geben, z. B. per Mail oder Aushang mit QR-Code.

- Die Seite fragt nur „Welcher Name soll angezeigt werden?“ und „Wie weit fährst du jeden Tag?
  Hin- und Rückfahrt, in km“. Spitznamen sind ausdrücklich erwünscht.
- Sie kann nur neue Einträge anlegen, nichts anzeigen oder ändern. Doppelte Namen werden
  abgelehnt (Groß-/Kleinschreibung egal), Strecke 0–400 km, Name höchstens 30 Zeichen.
- Neue Einträge erscheinen sofort auf dem Tablet und sind in der Verwaltung als „selbst
  eingetragen“ markiert. Korrekturen und Löschen nur in der Verwaltung.
- Wer den Link kennt, kann Namen anlegen. Ist er in falsche Hände geraten: „Neuen Link
  erzeugen“, der alte Link liefert dann „nicht gefunden“.

## Hinweis auf dem Tablet

In der Verwaltung ganz oben („Hinweis auf dem Tablet“) lässt sich ein kurzer Text (max. 400 Zeichen)
eingeben, der auf der Erfassungsseite unter den Namen erscheint, z. B. eine Ankündigung oder ein
Hinweis auf eine Baustelle. Optional mit Enddatum, danach wird er automatisch ausgeblendet. Die
Tablets laden die Seite alle 15 Minuten neu und übernehmen Änderungen spätestens dann.

## Erste Schritte nach der Installation

1. Beim ersten Start mit leerer Datenbank legen `ANREISE_ADMIN_USERNAME` (Standard `admin`) und
   `ANREISE_ADMIN_PASSWORD` das erste Verwaltungskonto an.
2. `https://<server>/admin` öffnen und anmelden; unter „Benutzer“ je Tablet ein Konto mit der
   Rolle `kiosk` anlegen.
3. Strecken prüfen. Vorbelegt sind Niko 18 km, Angela 74 km, Marlene 34 km
   (jeweils hin + zurück). Diese Startwerte werden nur beim allerersten Start mit leerer
   Datenbank übernommen; spätere Änderungen erfolgen in der Verwaltung.
   Personen ohne Strecke erscheinen nicht auf dem Tablet.
4. Die Faktoren prüfen.
