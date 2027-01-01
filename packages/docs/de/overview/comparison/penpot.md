---
title: Open Canvas vs. Penpot
description: Wie sich Open Canvas und Penpot, zwei Open-Source-Designwerkzeuge, bei Figma-Dateien, KI und Automatisierung, Zusammenarbeit, Self-Hosting und der Desktop-App unterscheiden.
---

# Open Canvas vs. Penpot

Open Canvas und Penpot sind beide Open-Source-Designwerkzeuge, die sich anstelle von Figma einsetzen lassen. Sie setzen an unterschiedlichen Stellen an: Penpot ist eine Webplattform rund um ein eigenes Dateiformat und einen Teamserver, Open Canvas ist ein Editor, der vorhandene Figma-Dateien öffnet, auf dem eigenen Gerät läuft und sich von Menschen, Skripten oder KI-Agenten steuern lässt. Diese Seite vergleicht den Stand von Penpot 2.19 und Open Canvas 0.17.

## Auf einen Blick

|                      | Open Canvas                                                                                           | Penpot                                               |
| -------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Lizenz               | MIT                                                                                                  | MPL 2.0                                              |
| Figma-`.fig`-Dateien | Öffnet und speichert sie; Kopieren und Einfügen mit Figma in beide Richtungen                        | Werden von einem Plugin in Figma konvertiert         |
| Plattformen          | Desktop-App für macOS, Windows und Linux                                                             | Browser                                              |
| Offline nutzbar      | Ja; Dokumente können auf dem eigenen Gerät bleiben                                                   | Benötigt seinen Server                               |
| Konten               | Nicht nötig                                                                                          | Erforderlich                                         |
| Zusammenarbeit       | Peer-to-Peer-Räume ohne Konto, mit Kommentaren und Sprachanrufen                                     | Serverbasiert, mit Freigabe, Kommentaren und Verlauf |
| Self-Hosting         | —                                                                                                    | Docker-Bereitstellung                                |
| Integrierte KI       | Chat-Assistent mit über 100 Designwerkzeugen; eigener Anbieterschlüssel                              | —                                                    |
| Agenten und Skripte  | MCP-Server, Headless-CLI und mit der Figma Plugin API kompatible Skripte                             | MCP-Server und Plugin API                            |
| Layout               | Automatische Anordnung mit Flexbox und CSS Grid                                                      | Flex- und Grid-Layout                                |
| Designtoken          | Variablen mit Modi; Import und Export von W3C-Designtoken                                            | Native Designtoken                                   |
| Codeexport           | Design JSX, HTML, Vue und React mit CSS oder Tailwind                                                | CSS-, SVG- und HTML-Inspektion                       |
| Prototyping          | Live-Verhalten von Komponenten; Abläufe und Übergänge stehen auf der [Roadmap](/development/roadmap) | Abläufe, Interaktionen und Ansichtsmodus             |

## Figma-Dateien

Open Canvas öffnet `.fig`-Dateien direkt und speichert wieder als `.fig`. Ein Team kann also wechseln, ohne zuerst seine Bibliothek zu konvertieren, und wer noch mit Figma arbeitet, kann das Ergebnis öffnen. Komplexe Dateien können beim erneuten Öffnen in Figma trotzdem anders aussehen; daher das Original behalten, bis das Ergebnis geprüft ist. Werden Ebenen in Figma kopiert und in Open Canvas eingefügt, bleiben Füllungen, Konturen, automatische Anordnung, Text, Effekte und Vektornetzwerke erhalten; die umgekehrte Richtung funktioniert ebenfalls. Was übernommen wird und was nicht, steht unter [Figma-Kompatibilität](/de/reference/figma-compatibility).

Penpot verwendet ein eigenes `.penpot`-Format und öffnet keine `.fig`-Dateien. Für den Umstieg von Figma wird das Export-Plugin von Penpot in Figma ausgeführt und dessen Ergebnis importiert.

## KI und Automatisierung

Open Canvas ist darauf ausgelegt, programmiert zu werden. Der [KI-Assistent](/de/user-guide/ai-chat) erstellt und bearbeitet Ebenen mit über 100 Werkzeugen; der [MCP-Server](/developers/mcp-server) stellt Claude Code, Cursor, Codex und anderen Coding-Agenten eine ähnliche Auswahl bereit, und die Desktop-App kann diese Agenten direkt im Editor ausführen. Die [CLI](/de/developers/cli/inspecting) untersucht, prüft, konvertiert und exportiert Dokumente, ohne den Editor zu öffnen, und ihr [`eval`-Befehl](/de/developers/cli/scripting) führt Skripte aus, die gegen die Figma Plugin API geschrieben sind.

Penpot hat einen offiziellen MCP-Server, über den Coding-Agenten an seinen Dateien arbeiten können, und ein Pluginsystem für Erweiterungen, die im Editor laufen. Einen integrierten Assistenten oder Headless-Skripte gibt es nicht.

## Zusammenarbeit und Hosting

Penpot besteht aus Client und Server: Dokumente liegen auf einer Penpot-Instanz, entweder der gehosteten oder einer selbst mit Docker bereitgestellten, und alle melden sich dort an.

Open Canvas braucht weder Server noch Konto: Dokumente können auf dem eigenen Gerät bleiben. Für gemeinsames Bearbeiten lässt sich ein [Peer-to-Peer-Raum](/de/user-guide/collaboration) ohne Konto und ohne eigenes Hosting öffnen, mit Live-Cursorn, Folgemodus und Sprachanrufen. Für gemeinsamen Speicher lassen sich Dokumente im eigenen [S3-kompatiblen Bucket](/user-guide/cloud-storage) ablegen.

## Desktop-App

Open Canvas hat eine native Desktop-App für macOS, Windows und Linux mit nativen Menüs, Offline-Bearbeitung und automatischem Speichern. Penpot läuft im Browser.

## Wo Penpot voraus ist

- **Reife.** Penpot wird seit Jahren von großen Teams produktiv eingesetzt; Open Canvas ist jünger und hat noch Ecken und Kanten.
- **Prototyping.** Penpot bietet Abläufe, Interaktionen und einen Präsentationsmodus. Open Canvas zeigt Komponenten in der Vorschau als funktionierende Bedienelemente, hat aber noch keine Prototyp-Abläufe.
- **Plugin-Ökosystem.** Penpot hat einen Katalog von Community-Plugins; die Erweiterungspunkte von Open Canvas sind derzeit Skripte, MCP und das [Vue SDK](/de/developers/sdk/).

## Was passt

Open Canvas ist die richtige Wahl, wenn mit vorhandenen Figma-Dateien weitergearbeitet werden soll, eine offline nutzbare Desktop-App gewünscht ist oder KI-Agenten und Skripte an den Designs arbeiten sollen. Penpot passt, wenn Prototyping schon heute gebraucht wird oder eine Plattform mit längerer Erfolgsbilanz gefragt ist.
