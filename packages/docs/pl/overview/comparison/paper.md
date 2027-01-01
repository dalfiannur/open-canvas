---
title: Open Canvas a Paper
description: Czym różnią się Open Canvas, edytor projektów o otwartym kodzie źródłowym, i Paper, komercyjny obszar roboczy oparty na HTML i CSS, pod względem plików Figma, pracy lokalnej, agentów AI i ceny.
---

# Open Canvas a Paper

[Paper](https://paper.design) to komercyjne narzędzie projektowe, którego obszar roboczy jest zbudowany na HTML i CSS, stworzone do pracy z agentami AI do programowania przez MCP. Open Canvas to edytor projektów o otwartym kodzie źródłowym, który otwiera pliki Figma `.fig`, ma własnego asystenta AI i również daje agentom pełny zestaw narzędzi. Porównanie dotyczy wersji Paper Desktop 0.5 i Open Canvas 0.17.

## W skrócie

|                        | Open Canvas                                                                                        | Paper                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Licencja               | Otwarty kod, MIT                                                                                  | Zamknięta                                                              |
| Cena                   | Za darmo                                                                                          | Darmowy plan ze 100 wywołaniami MCP tygodniowo; Pro za edytora         |
| Platformy              | Aplikacja na macOS, Windows i Linux                                                               | Aplikacja na macOS, Windows i Linux oraz przeglądarka                  |
| Gdzie są pliki         | Na Twoim urządzeniu albo we własnym zasobniku danych                                              | Usługa Paper                                                           |
| Własny hosting         | —                                                                                                 | —                                                                      |
| Figma                  | Otwiera i zapisuje pliki `.fig`; kopiowanie i wklejanie w obie strony                             | Wklejanie z Figmy                                                      |
| Wbudowane AI           | Asystent w czacie z ponad 100 narzędziami projektowymi; własne klucze dostawców                   | Generowanie obrazów i SVG; praca nad projektem przez zewnętrznych agentów |
| Agenci programistyczni | Serwer MCP oraz Claude Code, Codex, Cursor i inni działający wewnątrz edytora                     | Lokalne i zdalne serwery MCP                                           |
| Skrypty                | CLI bez interfejsu i skrypty zgodne z Figma Plugin API                                            | CLI dla jego serwera MCP                                               |
| Eksport kodu           | Design JSX, HTML, Vue i React z CSS lub Tailwind                                                  | React z CSS lub Tailwind                                               |
| Eksport                | PNG, JPG, WEBP, SVG i `.fig`; PDF z CLI                                                           | PNG, SVG, PDF i wideo                                                  |
| Współpraca             | Pokoje peer-to-peer z komentarzami i rozmowami głosowymi                                          | Edycja w czasie rzeczywistym z członkami zespołu i agentami oraz komentarze |

## Pliki i hosting

Paper przechowuje projekty we własnej usłudze. Open Canvas zapisuje zwykłe pliki `.fig`, które otwiera też Figma, i pozwala trzymać je na Twoim urządzeniu albo we własnym [zasobniku danych](/user-guide/cloud-storage). Otwiera pliki Figma bezpośrednio, podczas gdy Paper przyjmuje warstwy wklejone z Figmy.

## AI i agenci

Oba narzędzia są stworzone dla agentów. Paper podłącza zewnętrznych agentów, takich jak Claude Code lub Cursor, przez swój serwer MCP, a darmowy plan pozwala na 100 wywołań MCP tygodniowo.

Open Canvas ma [asystenta AI](/pl/user-guide/ai-chat) wewnątrz edytora, korzystającego z Twojego klucza dostawcy, a ponad 100 narzędzi jest dostępnych dla zewnętrznych agentów przez [serwer MCP](/developers/mcp-server) bez limitów wywołań. Aplikacja na komputer może też uruchamiać [agentów programistycznych](/user-guide/coding-agents) wewnątrz edytora, każdego z własnym kursorem na obszarze roboczym. [CLI](/pl/developers/cli/inspecting) i [`eval`](/pl/developers/cli/scripting) działają na dokumentach w ogóle bez otwierania edytora.

## Gdzie Paper ma przewagę

- **Obszar roboczy z HTML i CSS.** Warstwy w Paper to układ webowy, więc to, co projektujesz, jest tym, co renderuje przeglądarka. Open Canvas układa elementy z Flexbox i CSS Grid przez Taffy i eksportuje HTML, ale jego obszar roboczy nie jest stroną internetową.
- **Generowane media.** Paper generuje obrazy i SVG oraz eksportuje wideo.
- **Zdalne MCP.** Hostowany serwer MCP Paper działa, gdy aplikacja jest zamknięta.

## Co wybrać

Wybierz Open Canvas, jeśli chcesz edytora o otwartym kodzie źródłowym, plików `.fig`, które zostają u Ciebie, AI wbudowanego w edytor i dostępnego przez agentów albo braku limitów wywołań agentów. Wybierz Paper, jeśli chcesz obszaru roboczego, który w całości jest HTML i CSS.
