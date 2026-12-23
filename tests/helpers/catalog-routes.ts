import source from '../../content/catalog/source.json';

// raw/ is nested under the index base. Match only JSON metadata here so the
// two handlers never depend on Playwright's registration order.
export const catalogMetadata = `**${new URL(source.baseUrl).pathname}**/*.json`;
export const catalogFiles = `**${new URL(source.rawBase).pathname}**`;
