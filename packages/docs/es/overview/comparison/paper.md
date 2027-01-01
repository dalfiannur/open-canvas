---
title: Open Canvas vs Paper
description: En qué se diferencian Open Canvas, un editor de diseño de código abierto, y Paper, un lienzo de diseño comercial construido sobre HTML y CSS, en archivos de Figma, uso local, agentes de IA y precio.
---

# Open Canvas vs Paper

[Paper](https://paper.design) es una herramienta de diseño comercial cuyo lienzo está construido sobre HTML y CSS, hecha para trabajar con agentes de código de IA a través de MCP. Open Canvas es un editor de diseño de código abierto que abre los archivos `.fig` de Figma, tiene su propio asistente de IA y también ofrece a los agentes un conjunto completo de herramientas. Esta página los compara según Paper Desktop 0.5 y Open Canvas 0.17.

## De un vistazo

|                          | Open Canvas                                                                                                   | Paper                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Licencia                 | Código abierto, MIT                                                                                          | Propietaria                                                                    |
| Precio                   | Gratis                                                                                                       | Plan gratuito con 100 llamadas MCP a la semana; Pro por editor                 |
| Plataformas              | Aplicación de escritorio para macOS, Windows y Linux                                                         | Aplicación de escritorio para macOS, Windows y Linux, y el navegador           |
| Dónde viven los archivos | En tu dispositivo o en tu propio bucket de almacenamiento                                                    | El servicio de Paper                                                           |
| Autoalojamiento          | —                                                                                                            | —                                                                              |
| Figma                    | Abre y guarda archivos `.fig`; copiar y pegar en ambos sentidos                                              | Pegar desde Figma                                                              |
| IA integrada             | Asistente de chat con más de 100 herramientas de diseño; tus propias claves de proveedor                     | Generación de imágenes y SVG; trabajo de diseño mediante agentes externos      |
| Agentes de código        | Servidor MCP, además de Claude Code, Codex, Cursor y otros ejecutándose dentro del editor                    | Servidores MCP locales y remotos                                               |
| Scripts                  | CLI sin interfaz y scripts compatibles con la Figma Plugin API                                               | CLI para su servidor MCP                                                       |
| Exportación de código    | Design JSX, HTML, Vue y React con CSS o Tailwind                                                             | React con CSS o Tailwind                                                       |
| Exportación              | PNG, JPG, WEBP, SVG y `.fig`; PDF desde la CLI                                                               | PNG, SVG, PDF y vídeo                                                          |
| Colaboración             | Salas peer-to-peer con comentarios y llamadas de voz                                                         | Edición en tiempo real con compañeros y agentes, y comentarios                 |

## Archivos y alojamiento

Paper guarda los diseños en su propio servicio. Open Canvas guarda archivos `.fig` normales que Figma también abre, y te deja tenerlos en tu dispositivo o en tu propio [bucket de almacenamiento](/user-guide/cloud-storage). Abre archivos de Figma directamente, mientras que Paper recibe capas pegadas desde Figma.

## IA y agentes

Ambos están hechos para agentes. Paper conecta agentes externos como Claude Code o Cursor a través de su servidor MCP, y su plan gratuito permite 100 llamadas MCP a la semana.

Open Canvas tiene un [asistente de IA](/es/user-guide/ai-chat) dentro del editor, que usa tu propia clave de proveedor, y más de 100 herramientas están abiertas a agentes externos a través del [servidor MCP](/developers/mcp-server) sin límites de llamadas. La aplicación de escritorio también puede ejecutar [agentes de código](/user-guide/coding-agents) dentro del editor, cada uno con su propio cursor en el lienzo. La [CLI](/es/developers/cli/inspecting) y [`eval`](/es/developers/cli/scripting) trabajan con documentos sin abrir el editor en absoluto.

## Dónde va por delante Paper

- **Lienzo HTML y CSS.** Las capas de Paper son maquetación web, así que lo que diseñas es lo que renderiza un navegador. Open Canvas maqueta con flexbox y CSS Grid mediante Taffy y exporta HTML, pero su lienzo no es una página web.
- **Medios generados.** Paper genera imágenes y SVG y exporta vídeo.
- **MCP remoto.** El servidor MCP alojado de Paper funciona con la aplicación cerrada.

## Cuál elegir

Elige Open Canvas si quieres un editor de código abierto, archivos `.fig` que conservas tú, IA integrada además de a través de agentes, o ningún límite de llamadas de agentes. Elige Paper si quieres un lienzo que sea HTML y CSS de principio a fin.
