// Fields this SpindleLabs doesn't know (.spindle plan PR 2): a newer SpindleLabs may write fields an older one doesn't
// know on Design's open objects (docs/project-format.md, "Fields this SpindleLabs doesn't know"). The reader keeps
// them, and so does every edit: one that spreads the object it changes keeps them already; one that makes the object
// afresh (a preset changed to another shape or size) carries them over with `carryUnknown`.

/** A preset item's own keys (Feature's) and its intent's. */
export const FEATURE_KEYS = ["id", "intent", "provenance", "dependsOn", "suppressed"] as const;
export const INTENT_KEYS = ["type", "parameters", "summary"] as const;
/** Every parameter a preset (a box, cylinder, sphere, or an extrude of a ready-made profile) is made with. */
export const PRESET_PARAMETER_KEYS = ["width", "depth", "height", "diameter", "centreZ", "profile", "distance"] as const;
/** A ready-made profile's keys. */
export const PROFILE_KEYS = ["id", "kind", "width", "depth", "plane"] as const;

/**
 * `made`, an object made afresh in place of `old`, with each field of `old` that is none of `known` (so this
 * SpindleLabs doesn't know it) and that `made` doesn't set: added after `made`'s own, as they were.
 */
export function carryUnknown<T extends object>(made: T, old: object | undefined, known: readonly string[]): T {
  if (old === undefined) return made;
  const extra = Object.keys(old).filter((k) => !known.includes(k) && !Object.hasOwn(made, k));
  // Spread from fromEntries, both defining keys (never assigning), so even a "__proto__" field stays a field.
  return { ...made, ...Object.fromEntries(extra.map((k) => [k, (old as Record<string, unknown>)[k]])) };
}
