// The app's own icons (U0f, from U3a): flat and two-tone, Fusion-like in
// weight but drawn here, never copied. Each is a few paths on one 24 × 24
// grid, kept 2 units in from the edge: lines drawn 1.75 wide in the text
// colour (`currentColor`), and the second tone a fill of the same colour at
// a third of its strength, so an icon follows the theme with no colour of its
// own; the page gives the second tone a colour by what the tool does (styles/icon.css). `iconSvg` makes the <svg> the
// toolbars and menus show; `ICON_NAMES` is every icon, which the tests
// walk. Sizes: 16, 20 (the toolbar) and 24 px. Paths use absolute
// commands only (M L H V A C S Z), which the tests read back to check every
// mark stays on the grid.

/** One mark of an icon: a path, drawn as a line, or filled in the second tone. */
export interface IconPart {
  d: string;
  /** Filled in the second tone instead of drawn as a line. */
  tone?: boolean;
}

const line = (d: string): IconPart => ({ d });
const tone = (d: string): IconPart => ({ d, tone: true });

/** A cube seen from above the front-right corner, as Fusion's box: the top face in the second tone. */
const CUBE = [tone("M12 3.5 20 7.5 12 11.5 4 7.5Z"), line("M12 3.5 20 7.5V16.5L12 20.5 4 16.5V7.5ZM4 7.5 12 11.5 20 7.5M12 11.5V20.5")];

