/**
 * THE TABLE FILES REVALIDATE (6 Dec 2026): `Cache-Control: no-cache` (revalidate by the file's ETag, a 304 when it has not
 * changed) on the precompute table files and the lists, so a table replaced in place under another from/to is never held
 * under the new tables.json entry. Pure, no Vue; vite.config.ts hands it to `vite preview`.
 */

/** A request path for a precompute file: a table (`.bin`, `.bin.gz`) or `tables.json` / `aliases.json`, under the planner's path. */
export function isPrecomputeFile(pathname: string, base: string): boolean {
  const root = base.startsWith('/') ? base : '/';
  const rest = pathname.startsWith(root) ? pathname.slice(root.length) : pathname.replace(/^\//, '');
  return /^precompute\/[^/]+\.(?:bin|bin\.gz)$|^precompute\/(?:tables|aliases)\.json$/.test(rest);
}

interface Req {
  url?: string;
  method?: string;
}
interface Res {
  setHeader(k: string, v: string): unknown;
  writeHead: (...args: never[]) => unknown;
}

/**
 * A middleware that forces `Cache-Control: no-cache` on those files for GET and HEAD, over whatever the static file server
 * sets (it passes its own headers to `writeHead`, which win over `setHeader`), keeping its ETag and the rest.
 */
export function precomputeNoCache(base: string) {
  return (req: Req, res: Res, next: () => void): void => {
    const pathname = (req.url ?? '').split('?')[0];
    if ((req.method === 'GET' || req.method === 'HEAD') && isPrecomputeFile(pathname, base)) {
      res.setHeader('Cache-Control', 'no-cache');
      const writeHead = res.writeHead;
      res.writeHead = function (this: Res, ...args: unknown[]) {
        const given = args.find(a => a && typeof a === 'object' && !Array.isArray(a)) as Record<string, unknown> | undefined;
        if (given) {
          for (const k of Object.keys(given)) if (k.toLowerCase() === 'cache-control') delete given[k];
          given['Cache-Control'] = 'no-cache';
        }
        return (writeHead as (...a: unknown[]) => unknown).apply(this, args);
      } as Res['writeHead'];
    }
    next();
  };
}
