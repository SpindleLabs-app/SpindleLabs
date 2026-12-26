// The type of file LaserLab saves (SVG or DXF), what each is for in words, and the last choice remembered in this browser.
// It is about the laser program on this computer, not about the design, so it is never put in the project.

export type FileType = "svg" | "dxf";

export const FILE_TYPE_KEY = "spindlelabs.laser.file-type";

/** The file type last chosen, or SVG when none was kept, the value is not one of ours, or storage is blocked. */
export function rememberedFileType(storage: Pick<Storage, "getItem"> | null): FileType {
  try {
    return storage?.getItem(FILE_TYPE_KEY) === "dxf" ? "dxf" : "svg";
  } catch {
    return "svg";
  }
}

/** Keeps the file type chosen; with storage blocked it holds until the page is loaded again. */
export function keepFileType(storage: Pick<Storage, "setItem"> | null, type: FileType): void {
  try {
    storage?.setItem(FILE_TYPE_KEY, type);
  } catch {
    // Blocked or full: the choice still holds for this page.
  }
}

/** Said under the choice: who the file is for (`who`, left out on a phone, where the sheet is short and the help says it), and what it holds that the laser program has to be told. */
export const FILE_SAYS: Readonly<Record<FileType, { who: string; holds: string }>> = {
  svg: { who: "For most laser programs.", holds: "In the file, cut is red, score blue, engrave black." },
  dxf: { who: "For CAD-style programs.", holds: "In the file, cut is red, score blue, engrave black. A DXF can't hold a filled shape, so an engraving is its outline on the ENGRAVE layer: set that layer to fill in your laser program." },
};
