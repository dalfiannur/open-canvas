---
title: Open Canvas a pen.dev
description: Czym różnią się Open Canvas, edytor projektów o otwartym kodzie źródłowym, i pen.dev (dawniej Pencil), zamknięte narzędzie projektowe z AI, pod względem licencji, formatów plików, AI, współpracy i ceny.
---

# Open Canvas a pen.dev

[pen.dev](https://pen.dev) to komercyjne narzędzie projektowe z AI, które przechowuje projekty w plikach `.pen` i współpracuje z agentami programistycznymi. Open Canvas to edytor projektów o otwartym kodzie źródłowym, który otwiera te pliki `.pen`, a także pliki Figma `.fig`. To dwa odrębne projekty różnych zespołów. Porównanie dotyczy wersji pen.dev desktop 1.2 i Open Canvas 0.17.

## W skrócie

|                        | Open Canvas                                                                                         | pen.dev                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Licencja               | Otwarty kod, MIT                                                                                   | Zamknięta                                                                         |
| Cena                   | Za darmo                                                                                           | Darmowy plan z ograniczonym AI; plany Pro i Ultra za użytkownika                  |
| Gdzie działa           | Aplikacja na macOS, Windows i Linux                                                                | Aplikacja na komputer, rozszerzenie edytora kodu i przeglądarka                   |
| Natywny format         | Figma `.fig`                                                                                       | `.pen`                                                                            |
| Otwiera pliki `.pen`   | Tak                                                                                                | Tak                                                                               |
| Otwiera pliki `.fig`   | Otwiera je i zapisuje                                                                              | Importuje je                                                                      |
| Wbudowane AI           | Asystent w czacie z ponad 100 narzędziami projektowymi; własne klucze dostawców                    | Agenci na obszarze roboczym; własne klucze, subskrypcja ChatGPT lub Claude albo plany |
| Agenci programistyczni | Serwer MCP oraz Claude Code, Codex, Cursor i inni działający wewnątrz edytora                      | Serwer MCP dla Claude Code, Codex, Cursor i innych                                |
| Skrypty                | CLI bez interfejsu i skrypty zgodne z Figma Plugin API                                             | CLI                                                                               |
| Eksport kodu           | Design JSX, HTML, Vue i React z CSS lub Tailwind                                                   | HTML z CSS lub Tailwind                                                           |
| Współpraca             | Edycja w czasie rzeczywistym w pokojach peer-to-peer, z komentarzami                                   | Linki udostępniania, udostępnianie na żywo, komentarze i wersje               |
| Własny hosting         | —                                                                                                  | —                                                                                 |

## Licencja i pliki

pen.dev jest licencjonowany, a nie sprzedawany: jego warunki zabraniają modyfikowania i redystrybucji aplikacji. Open Canvas jest na licencji MIT, więc całość możesz czytać i zmieniać.

Open Canvas zapisuje w formacie Figma `.fig`, który otwierają też Figma i inne narzędzia. Otwiera dokumenty `.pen`, więc projekt z pen.dev można przenieść i zapisać jako `.fig`; o otwieraniu plików pisze strona [Eksport i pliki](/pl/user-guide/exporting).

## AI

Oba edytory są zbudowane do pracy z AI. pen.dev uruchamia kilku agentów na obszarze roboczym jednocześnie, generuje obrazy i SVG, a użycie AI wlicza do limitów planu, chyba że podasz własny klucz lub subskrypcję.

[Asystent AI](/pl/user-guide/ai-chat) Open Canvas działa z Twoim własnym kluczem do Anthropic, OpenAI, Google AI, OpenRouter i innych dostawców, bez naszych limitów użycia. Ponad 100 narzędzi jest dostępnych dla agentów programistycznych przez [serwer MCP](/developers/mcp-server), a aplikacja na komputer uruchamia [agentów programistycznych](/user-guide/coding-agents), takich jak Claude Code i Codex, wewnątrz edytora, każdego z własnym kursorem na obszarze roboczym.

## Współpraca

Open Canvas pozwala edytować wspólnie w czasie rzeczywistym: otwórz [pokój peer-to-peer](/pl/user-guide/collaboration) bez konta i bez niczego do hostowania. pen.dev udostępnia projekty przez link i udostępnianie na żywo, z komentarzami i wersjami, we własnej usłudze.

## Gdzie pen.dev ma przewagę

- **Równolegli agenci.** W najwyższym planie pen.dev uruchamia do sześciu agentów na jednym obszarze roboczym.
- **Generowane obrazy.** pen.dev generuje obrazy i SVG oraz usuwa tła; Open Canvas wektoryzuje obrazy przez Recraft lub fal.ai, ale ich nie generuje.
- **Rozszerzenie edytora kodu.** pen.dev działa wewnątrz VS Code i Cursor; Open Canvas działa obok nich.

## Co wybrać

Wybierz Open Canvas, jeśli chcesz edytora o otwartym kodzie źródłowym, który możesz hostować samodzielnie, plików w formacie, który otwiera też Figma, i AI na własnych kluczach bez limitów planu. Wybierz pen.dev, jeśli chcesz, aby kilku agentów projektowało jednocześnie wewnątrz Twojego edytora kodu.
