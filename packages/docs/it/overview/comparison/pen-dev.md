---
title: Open Canvas e pen.dev a confronto
description: Le differenze tra Open Canvas, un editor di design open source, e pen.dev (in precedenza Pencil), uno strumento di design AI proprietario, nella licenza, nei formati di file, nell’AI, nella collaborazione e nel prezzo.
---

# Open Canvas e pen.dev a confronto

[pen.dev](https://pen.dev) è uno strumento commerciale di design con AI che conserva i design in file `.pen` e lavora accanto agli agenti di programmazione. Open Canvas è un editor di design open source che apre quei file `.pen` oltre ai file `.fig` di Figma. I due sono progetti separati di team diversi. Questa pagina li confronta alle versioni pen.dev desktop 1.2 e Open Canvas 0.17.

## In sintesi

|                          | Open Canvas                                                                                          | pen.dev                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Licenza                  | Open source, MIT                                                                                    | Proprietaria                                                                      |
| Prezzo                   | Gratuito                                                                                            | Piano gratuito con AI limitata; piani Pro e Ultra per utente                      |
| Dove funziona            | App desktop per macOS, Windows e Linux                                                              | App desktop, estensione per editor di codice e browser                            |
| Formato nativo           | Figma `.fig`                                                                                        | `.pen`                                                                            |
| Apre file `.pen`         | Sì                                                                                                  | Sì                                                                                |
| Apre file `.fig`         | Li apre e li salva                                                                                  | Li importa                                                                        |
| AI integrata             | Assistente in chat con oltre 100 strumenti di design; le chiavi dei tuoi provider                   | Agenti sul canvas; chiavi proprie, un abbonamento ChatGPT o Claude, oppure piani  |
| Agenti di programmazione | Server MCP, più Claude Code, Codex, Cursor e altri eseguiti dentro l’editor                         | Server MCP per Claude Code, Codex, Cursor e altri                                 |
| Scripting                | CLI headless e scripting compatibile con la Figma Plugin API                                        | CLI                                                                               |
| Export del codice        | Design JSX, HTML, Vue e React con CSS o Tailwind                                                    | HTML con CSS o Tailwind                                                           |
| Collaborazione           | Modifica in tempo reale in stanze peer-to-peer, con commenti                                        | Link di condivisione, condivisioni dal vivo, commenti e versioni                  |
| Self-hosting             | —                                                                                                   | —                                                                                 |

## Licenza e file

pen.dev è concesso in licenza, non venduto: i suoi termini vietano di modificare o ridistribuire l’app. Open Canvas ha licenza MIT, quindi puoi leggerlo e modificarlo tutto.

Open Canvas salva nel formato `.fig` di Figma, che aprono anche Figma e altri strumenti. Apre i documenti `.pen`, quindi un progetto pen.dev può essere importato e salvato come `.fig`; consulta [Esportazione](/user-guide/exporting) per l’apertura dei file.

## AI

Entrambi gli editor sono pensati per lavorare con l’AI. pen.dev esegue più agenti contemporaneamente sul canvas, genera immagini e SVG e conteggia l’uso dell’AI nei limiti del piano, a meno che tu non porti la tua chiave o il tuo abbonamento.

L’[assistente AI](/it/user-guide/ai-chat) di Open Canvas funziona con la tua chiave per Anthropic, OpenAI, Google AI, OpenRouter e altri provider, senza limiti di utilizzo da parte nostra. Oltre 100 strumenti sono aperti agli agenti di programmazione tramite il [server MCP](/developers/mcp-server), e l’app desktop esegue [agenti di programmazione](/user-guide/coding-agents) come Claude Code e Codex dentro l’editor, ognuno con il proprio cursore sul canvas.

## Collaborazione

Open Canvas consente di modificare insieme in tempo reale: apri una [stanza peer-to-peer](/it/user-guide/collaboration) senza account e senza nulla da ospitare. pen.dev condivide i design tramite link e condivisione dal vivo, con commenti e versioni, sul proprio servizio.

## Dove pen.dev è avanti

- **Agenti in parallelo.** pen.dev esegue fino a sei agenti su un unico canvas con il piano più alto.
- **Immagini generate.** pen.dev genera immagini e SVG e rimuove gli sfondi; Open Canvas vettorializza le immagini tramite Recraft o fal.ai, ma non le genera.
- **Estensione per editor di codice.** pen.dev funziona dentro VS Code e Cursor; Open Canvas funziona accanto a loro.

## Quale scegliere

Scegli Open Canvas se vuoi un editor open source che puoi ospitare in proprio, file in un formato che anche Figma apre e AI con le tue chiavi senza limiti di piano. Scegli pen.dev se vuoi più agenti che progettano contemporaneamente dentro il tuo editor di codice.
