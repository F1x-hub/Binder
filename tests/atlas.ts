import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { AtlasData } from '@/lib/atlas/format';

/** Списки карт, которые едут внутри расширения (public/atlas), — для setAtlasReader под Node. */
export const readAtlas = async (lang: string): Promise<AtlasData> =>
  JSON.parse(gunzipSync(readFileSync(new URL(`../public/atlas/${lang}.gz`, import.meta.url))).toString('utf8')) as AtlasData;
