---
title: Open Canvas vs. pen.dev
description: Wie sich Open Canvas, ein Open-Source-Design-Editor, und pen.dev (ehemals Pencil), ein proprietäres KI-Designwerkzeug, bei Lizenz, Dateiformaten, KI, Zusammenarbeit und Preis unterscheiden.
---

# Open Canvas vs. pen.dev

[pen.dev](https://pen.dev) ist ein kommerzielles KI-Designwerkzeug, das Designs in `.pen`-Dateien speichert und mit Coding-Agenten zusammenarbeitet. Open Canvas ist ein Open-Source-Design-Editor, der diese `.pen`-Dateien ebenso öffnet wie die `.fig`-Dateien von Figma. Die beiden sind getrennte Projekte verschiedener Teams. Diese Seite vergleicht den Stand von pen.dev Desktop 1.2 und Open Canvas 0.17.

## Auf einen Blick

|                      | Open Canvas                                                                                                   | pen.dev                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Lizenz               | Open Source, MIT                                                                                             | Proprietär                                                                                  |
| Preis                | Kostenlos                                                                                                    | Kostenloser Tarif mit begrenzter KI; Pro- und Ultra-Tarife pro Nutzer                       |
| Plattformen          | Desktop-App für macOS, Windows und Linux                                                                     | Desktop-App, Erweiterung für Code-Editoren und Browser                                      |
| Natives Format       | Figma `.fig`                                                                                                 | `.pen`                                                                                      |
| Öffnet `.pen`        | Ja                                                                                                           | Ja                                                                                          |
| Öffnet `.fig`        | Öffnet und speichert sie                                                                                     | Importiert sie                                                                              |
| Integrierte KI       | Chat-Assistent mit über 100 Designwerkzeugen; eigene Anbieterschlüssel                                       | Agenten auf der Arbeitsfläche; eigene Schlüssel, ein ChatGPT- oder Claude-Abo oder Tarife   |
| Coding-Agenten       | MCP-Server sowie Claude Code, Codex, Cursor und andere, die im Editor laufen                                 | MCP-Server für Claude Code, Codex, Cursor und andere                                        |
| Skripte              | Headless-CLI und mit der Figma Plugin API kompatible Skripte                                                 | CLI                                                                                         |
| Codeexport           | Design JSX, HTML, Vue und React mit CSS oder Tailwind                                                        | HTML mit CSS oder Tailwind                                                                  |
| Zusammenarbeit       | Bearbeitung in Echtzeit in Peer-to-Peer-Räumen, mit Kommentaren                                              | Freigabelinks, Live-Freigaben, Kommentare und Versionen                                     |
| Self-Hosting         | —                                                                                                            | —                                                                                           |

## Lizenz und Dateien

pen.dev wird lizenziert, nicht verkauft: Seine Bedingungen verbieten, die App zu verändern oder weiterzugeben. Open Canvas steht unter MIT-Lizenz, sodass sich alles lesen und ändern lässt.

Open Canvas speichert im `.fig`-Format von Figma, das auch Figma und andere Werkzeuge öffnen. Es öffnet `.pen`-Dokumente, sodass sich ein pen.dev-Projekt übernehmen und als `.fig` speichern lässt; zum Öffnen von Dateien siehe [Export](/user-guide/exporting).

## KI

Beide Editoren sind für die Arbeit mit KI gebaut. pen.dev lässt mehrere Agenten gleichzeitig auf der Arbeitsfläche laufen, erzeugt Bilder und SVGs und rechnet die KI-Nutzung auf Tariflimits an, sofern kein eigener Schlüssel und kein eigenes Abo verwendet wird.

Der [KI-Assistent](/de/user-guide/ai-chat) von Open Canvas arbeitet mit einem eigenen Schlüssel für Anthropic, OpenAI, Google AI, OpenRouter und andere Anbieter, ohne Nutzungslimit von unserer Seite. Über 100 Werkzeuge stehen Coding-Agenten über den [MCP-Server](/developers/mcp-server) offen, und die Desktop-App führt [Coding-Agenten](/user-guide/coding-agents) wie Claude Code und Codex direkt im Editor aus, jeden mit eigenem Cursor auf der Arbeitsfläche.

## Zusammenarbeit

Open Canvas bearbeitet gemeinsam in Echtzeit, in einem [Peer-to-Peer-Raum](/de/user-guide/collaboration) ohne Konto und ohne eigenes Hosting. pen.dev teilt Designs per Link und Live-Freigabe, mit Kommentaren und Versionen, über seinen eigenen Dienst.

## Wo pen.dev voraus ist

- **Parallele Agenten.** pen.dev lässt im höchsten Tarif bis zu sechs Agenten auf einer Arbeitsfläche laufen.
- **Generierte Bilder.** pen.dev erzeugt Bilder und SVGs und entfernt Hintergründe; Open Canvas vektorisiert Bilder über Recraft oder fal.ai, erzeugt sie aber nicht.
- **Erweiterung für Code-Editoren.** pen.dev läuft in VS Code und Cursor; Open Canvas läuft daneben.

## Was passt

Open Canvas ist die richtige Wahl für einen Open-Source-Editor zum Selbsthosten, Dateien in einem Format, das auch Figma öffnet, und KI mit eigenen Schlüsseln ohne Tariflimits. pen.dev passt, wenn mehrere Agenten gleichzeitig im Code-Editor designen sollen.
