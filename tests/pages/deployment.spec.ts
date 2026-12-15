import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import baseline from '../../content/catalog/baseline.json';
import { readBlogExpectations } from '../helpers/blog-expectations';
const report = readFileSync('tests/fixtures/catalog/mimo-report.html', 'utf8');

const prefix = process.env.SITE_BASE_URL ?? '/';
const origin = process.env.SITE_ORIGIN ?? 'https://modelsphere.tech';
const mock = process.env.TEST_DOCS_MODE !== 'none';
const blog = readBlogExpectations();
const model = baseline.models.find((m) => m.name === 'mimo-v2.5')!;
const recipe = model.variants.find(
  (v) => v.id === 'sglang-tp8-h100-optimized',
)!;

test.beforeEach(async ({ page }) => {
  await page.route(
    'https://modelsphere.github.io/model-catalog/**',
    (route) => {
      if (route.request().url().endsWith('index-v2.json'))
        return route.fulfill({ json: baseline });
      if (route.request().url().endsWith('.history.json'))
        return route.fulfill({
          json: {
            model: model.name,
            id: recipe.id,
            path: recipe.path,
            revisions: [
              {
                version: recipe.version,
                commit: recipe.commit,
                digest: recipe.digest,
                subject: 'Published source revision',
              },
            ],
          },
        });
      return route.abort();
    },
  );
  await page.route(
    'https://raw.githubusercontent.com/modelsphere/model-catalog/**',
    (route) => {
      if (route.request().url().endsWith('.yaml'))
        return route.fulfill({
          body: readFileSync('tests/fixtures/catalog/mimo.yaml', 'utf8'),
          contentType: 'text/plain',
        });
      if (route.request().url().endsWith('mimo-v2.5-h100-report.html'))
        return route.fulfill({
          body: report,
          contentType: 'text/html',
        });
      return route.abort();
    },
  );
});

test('home loads its assets and all internal links under the deployment path', async ({
  page,
  request,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    const address = new URL(r.url());
    if (
      address.origin === new URL(baseURL!).origin &&
      address.pathname.startsWith(prefix) &&
      r.status() >= 400
    )
      errors.push(`${r.status()} ${r.url()}`);
  });
  await page.goto('./');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('.site-brand')).toHaveAttribute('href', prefix);
  await expect(page.locator('.desktop-nav [aria-current="page"]')).toHaveText(
    '首页',
  );
  await expect(page.locator('.community-footer')).toBeVisible();
  expect(
    await page
      .locator('a[href^="/"]')
      .evaluateAll(
        (links, base) =>
          links.every((link) => link.getAttribute('href')!.startsWith(base)),
        prefix,
      ),
  ).toBe(true);
  expect(
    await page
      .locator('.site-brand img')
      .evaluateAll((images) =>
        images.every((img) => (img as HTMLImageElement).naturalWidth > 0),
      ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      document.fonts.check(
        '20px "ModelSphere Home Symbols"',
        'radar speed sync',
      ),
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
  const quickstart = page
    .locator('#get-started')
    .getByRole('link', { name: '立即部署', exact: true });
  const target = `${prefix}${mock ? 'docs/quickstart' : 'docs'}`;
  await expect(quickstart).toHaveAttribute('href', target);
  expect((await request.get(new URL(target, baseURL).href)).status()).toBe(200);
});

test('catalog filters, recipe tabs, legacy redirects and return links preserve the prefix', async ({
  page,
}) => {
  await page.goto('models?q=mimo-v2.5&sort=name-asc');
  await expect(page.locator('[data-catalog-enhanced="true"]')).toBeVisible();
  const input = page.getByRole('textbox', { name: '搜索模型与调优' });
  await input.fill('mimo-v2.5');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await page.getByRole('button', { name: '配方', exact: true }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === `${prefix}models` &&
      url.searchParams.get('view') === 'recipes' &&
      url.searchParams.get('q') === model.name &&
      url.searchParams.get('sort') === 'name-asc',
  );
  const card = page.locator(`[data-recipe-id="${model.name}/${recipe.id}"]`);
  await card
    .getByRole('link', { name: `查看 ${recipe.id} 性能对照`, exact: true })
    .click();
  await expect(
    page.getByRole('tab', { name: '性能对照', selected: true }),
  ).toBeVisible();
  await expect(
    page.frameLocator('iframe[title="原始性能对照报告"]').locator('body'),
  ).toContainText('119.9%');
  await page.getByRole('tab', { name: '部署配置' }).click();
  await expect(page).toHaveURL(
    (url) => url.pathname === `${prefix}recipe` && url.search.length > 0,
  );
  await expect(
    page.getByRole('tab', { name: '部署配置', selected: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    model.displayName?.trim() || model.name,
  );
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: '版本历史' })).toHaveCount(0);
  await page.getByRole('tab', { name: '性能对照' }).click();
  expect(new URL(page.url()).searchParams.get('tab')).toBe('performance');
  await page.goBack();
  await expect(
    page.getByRole('tab', { name: '部署配置', selected: true }),
  ).toBeVisible();
  const params = new URLSearchParams({
    modelId: model.name,
    recipeId: recipe.id,
    dataVersion: baseline.commit,
    returnTo: '/models?q=mimo-v2.5',
  });
  await page.goto(`models/report?${params}`);
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === `${prefix}recipe` &&
      url.searchParams.get('tab') === 'performance',
  );
  await expect(
    page.getByRole('tab', { name: '性能对照', selected: true }),
  ).toBeVisible();
  await expect(
    page.locator(`a[href="${prefix}models?q=mimo-v2.5"]`).first(),
  ).toBeVisible();
});

