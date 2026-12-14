import { WorkbenchError } from './index.ts';

export type DefaultBundleResource = Readonly<{
  kind: 'skill' | 'plugin';
  id: string;
  version: string;
  packageDigest?: string;
}>;
export type DefaultBundle = Readonly<{
  schemaVersion: 2;
  id: string;
  revision: string;
  source: { url: string; registryId: string; keyId: string; allowHttp?: boolean } | null;
  resources: readonly DefaultBundleResource[];
  defaults?: Readonly<{ globalEngines?: readonly string[] }>;
}>;
export type DefaultBundleStatus = {
  id: string;
  revision: string;
  running: boolean;
  resources: Array<
    DefaultBundleResource & {
      state: 'pending' | 'installed' | 'preserved' | 'failed';
      error?: string;
    }
  >;
};

/** The application owns this manifest. Resource bytes still enter through Hub verification. */
export function parseDefaultBundle(input: unknown): DefaultBundle {
  const fail = (): never => {
    throw new WorkbenchError('bundle_invalid', '默认资源清单无效', 400);
  };
  const object = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
    return value as Record<string, unknown>;
  };
  const value = object(input);
  if (
    Object.keys(value).some(
      (key) => !['schemaVersion', 'id', 'revision', 'source', 'resources', 'defaults'].includes(key)
    ) ||
    value.schemaVersion !== 2 ||
    typeof value.id !== 'string' ||
    !/^[a-z][a-z0-9-]{0,63}$/.test(value.id) ||
    typeof value.revision !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(value.revision) ||
    !Array.isArray(value.resources) ||
    value.resources.length > 100
  )
    return fail();
  let source: DefaultBundle['source'] = null;
  if (value.source !== null) {
    const raw = object(value.source);
    if (
      Object.keys(raw).some((key) => !['url', 'registryId', 'keyId', 'allowHttp'].includes(key)) ||
      typeof raw.url !== 'string' ||
      typeof raw.registryId !== 'string' ||
      !/^[-a-zA-Z0-9]{1,100}$/.test(raw.registryId) ||
      typeof raw.keyId !== 'string' ||
      !/^[a-f0-9]{64}$/.test(raw.keyId) ||
      (raw.allowHttp !== undefined && typeof raw.allowHttp !== 'boolean')
    )
      return fail();
    let url: URL;
    try {
      url = new URL(raw.url);
    } catch {
      return fail();
    }
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      (url.protocol === 'http:' && raw.allowHttp !== true)
    )
      return fail();
    source = {
      url: raw.url.replace(/\/$/, ''),
      registryId: raw.registryId,
      keyId: raw.keyId,
      allowHttp: raw.allowHttp,
    };
  }
  let defaults: DefaultBundle['defaults'];
  if (value.defaults !== undefined) {
    const raw = object(value.defaults);
    if (Object.keys(raw).some((k) => !['globalEngines'].includes(k))) return fail();
    if (
      raw.globalEngines !== undefined &&
      (!Array.isArray(raw.globalEngines) ||
        raw.globalEngines.length > 100 ||
        raw.globalEngines.some((id) => typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,62}$/.test(id)) ||
        new Set(raw.globalEngines).size !== raw.globalEngines.length)
    )
      return fail();
    defaults = {
      ...(raw.globalEngines === undefined ? {} : { globalEngines: [...(raw.globalEngines as string[])] }),
    };
  }
  const seen = new Set<string>();
  const resources = value.resources.map((item) => {
    const entry = object(item);
    if (
      Object.keys(entry).some((key) => !['kind', 'id', 'version', 'packageDigest'].includes(key)) ||
      (entry.kind !== 'skill' && entry.kind !== 'plugin') ||
      typeof entry.id !== 'string' ||
      !/^[a-z][a-z0-9._-]{0,63}$/.test(entry.id) ||
      entry.id.includes('..') ||
      (entry.packageDigest !== undefined &&
        (typeof entry.packageDigest !== 'string' || !/^[a-f0-9]{64}$/.test(entry.packageDigest))) ||
      typeof entry.version !== 'string' ||
      !/^\d+\.\d+\.\d+$/.test(entry.version)
    )
      return fail();
    const key = entry.kind + '/' + entry.id;
    if (seen.has(key)) return fail();
    seen.add(key);
    return {
      kind: entry.kind,
      id: entry.id,
      version: entry.version,
      ...(entry.packageDigest === undefined ? {} : { packageDigest: entry.packageDigest }),
    } as DefaultBundleResource;
  });
  return {
    schemaVersion: 2,
    id: value.id,
    revision: value.revision,
    source,
    resources,
    ...(defaults ? { defaults } : {}),
  };
}
