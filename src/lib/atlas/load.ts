import { browser } from 'wxt/browser';
import { additionsFor, savedAdditions } from '@/lib/atlas/additions';
import { extendAtlas } from '@/lib/atlas/extend';
import { ATLAS_VERSION, Atlas, type AtlasData } from '@/lib/atlas/format';
import type { TcgdexLanguage } from '@/lib/languages';
import { inExtension } from '@/lib/tabs';

/** Список карт языка из файла расширения. Сервер разработки отдаёт .gz уже распакованным, Chrome — как есть. */
async function readBundled(lang: TcgdexLanguage): Promise<AtlasData> {
  const path = `/atlas/${lang}.gz` as const;
  const response = await fetch(inExtension() ? browser.runtime.getURL(path as never) : path);
  if (!response.ok) throw new Error(`atlas ${lang}: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const packed = bytes[0] === 0x1f && bytes[1] === 0x8b;
  const text = packed ? new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')) : bytes;
  return (await new Response(text).json()) as AtlasData;
}

let read: (lang: TcgdexLanguage) => Promise<AtlasData> = readBundled;
const opened = new Map<TcgdexLanguage, Promise<Atlas | null>>();
const known = new Map<TcgdexLanguage, Atlas | null>();
const listeners = new Set<() => void>();
let version = 0;

/** Откуда читать списки в тестах под Node: там нет ни расширения, ни сервера. */
export function setAtlasReader(reader: (lang: TcgdexLanguage) => Promise<AtlasData>): void {
  read = reader;
  opened.clear();
  known.clear();
}

/** Список открылся, не открылся или пополнился новым сетом: экраны, которые по нему рисуют, рисуют заново. */
export function setAtlas(lang: TcgdexLanguage, atlas: Atlas | null): void {
  known.set(lang, atlas);
  if (atlas) opened.set(lang, Promise.resolve(atlas));
  version++;
  for (const listener of listeners) listener();
}

/**
 * Список карт языка (src/lib/atlas/format.ts), один на вкладку. null — файла нет или он не открылся:
 * тогда всё ищется в сети, как без списка. Неудача не запоминается.
 */
export function openAtlas(lang: TcgdexLanguage): Promise<Atlas | null> {
  const running = opened.get(lang);
  if (running) return running;
  const pending = Promise.all([read(lang), savedAdditions(lang)])
    .then(([data, saved]) => {
      if (data.v !== ATLAS_VERSION) return null;
      const atlas = new Atlas(data);
      return extendAtlas(atlas, additionsFor(atlas, saved).sets);
    })
    .catch(() => null)
    .then((atlas) => {
      if (!atlas) opened.delete(lang);
      setAtlas(lang, atlas);
      return atlas;
    });
  opened.set(lang, pending);
  return pending;
}

/** Список сразу, без ожидания: undefined — ещё не открыт, null — открыть не удалось. */
export function atlasNow(lang: TcgdexLanguage): Atlas | null | undefined {
  return known.get(lang);
}

/** Подписка на открытие и пополнение списков (для useSyncExternalStore). */
export function subscribeAtlas(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const atlasVersion = (): number => version;