export const ICONS = {
  // The labs (lab-mark.ts), each what it makes or works with: a drawn corner, a lit ball, a beam under a load, an end mill,
  // a beam cutting a sheet in two, stacked layers, a chip, a curve between two points, a picture and a page.
  "lab-design": [tone("M3 21V9L15 21Z"), line("M3 21V9L15 21ZM9 3H21V15M9 3 21 15M12.5 6.5 16 3M17.5 11.5 21 8")],
  "lab-render": [tone("M4 14A7 7 0 0 0 18 14A9 5 0 0 1 4 14Z"), line("M4 14A7 7 0 1 1 18 14A7 7 0 1 1 4 14ZM19 3V7M17 5H21M8 11.5A3.5 3.5 0 0 1 10.5 9.5")],
  "lab-simulate": [tone("M3 14C8 20 16 20 21 14V18C16 22 8 22 3 18Z"), line("M3 14C8 20 16 20 21 14V18C16 22 8 22 3 18ZM12 3V12M8.5 8.5 12 12 15.5 8.5")],
  "lab-manufacture": [tone("M8 3H16V9H8Z"), line("M8 3H16V9H8ZM9 9V18L12 21 15 18V9M9 13 15 10M9 17 15 14")],
  "lab-laser": [tone("M3 15.5H11.5V20H3ZM15 15.5H21V20H15Z"), line("M3 15.5H11.5V20H3ZM15 15.5H21V20H15ZM4 3 13.2 14.5M13.2 11V7M16 12.5 19 9.5M9.5 14 7 12.5")],
  "lab-slice": [tone("M3 17H21V21H3ZM7 9H17V13H7Z"), line("M3 17H21V21H3ZM5 13H19V17H5ZM7 9H17V13H7ZM9 5H15V9H9Z")],
  "lab-circuit": [tone("M7 7H17V17H7Z"), line("M7 7H17V17H7ZM10 7V3M14 7V3M10 21V17M14 21V17M7 10H3M7 14H3M21 10H17M21 14H17")],
  "lab-vector": [tone("M2.5 17H7V21.5H2.5ZM17 2.5H21.5V7H17Z"), line("M2.5 17H7V21.5H2.5ZM17 2.5H21.5V7H17ZM4.8 17C4.8 9.5 9.5 4.8 17 4.8M19.2 7V15M9 19.2H15")],
  "lab-image": [tone("M3 17 8.5 11 12.5 15 15.5 12.5 21 17V20H3Z"), line("M3 4H21V20H3ZM3 17 8.5 11 12.5 15 15.5 12.5 21 17M14 8.5A1.5 1.5 0 1 0 17 8.5A1.5 1.5 0 1 0 14 8.5Z")],
  "lab-video": [tone("M3 9H21V20H3Z"), line("M3 9H21V20H3ZM3 9 2.5 5.5 20 3 20.5 6.5 3 9M8 5 10.5 8M14 4 16.5 7M10.5 12 15 14.5 10.5 17Z")],
  "lab-layout": [tone("M5 3H19V9H5Z"), line("M5 3H19V21H5ZM5 9H19M8 13H11.5V18H8ZM14.5 13H16M14.5 15.5H16M14.5 18H16")],
  // Creating and changing the part.
  sketch: [tone("M4 20V15L15 4 20 9 9 20Z"), line("M4 20V15L15 4 20 9 9 20ZM12.5 6.5 17.5 11.5M4 20H20")],
  extrude: [tone("M4 15 12 19 20 15 12 11Z"), line("M4 15 12 19 20 15 12 11ZM12 15V3M8.5 6.5 12 3 15.5 6.5")],
  // A block with one corner rounded: Modify ▾ (fillets, chamfers, Combine; coming soon).
  modify: [tone("M4 20V4H11A9 9 0 0 1 20 13V20Z"), line("M4 20V4H11A9 9 0 0 1 20 13V20Z")],
  // Four arrows out from a small square: Move (step 35e2b).
  move: [tone("M9.5 9.5H14.5V14.5H9.5Z"), line("M9.5 9.5H14.5V14.5H9.5ZM12 3V9.5M12 14.5V21M3 12H9.5M14.5 12H21M9.5 5.5 12 3 14.5 5.5M9.5 18.5 12 21 14.5 18.5M5.5 9.5 3 12 5.5 14.5M18.5 9.5 21 12 18.5 14.5")],
  // A circle turning round its centre, a short arrow at its end: Rotate (Ben, 2026-10-29, its own tool beside Move).
  rotate: [tone("M10 12A2 2 0 1 0 14 12A2 2 0 1 0 10 12Z"), line("M19 12A7 7 0 1 1 15.5 5.94M15.5 2.5 15.5 5.94 19 6.5")],
  // Two overlapping blocks, where they overlap in the second tone: Combine (35f1c; Join, Cut or Intersect bodies).
  combine: [tone("M9 9H15V15H9Z"), line("M4 4H15V15H4ZM9 9H20V20H9Z")],
  // A block with one corner cut off flat, the cut face in the second tone: Chamfer (step 44a-app2).
  chamfer: [tone("M13 4 20 11 17.5 13.5 10.5 6.5Z"), line("M4 20V4H13L20 11V20ZM10.5 6.5 17.5 13.5")],
  // A block seen from the front, hollowed out with its top open, its walls in the second tone: Shell (step 35h2c-app2).
  shell: [tone("M4 4H7V17H17V4H20V20H4Z"), line("M4 4V20H20V4M7 4V17H17V4M4 4H7M17 4H20")],
  // A block and two copies of it in a row, the first in the second tone: Pattern (step 61c).
  pattern: [tone("M3 9.5H8V14.5H3Z"), line("M3 9.5H8V14.5H3ZM9.5 9.5H14.5V14.5H9.5ZM16 9.5H21V14.5H16Z")],
  // A block in front, its copy behind it and up to the right in outline only: Duplicate body (step 35e2).
  duplicate: [tone("M4 9H15V20H4Z"), line("M4 9H15V20H4ZM9 9V4H20V15H15")],
  // A small block in the corner of a bigger one in outline, an arrow out along the diagonal: Scale (step 35e2).
  scale: [tone("M4 13H11V20H4Z"), line("M4 13H11V20H4ZM4 9V4H20V20H15M13 11 19 5M15 5H19V9")],
  // A triangle and its mirror image either side of an upright line: Mirror body (step 35e2).
  mirror: [tone("M4 18 10 6V18Z"), line("M4 18 10 6V18ZM20 18 14 6V18ZM12 3V21")],
  // What an extrude does (Extrude, Edit feature): a block with a piece standing clear of it, one grown on it, and one with a notch taken out.
  "piece-separate": [tone("M8 3H16V8H8Z"), line("M8 3H16V8H8ZM3 12H21V21H3Z")],
  "piece-add": [tone("M8 4H16V12H8Z"), line("M3 12H8V4H16V12H21V21H3Z")],
  "piece-cut": [tone("M3 9H8V15H16V9H21V21H3Z"), line("M3 9H8V15H16V9H21V21H3ZM12 3V11M9.5 8.5 12 11 14.5 8.5")],
  "piece-shared": [tone("M9 9H15V15H9Z"), line("M3 9H15V21H3ZM9 3H21V15H9Z")],
  insert: [tone("M4 4H20V20H4Z"), line("M4 4H20V20H4ZM12 8V16M8 12H16")],
  inspect: [tone("M10.5 4A6.5 6.5 0 1 1 10.5 17A6.5 6.5 0 1 1 10.5 4Z"), line("M10.5 4A6.5 6.5 0 1 1 10.5 17A6.5 6.5 0 1 1 10.5 4ZM15.5 15.5 20 20")],
  // A lens with two lines of text inside it: the command search button (the S key's box, for a touch screen).
  search: [tone("M10.5 4A6.5 6.5 0 1 1 10.5 17A6.5 6.5 0 1 1 10.5 4Z"), line("M10.5 4A6.5 6.5 0 1 1 10.5 17A6.5 6.5 0 1 1 10.5 4ZM15.5 15.5 20 20M7.5 9H13.5M7.5 12H11.5")],
  // The print check (Inspect ▾, H1): a nozzle over printed layers.
  "print-check": [tone("M4 14H20V20H4Z"), line("M4 14H20V20H4ZM4 17H20M7.5 7 10.8 10.3 16.5 4")],
  // A dimension between two upright ticks, an arrow at each end over a ruler: Measure (Inspect ▾, 35e2l).
  measure: [tone("M3 15H21V20H3Z"), line("M3 15H21V20H3ZM7 15V17M11 15V18M15 15V17M19 15V18M4 4V11M20 4V11M4 7.5H20M7 5.5 4 7.5 7 9.5M17 5.5 20 7.5 17 9.5")],
  // Two blocks pushed apart along a diagonal arrow: Inspect ▾ Exploded view.
  explode: [tone("M3.5 13.5H10.5V20.5H3.5Z"), line("M3.5 13.5H10.5V20.5H3.5ZM13.5 3.5H20.5V10.5H13.5ZM10.5 13.5 13.5 10.5M10.5 10.5H13.5V13.5")],
  // The presets (Insert ▾), one per shape.
  box: CUBE,
  cylinder: [tone("M5 6.5A7 2.5 0 1 0 19 6.5A7 2.5 0 1 0 5 6.5Z"), line("M5 6.5A7 2.5 0 1 0 19 6.5A7 2.5 0 1 0 5 6.5ZM5 6.5V17.5A7 2.5 0 0 0 19 17.5V6.5")],
  sphere: [tone("M4 12A8 3 0 0 0 20 12A8 8 0 0 0 4 12Z"), line("M4 12A8 8 0 1 1 20 12A8 8 0 1 1 4 12ZM4 12A8 3 0 0 0 20 12")],
  "l-bracket": [tone("M4 4H9V15H20V20H4Z"), line("M4 4H9V15H20V20H4Z")],
  plate: [tone("M3 6H21V18H3Z"), line("M3 6H21V18H3ZM6.5 12A1.5 1.5 0 1 0 9.5 12A1.5 1.5 0 1 0 6.5 12ZM14.5 12A1.5 1.5 0 1 0 17.5 12A1.5 1.5 0 1 0 14.5 12Z")],
  slot: [tone("M8 7H16A5 5 0 0 1 16 17H8A5 5 0 0 1 8 7Z"), line("M8 7H16A5 5 0 0 1 16 17H8A5 5 0 0 1 8 7Z")],
  star: [tone("M12 3 14.5 9.5H21L15.75 13.5 17.5 20 12 16 6.5 20 8.25 13.5 3 9.5H9.5Z"), line("M12 3 14.5 9.5H21L15.75 13.5 17.5 20 12 16 6.5 20 8.25 13.5 3 9.5H9.5Z")],
  // The sketch tools.
  line: [tone("M3 19A2 2 0 1 0 7 19A2 2 0 1 0 3 19ZM17 5A2 2 0 1 0 21 5A2 2 0 1 0 17 5Z"), line("M6.5 17.5 17.5 6.5")],
  rectangle: [tone("M4 6H20V18H4Z"), line("M4 6H20V18H4Z")],
  circle: [tone("M4 12A8 8 0 1 1 20 12A8 8 0 1 1 4 12Z"), line("M4 12A8 8 0 1 1 20 12A8 8 0 1 1 4 12ZM12 12H12.01")],
  arc: [tone("M2.5 18A1.5 1.5 0 1 0 5.5 18A1.5 1.5 0 1 0 2.5 18ZM10.5 5A1.5 1.5 0 1 0 13.5 5A1.5 1.5 0 1 0 10.5 5ZM18.5 18A1.5 1.5 0 1 0 21.5 18A1.5 1.5 0 1 0 18.5 18Z"), line("M4 18A8 13 0 0 1 20 18")],
  "centre-arc": [tone("M10.5 15A1.5 1.5 0 1 0 13.5 15A1.5 1.5 0 1 0 10.5 15Z"), line("M4 15A8 8 0 0 1 20 15M12 15 6.5 9.5")],
  "tangent-arc": [tone("M2.5 18A1.5 1.5 0 1 0 5.5 18A1.5 1.5 0 1 0 2.5 18Z"), line("M4 18H11M11 18A6 6 0 0 0 17 12V4")],
  // The more sketch shapes (step 52c): a rectangle round its centre, one from three corners, a circle through three points,
  // a polygon (corners on a circle, or sides round one), a slot by its centres or by its ends, and a lone point.
  "centre-rectangle": [tone("M4 6H20V18H4Z"), line("M4 6H20V18H4ZM10.5 12A1.5 1.5 0 1 0 13.5 12A1.5 1.5 0 1 0 10.5 12Z")],
  "three-rectangle": [tone("M3 11 11 3 21 13 13 21Z"), line("M3 11 11 3 21 13 13 21Z")],
  "three-circle": [tone("M10.5 4A1.5 1.5 0 1 0 13.5 4A1.5 1.5 0 1 0 10.5 4ZM3.57 16A1.5 1.5 0 1 0 6.57 16A1.5 1.5 0 1 0 3.57 16ZM17.43 16A1.5 1.5 0 1 0 20.43 16A1.5 1.5 0 1 0 17.43 16Z"), line("M4 12A8 8 0 1 1 20 12A8 8 0 1 1 4 12Z")],
  polygon: [tone("M21 12 16.5 19.79H7.5L3 12 7.5 4.21H16.5Z"), line("M21 12 16.5 19.79H7.5L3 12 7.5 4.21H16.5Z")],
  "outside-polygon": [tone("M5.5 12A6.5 6.5 0 1 1 18.5 12A6.5 6.5 0 1 1 5.5 12Z"), line("M21 12 16.5 19.79H7.5L3 12 7.5 4.21H16.5ZM5.5 12A6.5 6.5 0 1 1 18.5 12A6.5 6.5 0 1 1 5.5 12Z")],
  "centre-slot": [tone("M6.5 12A1.5 1.5 0 1 0 9.5 12A1.5 1.5 0 1 0 6.5 12ZM14.5 12A1.5 1.5 0 1 0 17.5 12A1.5 1.5 0 1 0 14.5 12Z"), line("M8 7H16A5 5 0 0 1 16 17H8A5 5 0 0 1 8 7Z")],
  "overall-slot": [tone("M8 7H16A5 5 0 0 1 16 17H8A5 5 0 0 1 8 7Z"), line("M8 7H16A5 5 0 0 1 16 17H8A5 5 0 0 1 8 7ZM3 4V20M21 4V20")],
  point: [tone("M10 12A2 2 0 1 0 14 12A2 2 0 1 0 10 12Z"), line("M12 4V8M12 16V20M4 12H8M16 12H20")],
  project: [tone("M4 14 12 18 20 14 12 10Z"), line("M4 14 12 18 20 14 12 10ZM12 3V9M9.5 6.5 12 9 14.5 6.5")],
  // Select (an arrow pointer) and Delete (a bin), for single sketch curves (missing basics, 2026-11-04).
  select: [tone("M6 3V18L10 14.5 13 21 15.5 20 12.5 13.5H18Z"), line("M6 3V18L10 14.5 13 21 15.5 20 12.5 13.5H18Z")],
  delete: [tone("M7 7H17L16 21H8Z"), line("M7 7H17L16 21H8ZM4.5 7H19.5M9.5 7V4H14.5V7M10.5 10.5V17.5M13.5 10.5V17.5")],
  finish: [tone("M4 12A8 8 0 1 1 20 12A8 8 0 1 1 4 12Z"), line("M8 12.5 11 15.5 16.5 9")],
  snap: [tone("M5 4H10V12A2 2 0 0 0 14 12V4H19V12A7 7 0 0 1 5 12Z"), line("M5 4H10V12A2 2 0 0 0 14 12V4H19V12A7 7 0 0 1 5 12ZM5 8H10M14 8H19")],
  // Files and the app.
  new: [tone("M6 3H14L19 8V21H6Z"), line("M6 3H14L19 8V21H6ZM14 3V8H19M12.5 11.5V17.5M9.5 14.5H15.5")],
  open: [tone("M3 9H21L19 19H5Z"), line("M3 19V5H9L11 7H19V9M3 19 5 9H21L19 19Z")],
  save: [tone("M4 15H20V20H4Z"), line("M4 15V20H20V15M12 3V14M7.5 9.5 12 14 16.5 9.5")],
  export: [tone("M4 15H20V20H4Z"), line("M4 15V20H20V15M12 14V3M7.5 7.5 12 3 16.5 7.5")],
  // The rest of File ▾, each its own drawing. Save As: Save's tray with a pencil over it.
  "save-as": [tone("M4 16H20V20H4Z"), line("M4 16V20H20V16M9 13V10L15.5 3.5 18.5 6.5 12 13Z")],
  // A cloud: the designs kept in the account.
  cloud: [tone("M7 19A4.5 4.5 0 0 1 6.5 10A5.5 5.5 0 0 1 17 9A5 5 0 0 1 17 19Z"), line("M7 19A4.5 4.5 0 0 1 6.5 10A5.5 5.5 0 0 1 17 9A5 5 0 0 1 17 19Z")],
  // A page with older ones behind it: Earlier versions.
  versions: [tone("M10 9H20V21H10Z"), line("M10 9H20V21H10ZM7 17V6H16M4 13V3H12")],
  // A solid in triangles, as an STL file holds it.
  mesh: [tone("M12 3.5 12 20.5 4 15Z"), line("M12 3.5 20 15 12 20.5 4 15ZM12 3.5V20.5")],
  // A taped parcel: the 3MF or OBJ file.
  package: [tone("M4 9H20V20H4Z"), line("M4 9 6.5 4H17.5L20 9V20H4ZM4 9H20M12 4V13")],
  // A framed picture, a hill and the sun.
  picture: [tone("M4 17 9 11 13 15.5 15.5 13 20 17V19H4Z"), line("M4 5H20V19H4ZM4 17 9 11 13 15.5 15.5 13 20 17M14.5 9A1 1 0 1 0 16.5 9A1 1 0 1 0 14.5 9Z")],
  // Three layers one over another: the slicer.
  layers: [tone("M12 3.5 20 7.5 12 11.5 4 7.5Z"), line("M12 3.5 20 7.5 12 11.5 4 7.5ZM4 12 12 16 20 12M4 16.5 12 20.5 20 16.5")],
  // Two links of a chain.
  link: [tone("M3 12A4 4 0 0 1 7 8H10V16H7A4 4 0 0 1 3 12Z"), line("M10 8H7A4 4 0 0 0 7 16H10M14 8H17A4 4 0 0 1 17 16H14M8.5 12H15.5")],
  // Books on a shelf, one leaning: the public library.
  publish: [tone("M4 5H8.5V19H4Z"), line("M4 5H8.5V19H4ZM8.5 8H13V19H8.5M15 8.5 18.5 7.5 21 18 17.5 19ZM3 21.5H21")],
  // A pointer with waves from it: designing live together.
  live: [tone("M4 4 9.5 19 12 12.5 18.5 10Z"), line("M4 4 9.5 19 12 12.5 18.5 10ZM15 20A7 7 0 0 0 20.5 14.5")],
  // A clipboard of lines: the print log.
  log: [tone("M5 5H19V21H5Z"), line("M5 5H19V21H5ZM9 3H15V7H9ZM8.5 12H15.5M8.5 16H13")],
  // A page of code, two brackets on it: plain JSON.
  code: [tone("M4 4H20V20H4Z"), line("M4 4H20V20H4ZM10 9 7 12 10 15M14 9 17 12 14 15")],
  // Three dots: more.
  more: [line("M4.5 12A1 1 0 1 0 6.5 12A1 1 0 1 0 4.5 12ZM11 12A1 1 0 1 0 13 12A1 1 0 1 0 11 12ZM17.5 12A1 1 0 1 0 19.5 12A1 1 0 1 0 17.5 12Z")],
  undo: [line("M9 5 4 10 9 15M4 10H14.5A5.5 5.5 0 0 1 14.5 21H11")],
  redo: [line("M15 5 20 10 15 15M20 10H9.5A5.5 5.5 0 0 0 9.5 21H13")],
  settings: [tone("M9 12A3 3 0 1 0 15 12A3 3 0 1 0 9 12Z"), line("M12 3V5.5M12 18.5V21M3 12H5.5M18.5 12H21M5.6 5.6 7.4 7.4M16.6 16.6 18.4 18.4M5.6 18.4 7.4 16.6M16.6 7.4 18.4 5.6M6.5 12A5.5 5.5 0 1 0 17.5 12A5.5 5.5 0 1 0 6.5 12Z")],
  // An open book (the guide), its pages curving down to the spine: the left page in the second tone.
  guide: [tone("M12 7C10 5.5 7 5 3 5.5V18.5C7 18 10 18.5 12 20Z"), line("M12 7C10 5.5 7 5 3 5.5V18.5C7 18 10 18.5 12 20C14 18.5 17 18 21 18.5V5.5C17 5 14 5.5 12 7ZM12 7V20")],
  ai: [tone("M10 4 11.75 9.25 17 11 11.75 12.75 10 18 8.25 12.75 3 11 8.25 9.25Z"), line("M10 4 11.75 9.25 17 11 11.75 12.75 10 18 8.25 12.75 3 11 8.25 9.25ZM18 3V7M16 5H20")],
  // One person: the account button (optional sign-in).
  account: [tone("M6 20A6 6 0 0 1 18 20Z"), line("M9 8A3 3 0 1 0 15 8A3 3 0 1 0 9 8ZM6 20A6 6 0 0 1 18 20")],
  // A speech bubble with two lines of words (Feedback, Ben 2026-12-10): its tail at the lower left.
  feedback: [tone("M4 5H20V16H10L6 20V16H4Z"), line("M4 5H20V16H10L6 20V16H4ZM8 9H16M8 12H13")],
  community: [tone("M3 20A6 6 0 0 1 15 20Z"), line("M6 9A3 3 0 1 0 12 9A3 3 0 1 0 6 9ZM3 20A6 6 0 0 1 15 20M15 6.5A2.5 2.5 0 1 1 15 11.5M17 14.5A5 5 0 0 1 21 19.5")],
  // The browser's rows.
  body: [tone("M12 3.5 20 7.5V16.5L12 20.5 4 16.5V7.5Z"), line("M12 3.5 20 7.5V16.5L12 20.5 4 16.5V7.5ZM4 7.5 12 11.5 20 7.5M12 11.5V20.5")],
  folder: [tone("M3 8H21V19H3Z"), line("M3 19V5H9L11 8H21V19Z")],
  feature: [tone("M5 5H19V19H5Z"), line("M5 5H19V19H5ZM9 9H15M9 12H15M9 15H12.5")],
  origin: [tone("M3 19A2 2 0 1 0 7 19A2 2 0 1 0 3 19Z"), line("M5 19V4M5 19H20M5 19 14 10M2.5 6.5 5 4 7.5 6.5M17.5 16.5 20 19 17.5 21.5")],
  eye: [tone("M9 12A3 3 0 1 0 15 12A3 3 0 1 0 9 12Z"), line("M2.5 12C5 7 8.25 5 12 5S19 7 21.5 12C19 17 15.75 19 12 19S5 17 2.5 12ZM9 12A3 3 0 1 0 15 12A3 3 0 1 0 9 12Z")],
  plane: [tone("M3 16 8 8H21L16 16Z"), line("M3 16 8 8H21L16 16Z")],
  axis: [line("M4 20 20 4M14 4H20V10")],
  profile: [tone("M4 6H14L20 12 14 18H4Z"), line("M4 6H14L20 12 14 18H4Z")],
  "eye-off": [line("M2.5 12C5 7 8.25 5 12 5S19 7 21.5 12C19 17 15.75 19 12 19S5 17 2.5 12ZM4 20 20 4")],
  // The sketch constraints (step 47d2): a level line with its bar, an upright one, two ends on one point, a pinned point.
  horizontal: [tone("M3 15A2 2 0 1 0 7 15A2 2 0 1 0 3 15Z"), line("M5 15H19M8 8H16"), tone("M17 15A2 2 0 1 0 21 15A2 2 0 1 0 17 15Z")],
  vertical: [tone("M7 5A2 2 0 1 0 11 5A2 2 0 1 0 7 5Z"), line("M9 5V19M16 8V16"), tone("M7 19A2 2 0 1 0 11 19A2 2 0 1 0 7 19Z")],
  coincident: [line("M3 20 12 12M12 12 20 4M4 4 12 12"), tone("M9.5 12A2.5 2.5 0 1 0 14.5 12A2.5 2.5 0 1 0 9.5 12Z")],
  fix: [tone("M7 11H17V20H7Z"), line("M7 11H17V20H7ZM9 11V8A3 3 0 0 1 15 8V11")],
  // Separate: two lines' ends parted at a corner.
  separate: [line("M3 20 10 9M21 20 14 9"), tone("M8 7A2 2 0 1 0 12 7A2 2 0 1 0 8 7Z"), tone("M13 5A2 2 0 1 0 17 5A2 2 0 1 0 13 5Z")],
  // A construction line (step 47f): a dashed line between two end points.
  construction: [tone("M3 19A2 2 0 1 0 7 19A2 2 0 1 0 3 19Z"), line("M7 17 9 15M11 13 13 11M15 9 17 7"), tone("M17 5A2 2 0 1 0 21 5A2 2 0 1 0 17 5Z")],
  // A size (step 47e): a dimension line between two end marks, its arrowheads in, the value's box above.
  dimension: [tone("M9 4H15V8H9Z"), line("M4 10V20M20 10V20M4 15H20M7 12.5 4 15 7 17.5M17 12.5 20 15 17 17.5")],
  // The menus' own mark.
  chevron: [line("M7 10 12 15 17 10")],
  // Pausing and playing a moving picture (the home screen's background).
  pause: [tone("M7 5H10V19H7ZM14 5H17V19H14Z"), line("M7 5H10V19H7ZM14 5H17V19H14Z")],
  play: [tone("M7 4.5 19 12 7 19.5Z"), line("M7 4.5 19 12 7 19.5Z")],
  // Folding the home screen away to watch the background, and bringing it back: two arrowheads pointing in to a line, and out from it.
  fold: [tone("M7 4 12 9 17 4ZM7 20 12 15 17 20Z"), line("M7 4 12 9 17 4ZM7 20 12 15 17 20ZM4 12H20")],
  unfold: [tone("M7 9 12 4 17 9ZM7 15 12 20 17 15Z"), line("M7 9 12 4 17 9ZM7 15 12 20 17 15ZM4 12H20")],
} satisfies Record<string, readonly IconPart[]>;

