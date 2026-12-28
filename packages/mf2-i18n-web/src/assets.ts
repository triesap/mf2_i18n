import { memoize, own } from "./messages.ts";
import type { Formatter } from "./prepare.ts";

export type AssetLoader = () => Promise<string>;
export type ByteLoader = (source: string) => Promise<Uint8Array<ArrayBuffer>>;

export async function inlineBytes(url: string): ReturnType<ByteLoader> {
  const separator = url.indexOf(",");
  if (!url.startsWith("data:") || !url.slice(0, separator).endsWith(";base64")) {
    throw new Error("Expected inline MF2 bytes during server rendering");
  }
  return Uint8Array.from(atob(url.slice(separator + 1)), (byte) => byte.charCodeAt(0));
}

export async function fetchBytes(url: string): ReturnType<ByteLoader> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load MF2 asset ${url} (${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

interface Pack<L> {
  readonly locale: L;
  readonly parent?: L;
}

interface RuntimeClass {
  fromLocaleParts(locale: string, parts: {
    manifest: unknown;
    idMap: unknown;
    packs: Record<string, Uint8Array>;
  }): Formatter;
}

export function requiredPacks<L extends string>(packs: readonly Pack<L>[], locale: L): L[] {
  const chain: L[] = [];
  let current: L | undefined = locale;
  while (current !== undefined) {
    if (chain.includes(current)) throw new Error(`Cyclic MF2 pack parents for ${locale}`);
    const found: Pack<L> | undefined = packs.find((pack) => pack.locale === current);
    if (!found) throw new Error(`Missing MF2 pack for ${current}`);
    chain.push(current);
    current = found.parent;
  }
  return chain;
}

export function createRuntimeLoader<L extends string>(
  packs: readonly Pack<L>[],
  sources: Readonly<Record<L, AssetLoader>>,
  read: ByteLoader,
  loadClass: () => Promise<RuntimeClass>,
  loadManifest: () => Promise<unknown>,
  loadIdMap: () => Promise<unknown>,
) {
  const runtimeClass = memoize(loadClass);
  const manifestFor = memoize(loadManifest);
  const idMapFor = memoize(loadIdMap);
  const packBytes = memoize(async (locale: L) => {
    const source = own(sources, locale) as AssetLoader | undefined;
    if (!source) throw new Error(`Missing bundled MF2 pack for ${locale}`);
    return read(await source());
  });

  return async (locale: L) => {
    const [Runtime, manifest, idMap, selected] = await Promise.all([
      runtimeClass.get(undefined), manifestFor.get(undefined), idMapFor.get(undefined),
      Promise.all(requiredPacks(packs, locale).map(async (tag) => [tag, await packBytes.get(tag)] as const)),
    ]);
    try {
      return Runtime.fromLocaleParts(locale, { manifest, idMap, packs: Object.fromEntries(selected) });
    } catch (error) {
      packBytes.clear();
      throw error;
    }
  };
}
