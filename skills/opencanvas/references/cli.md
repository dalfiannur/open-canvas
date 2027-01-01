# Open Canvas CLI

Every command works on the document open in the running editor when the file argument is omitted, and on a file when one is given. `opencanvas --help` and per-command help list what the installed version accepts.

## Commands

- `info` — document overview: pages, node counts, fonts
- `tree` — print hierarchy with types and sizes
- `pages` — list pages
- `node` — detailed node properties by ID
- `selection` — current selection from the running app
- `find` — find nodes by name/type
- `query` — XPath selectors for node search
- `variables` — list variables and collections
- `tokens` — variables as a CSS custom-property stylesheet, a Tailwind v4 theme, or W3C design token files (`--format dtcg --out <folder>`)
- `export` — export PNG/JPG/WEBP/SVG/PDF/JSX/.fig
- `convert` — convert between supported document formats
- `analyze` — colors, typography, spacing, repeated clusters
- `lint` — consistency, structure, and accessibility checks
- `formats` — supported document/export formats
- `eval` — execute JavaScript with the Figma Plugin API
- `tool` — list, describe, and call any MCP tool from the shell, in app or headless mode
- `documents` — list, open, create, save, close, and activate documents in the running app
- `undo` / `redo` — step back through your own (automation) changes in the running app
- `settings` — read and change editor settings in the running app

## Inspect

```bash
opencanvas info design.fig
opencanvas tree design.fig
opencanvas tree --page "Components" --depth 3  # app mode
opencanvas pages design.fig
opencanvas node design.fig --id 1:23
opencanvas node --id 1:23  # app mode
opencanvas selection --json
opencanvas variables design.fig
opencanvas variables --collection "Colors" --type COLOR
opencanvas tokens design.fig --format tailwind > theme.css
opencanvas tokens design.fig --format dtcg --out tokens  # W3C design tokens; import_design_tokens reads them back
```

## Search and XPath query

```bash
opencanvas find design.fig --name "Button"
opencanvas find --type FRAME                          # app mode
opencanvas find design.fig --type TEXT --page "Home"
opencanvas find design.fig --name "Card" --type COMPONENT --limit 50

opencanvas query design.fig "//FRAME"
opencanvas query design.fig "//FRAME[@width < 300]"
opencanvas query design.fig "//TEXT[contains(@name, 'Button')]"
opencanvas query design.fig "//COMPONENT[@stackMode]"
opencanvas query design.fig "//COMPONENT//FRAME//TEXT"
opencanvas query "//FRAME[@width > 1000]"             # app mode
```

Common node types: `FRAME`, `TEXT`, `RECTANGLE`, `ELLIPSE`, `VECTOR`, `GROUP`, `COMPONENT`, `COMPONENT_SET`, `INSTANCE`, `SECTION`, `LINE`, `STAR`, `POLYGON`, `SLICE`, `BOOLEAN_OPERATION`.

## Export and convert

```bash
opencanvas export design.fig -o hero.png
opencanvas export -o hero.png                         # app mode
opencanvas export design.fig --node 1:23 -s 2 -o button@2x.png
opencanvas export design.fig -f jpg -q 85 -o preview.jpg
opencanvas export design.fig -f svg --node 1:23 -o icon.svg
opencanvas export design.fig -f pdf -o page.pdf
opencanvas export design.fig -f fig -o roundtrip.fig
opencanvas export design.fig -f jsx -o component.jsx
opencanvas export design.fig -f jsx --style tailwind -o component.tsx
opencanvas export design.pen -f storybook -o src/stories --watch  # stories + design images per component, re-exported on save
opencanvas export 'src/**/*.pen' -f storybook --beside  # stories next to each design file
opencanvas export design.pen -f storybook --framework vue --csf 4  # type-safe CSF 4 stories from the project's definePreview()
opencanvas export design.fig --thumbnail --width 1920 --height 1080
opencanvas export --page "Components" -o components.png

opencanvas convert design.pen -o design.fig               # .pen, .sketch, draw.io, and others read; .fig written
opencanvas formats
```

## Analyze and lint

```bash
opencanvas analyze colors design.fig
opencanvas analyze colors --similar --threshold 10     # app mode
opencanvas analyze typography design.fig --group-by size
opencanvas analyze spacing design.fig --grid 8
opencanvas analyze clusters design.fig --min-count 3
opencanvas lint design.fig
opencanvas lint design.fig --json
opencanvas lint design.fig --fix -o fixed.fig     # bind matching color variables, round to whole pixels
```

## Diff

Compare nodes and documents, and apply patches:

```bash
opencanvas diff create design.fig --from 1:23 --to 1:87       # JSX attribute patch
opencanvas diff jsx design.fig --from 1:23 --to 1:87          # JSX structure
opencanvas diff show 1:24 design.fig --attributes 'rounded={8}' > fix.diff
opencanvas diff apply fix.diff design.fig --dry-run           # fails on stale values
opencanvas diff apply fix.diff design.fig --write
opencanvas diff visual design.fig --from 1:23 --to 1:87 -o diff.png
opencanvas diff files before.fig after.fig                    # exit 1 when different
```

## Control the running app

```bash
opencanvas documents list --json                       # tab IDs, paths, pages
opencanvas documents open designs/landing.fig          # new tab; --json returns target.documentId
opencanvas documents new --path designs/draft.fig
opencanvas documents activate tab-123 --page-id 0:4    # bring a tab to the front
opencanvas documents save --document-id tab-123
opencanvas documents close --document-id tab-123 --save   # or --discard; fails on unsaved changes otherwise
opencanvas undo --document-id tab-123                  # also: redo
opencanvas settings get --json
opencanvas settings set editing.snapping.pixelGrid false
```

`tool` exposes every MCP tool, so the CLI is never limited to its dedicated commands:

```bash
opencanvas tool list
opencanvas tool describe set_fill                      # JSON Schema for the arguments
opencanvas tool call set_fill --document-id tab-123 --args '{"id":"0:5","color":"#2563eb"}'
opencanvas tool call create_page design.fig --args '{"name":"Icons"}' --write   # headless
```

Every command that reports structured data supports `--json` when appropriate.
