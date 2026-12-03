# Sensing Map

An interactive map of landscape sensing methods. Plain HTML, CSS and JavaScript: no build step, no framework.

```
index.html        page structure
css/style.css     all styling (colours and sizes from the design are CSS variables at the top)
fonts/            Axo-Book.otf, the typeface used throughout
js/app.js         data loading, map placement and all interaction
data/tools.csv    the methods shown on the map
```

## Running it

The page loads `data/tools.csv` with `fetch`, so it has to be served over http(s). Opening `index.html` straight from disk will show a notice instead of the map.

- Locally: run `python3 -m http.server` in this folder and open http://localhost:8000
- Online: upload the folder as it is to any static host (GitHub Pages, Netlify, your own server).

## Updating the data

1. Edit the spreadsheet. One row per method.
2. Export it as **CSV UTF-8** and replace `data/tools.csv`. Commas, semicolons or tabs as separators all work, so Excel's regional CSV export is fine.
3. Reload the page.

To check a file before uploading it, drag the CSV or `.xlsx` onto the open page. The map shows it straight away as a preview. Nothing is saved, and a reload brings back the published data. Excel files are read with SheetJS, which is loaded from cdn.jsdelivr.net only when you drop one.

You can also point the page at another file: `index.html?data=data/other.csv`.

### Columns

Column names are matched without regard to case. Their order does not matter.

| Column | Used for |
|---|---|
| `Tool` | Name of the method. **Required**; rows without it are skipped. |
| `What's being captured` | Description in the panel. |
| `No.` | Optional. The label inside the circle, such as `12` or `P3`. Without it, methods are numbered in row order. |
| `Body`, `Extended body`, `External sensor` | Who senses: shown as coloured tags in the panel. `TRUE`, `yes`, `x` or `1` counts as ticked. |
| `Coupling` | Where the circles go around the map, comma-separated: `Body`, `Worn`, `Carried`, `Tethered`, `Piloted`, `Placed and left`, `Autonomous`, `Orbital`, `Crowd`, or `None (computed)`. A method gets one circle per coupling. `None (computed)` sits in the Autonomous wedge. Without this column, the Body / Extended body / External sensor ticks are used instead. |
| `Matter`, `Form`, `Meaning` | `TRUE`/`FALSE`: the ring the circles sit in. Two ticked rings put the circle on the line between them; all three put it in Form. (An older single `Register` column with text such as `Matter, Form` still works.) |
| `Inference` | `Direct`, `Derived`, `Inferred` or `Predicted`: the outline of the circle (white, blue, orange, dashed purple). Empty means Direct. |
| `Interpreted by` | For `Inferred` rows: `Machine` gives a single orange ring; `Human` or `Human + machine` gives a double orange ring (inferred by people). |
| `Points of view` | Shown under "Points of view". Text after `Body:`, `Extended body:`, `External sensor:`, `Piloted:` or `No sensor:` is split into one line each, with its colour. |
| `Lens` | Shown in the panel. |
| `Limitation` | Shown in the panel. |
| `Image`, `Image credit` | Optional. An image URL (or a path such as `images/als.jpg`) and its credit, shown at the top of the panel. Google Drive share links work as they are; the file must be shared as *Anyone with the link*. Clicking the image opens the original. |
| `Bibliography` | Optional. The readings shown in Literature mode, separated by semicolons or one per line within the cell (Alt+Enter in Excel, Ctrl+Enter / ⌘+Enter in Google Sheets). Leading numbers such as `1.` are removed, since the list numbers itself. Web addresses become links. |
| `ID` | Optional. A fixed identifier. Without it, one is made from the tool name. Links to a method and saved diagrams use it, so keep names (or IDs) stable once you share links. |
| *any other column* | Shown as an extra row in the panel under its column name. |

Methods are numbered in row order. Rows that cannot be placed, such as a row with no sector ticked, are listed in the browser console as "Sensing map data issues".

## How the map works

- **Placement.** Angle shows coupling to the body, clockwise from Body (top) through Worn, Carried, Tethered, Piloted, Placed and left, Autonomous and Orbital to Crowd, each in a 40° wedge. The inner ring groups them: Body (Crowd, Body, Worn), Extended body (Carried, Tethered, Piloted) and External sensor (Placed and left, Autonomous, Orbital). Distance from the centre shows the register: Matter, Form and Meaning. Circles are spaced out automatically, leaning towards the method's other couplings so the lines between them stay short. Circle size is set by `DOT` and the ring and wedge geometry by `R`, `REG` and `COUPLINGS` at the top of `js/app.js`.
- **Outline** shows inference: white Direct, blue Derived, orange Inferred by a machine, double orange Inferred by people, dashed purple Predicted. The legend sits bottom left.
- **Dotted lines** join the circles of one method on several couplings. They are faint until you hover over or open that method.
- **Explore mode.** The side panel lists every method by number. Hovering a circle shows a label card; clicking a circle (or a row in the list) opens that method in the panel. Click the circle again, click empty map, press × or press Esc to go back to the list. ‹ › step through the methods. On phones the panel becomes a bottom sheet that opens only for a method.
- **Search.** The box next to the zoom buttons searches every column of every method once you type two or more letters. Matching circles are highlighted the way clicked circles are, and in Explore the list shows only the matches. Esc clears it.
- **Literature mode** lists every reading in the side panel. Click circles to show only the readings of those methods; click a circle again, press × beside it, click empty map or press Esc to remove filters. A reading listed under several methods appears once.
- **Connect mode** builds a spider diagram. Click a circle, then another, to draw a red line. Lines are lettered on the map and listed in the panel, where each can be labelled or removed. *Save diagram* stores it in the visitor's browser (localStorage). *Copy link* puts the whole diagram into the URL, so it can be shared without a server.
- **Zoom.** Use the + and − buttons, the mouse wheel or a two-finger pinch. Drag to pan when zoomed in. ⛶ switches to full screen.
- **Deep links.** `#m=<id>` opens a method, `#r=<id>,<id>` opens Literature mode filtered to those methods, and `#d=…` opens a shared diagram.
# digital-tools
