// A small picture of each project kept in this browser, for the home screen's cards: taken as the project is left, kept
// in a database of its own so a full or lost one never touches the projects, never sent anywhere. A picture is a nicety:
// every failure here reads as "no picture".

import type { KeyValue } from "./key-value.ts";

const PREFIX = "picture:";
/** The longest picture kept, as a data URL's characters: a 480 x 300 one is about 20,000. */
export const PICTURE_LIMIT = 200_000;

export interface ProjectPictures {
  /** Keeps `url` (a data URL of an image) as `id`'s picture; anything else, or one past the limit, is not kept. */
  keep(id: string, url: string): Promise<void>;
  /** `id`'s picture, or null. */
  of(id: string): Promise<string | null>;
  forget(id: string): Promise<void>;
  /** Forgets every picture whose project is not among `ids` (deleted in another tab). */
  keepOnly(ids: readonly string[]): Promise<void>;
}

const isPicture = (url: string) => /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(url);

export function projectPictures(kv: KeyValue): ProjectPictures {
  const quietly = <T>(work: Promise<T>, otherwise: T) => work.catch(() => otherwise);
  return {
    keep: async (id, url) => {
      if (url.length <= PICTURE_LIMIT && isPicture(url)) await quietly(kv.set(PREFIX + id, url), undefined);
    },
    of: async (id) => {
      const url = await quietly(kv.get(PREFIX + id), undefined);
      return url !== undefined && isPicture(url) ? url : null;
    },
    forget: (id) => quietly(kv.delete(PREFIX + id), undefined),
    keepOnly: async (ids) => {
      const kept = new Set(ids.map((id) => PREFIX + id));
      for (const key of await quietly(kv.keys(PREFIX), [])) if (!kept.has(key)) await quietly(kv.delete(key), undefined);
    },
  };
}