test('direct documents, blog routes, 404 responses and version metadata work under the prefix', async ({
  page,
  request,
  baseURL,
}) => {
  for (const route of [
    'docs',
    'blog',
    'model?id=mimo-v2.5',
    'en/model?id=mimo-v2.5',
    'models/detail?modelId=mimo-v2.5',
    'models/evidence',
    'community',
  ]) {
    const response = await page.goto(route);
    expect(response?.status()).toBe(200);
    await expect(page.locator('h1').first()).toBeAttached();
    await page.reload();
    expect(new URL(page.url()).pathname.startsWith(prefix)).toBe(true);
  }
  const missing = await request.get(`${baseURL}missing-pages-route`);
  expect(missing.status()).toBe(404);
  const version = await (await request.get(`${baseURL}version.json`)).json();
  expect(version.baseUrl).toBe(prefix);
  expect(version.target).toBe(
    process.env.TEST_BUILD_TARGET ?? (mock ? 'preview' : 'release'),
  );
  expect(version.commit).toMatch(/^[a-f0-9]{40}$/);
  expect(Array.isArray(version.blogRoutes)).toBe(true);
  expect([...version.blogRoutes].sort()).toEqual(
    blog.posts
      .filter((post) => post.kind === 'internal')
      .map((post) => post.href)
      .sort(),
  );
  for (const route of version.blogRoutes as string[]) {
    const response = await request.get(new URL(route.slice(1), baseURL).href);
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('<h1');
  }
  expect(Array.isArray(version.docsRoutes)).toBe(true);
  if (mock) expect(version.docsRoutes).toContain('/docs');
  else expect(version.docsRoutes).toEqual([]);
  for (const route of version.docsRoutes as string[]) {
    const response = await request.get(new URL(route.slice(1), baseURL).href);
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain('<h1');
  }
});

if (blog.source === 'mock') {
  test('preview blog covers, filters, canonical links and search navigate within the deployment path', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('blog');
    await expect(page.locator('[data-blog-enhanced="true"]')).toBeVisible();
    await page
      .getByRole('searchbox', { name: '搜索文章', exact: true })
      .fill('平台');
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    expect(new URL(page.url()).pathname).toBe(prefix + 'blog');
    expect(new URL(page.url()).searchParams.get('q')).toBe('平台');
    await page.goto('blog/example-blog-platform');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]').last()).toHaveAttribute(
      'href',
      `${origin}${prefix}blog/example-blog-platform`,
    );
    expect(
      await page
        .locator('picture img')
        .first()
        .evaluate((img) => (img as HTMLImageElement).naturalWidth > 0),
    ).toBe(true);
    await page.getByRole('button', { name: /搜索/ }).first().click();
    await page.getByRole('searchbox', { name: '搜索文档和博客' }).fill('部署');
    await expect(page.locator('[data-search-result]').first()).toBeVisible();
    await page.locator('[data-search-result]').first().click();
    expect(new URL(page.url()).pathname.startsWith(prefix)).toBe(true);
    expect(errors).toEqual([]);
  });
}

if (process.env.TEST_DOCS_MODE === 'content') {
  test('local documentation images load without scripts and stay within the mobile viewport', async ({
    browser,
    baseURL,
  }) => {
    for (const javaScriptEnabled of [true, false]) {
      const context = await browser.newContext({
        javaScriptEnabled,
        viewport: { width: 390, height: 844 },
      });
      try {
        const page = await context.newPage();
        const address = new URL(
          'docs',
          baseURL!.endsWith('/') ? baseURL : `${baseURL}/`,
        );
        const response = await page.goto(address.href);
        expect(response?.status()).toBe(200);
        const image = page.getByRole('img', {
          name: 'ModelSphere 标识',
          exact: true,
        });
        await expect(image).toBeVisible();
        await expect
          .poll(() =>
            image.evaluate((node: HTMLImageElement) => node.naturalWidth),
          )
          .toBeGreaterThan(0);
        const src = await image.getAttribute('src');
        const asset = new URL(src!, page.url());
        expect(asset.pathname.startsWith(new URL(baseURL!).pathname)).toBe(
          true,
        );
        const result = await context.request.get(asset.href);
        expect(result.status()).toBe(200);
        expect(result.headers()['content-type']).toContain('image/png');
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        ).toBe(true);
      } finally {
        await context.close();
      }
    }
  });
}
