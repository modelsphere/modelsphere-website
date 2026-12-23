import { expect, it } from 'vitest';
import { catalogRedirect } from '../../scripts/local-catalog';

const commit = 'a'.repeat(40);
it.each([
  'index-v2.json',
  'models/model-a/fp8.yaml',
  'models/model-a/fp8.history.json',
  'models/model-a/Report_01.html',
])('uses Pages for the local catalog file %s', (file) => {
  expect(
    catalogRedirect({ method: 'GET', url: `/model-catalog/${file}?local=1` }),
  ).toBe(`https://modelsphere.github.io/model-catalog/${file}`);
});

it.each(['fp8.yaml', 'Report_01.html'])(
  'preserves the commit for %s',
  (file) => {
    const path = `${commit}/models/model-a/${file}`;
    expect(
      catalogRedirect({ method: 'HEAD', url: `/model-catalog/raw/${path}` }),
    ).toBe(
      `https://raw.githubusercontent.com/modelsphere/model-catalog/${path}`,
    );
  },
);

it.each([
  ['POST', '/model-catalog/index-v2.json'],
  ['GET', '/models'],
  ['GET', '/model-catalog//other.example'],
  ['GET', '/model-catalog/models/../file.yaml'],
  ['GET', '/model-catalog/models/model-a/%2fetc.yaml'],
  ['GET', '/model-catalog/raw/main/models/model-a/fp8.yaml'],
  ['GET', `/model-catalog/raw/${commit}/models/model-a/fp8.history.json`],
])('leaves %s %s to the local server', (method, url) => {
  expect(catalogRedirect({ method, url })).toBeUndefined();
});