export type IconName = keyof typeof ICONS;

/** Every icon's name, in the order above. */
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** The grid every icon is drawn on, and how far in from its edge the marks stay. */
export const ICON_GRID = 24;
export const ICON_MARGIN = 2;
/** The width of an icon's lines, in grid units. */
export const ICON_LINE = 1.75;
/** How strong the second tone is, as a share of the line colour. */
export const ICON_TONE = 0.35;

/**
 * The icon as an <svg> in `doc`, `size` px square, hidden from screen
 * readers (the button it sits on carries the words). Class `icon`, and
 * `data-icon` its name.
 */
export function iconSvg(doc: Document, name: IconName, size = 20): SVGSVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(NS, "svg") as SVGSVGElement;
  svg.setAttribute("viewBox", `0 0 ${ICON_GRID} ${ICON_GRID}`);
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "icon");
  svg.dataset.icon = name;
  for (const part of ICONS[name]) {
    const path = doc.createElementNS(NS, "path");
    path.setAttribute("d", part.d);
    if (part.tone) {
      path.setAttribute("class", "icon-tone"); // its colour by what the tool does: styles/icon.css
      path.setAttribute("fill", "currentColor");
      path.setAttribute("fill-opacity", String(ICON_TONE));
      path.setAttribute("stroke", "none");
    } else {
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", String(ICON_LINE));
      path.setAttribute("stroke-linecap", "round");
      path.setAttribute("stroke-linejoin", "round");
    }
    svg.append(path);
  }
  return svg;
}

/**
 * Puts icon `name` before an element's words (U0f): the words move into a
 * `.tool-word` span, which a toolbar may hide from sight (toolbar-group.css)
 * while they stay the element's accessible name, so a screen reader and the
 * tests read the same words as before. Returns the element.
 */
export function withIcon<T extends HTMLElement>(el: T, name: IconName, size = 20): T {
  const doc = el.ownerDocument;
  const word = doc.createElement("span");
  word.className = "tool-word";
  word.append(...el.childNodes);
  el.replaceChildren(iconSvg(doc, name, size), word);
  el.classList.add("with-icon");
  return el;
}
