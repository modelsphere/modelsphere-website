import type { IncomingMessage, ServerResponse } from 'node:http';

// Only the two local Node servers lack the deployed /model-catalog/ bundle.
export function catalogRedirect({
  method,
  url,
}: Pick<IncomingMessage, 'method' | 'url'>) {
  if (method !== 'GET' && method !== 'HEAD') return;
  const path = url?.split('?')[0] ?? '';
  const pages = 'https://modelsphere.github.io';
  if (path === '/model-catalog/index-v2.json') return pages + path;
  const match =
    /^\/model-catalog\/(?:raw\/([a-f0-9]{40})\/)?(models\/[a-z0-9][a-z0-9._-]*\/[\w.-]+\.(?:yaml|html|history\.json))$/.exec(
      path,
    );
  if (!match) return;
  const [, commit, file] = match;
  if (!commit) return pages + path;
  if (!file.endsWith('.json'))
    return `https://raw.githubusercontent.com/modelsphere/model-catalog/${commit}/${file}`;
}

export function redirectCatalog(
  req: IncomingMessage,
  res: ServerResponse,
  next?: () => void,
) {
  const location = catalogRedirect(req);
  if (!location) {
    next?.();
    return false;
  }
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' }).end();
  return true;
}

export default function localCatalog() {
  return {
    name: 'local-catalog',
    configureWebpack: () => ({
      devServer: {
        setupMiddlewares(middlewares: unknown[]) {
          // Docusaurus concatenates both hooks' arrays. Move entries to avoid duplicates.
          return [redirectCatalog, ...middlewares.splice(0)];
        },
      },
    }),
  };
}
