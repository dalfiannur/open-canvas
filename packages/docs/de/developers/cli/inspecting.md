---
title: Dateien untersuchen
description: Dokumentbaum, Objekte, Seiten und Variablen über die CLI lesen.
---

# Dateien untersuchen

Die CLI liest `.fig`-Dateien, ohne den Editor zu öffnen. Läuft die Desktop-App, kann der Dateiname entfallen; die CLI verwendet dann RPC für das geöffnete Dokument.

::: tip Installation

```sh
npm install -g @opencanvas/cli
# oder
bun add -g @opencanvas/cli
```

:::

## Dokumentinformationen

```sh
opencanvas info design.fig
```

Zeigt Seiten, Objektanzahl, verwendete Schriften und Dateigröße.

## Dokumentbaum und Suche

```sh
opencanvas tree design.fig
opencanvas find design.fig --type TEXT
opencanvas find design.fig --name "Button"
```

## XPath-Abfragen

```sh
opencanvas query design.fig "//FRAME"
opencanvas query design.fig "//TEXT[@fontSize >= 24]"
opencanvas query design.fig "//*[@visible = false]"
```

Attributnamen wie `fontSize`, `layoutMode` und `strokeWeight` entsprechen der API und bleiben unverändert.

## Objekte, Seiten und Variablen

```sh
opencanvas node design.fig --id 1:23
opencanvas pages design.fig
opencanvas variables design.fig
```

## Geöffnetes Dokument

```sh
opencanvas documents list
opencanvas tree --document-id tab-123 --page-id 0:1
```

Für automatisierte Abläufe zuerst `opencanvas documents list --json` aufrufen und anschließend `--document-id` und `--page-id` ausdrücklich übergeben. Dokumente öffnen, speichern, wechseln und schließen, Rückgängig machen, Einstellungen ändern und beliebige Editor-Werkzeuge aufrufen: siehe [Controlling the App](/developers/cli/app-control).

## Qualitätsprüfung

```sh
opencanvas lint design.fig
opencanvas lint design.pen --preset strict
opencanvas lint design.fig --rule color-contrast
opencanvas lint design.fig --fix -o fixed.fig
```

Alle Befehle unterstützen `--json`; jede Meldung enthält ihre `fix`- und `suggestions`-Angaben als Daten. `--fix` wendet die sicheren Korrekturen an – Farben werden an die passende Farbvariable gebunden und die Geometrie auf ganze Pixel gerundet – und schreibt das Ergebnis in die mit `-o` angegebene `.fig`-Datei.
