import { catalogMetadata, catalogFiles } from '../helpers/catalog-routes';
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import baseline from '../../content/catalog/baseline.json';
import { parseCatalog } from '../../src/features/catalog/data';
const report = readFileSync('tests/fixtures/catalog/mimo-report.html', 'utf8');
const yaml = readFileSync('tests/fixtures/catalog/mimo.yaml', 'utf8');
const m = baseline.models.find((m) => m.name === 'mimo-v2.5')!;
const variant = m.variants.find((v) => v.id === 'sglang-tp8-h100-optimized')!;
function reportBody(page: Page) {
  return page.frameLocator('iframe[title="原始性能对照报告"]').locator('body');
}
async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function selectFamily(page: Page, family: string) {
  const row = page.getByRole('group', { name: '模型家族' });
  const button = row.locator(`button[value="${family}"]`);
  const expand = row.getByRole('button', { name: '展开' });
  if (!(await button.isVisible())) await expand.click();
  await button.click();
}

test.beforeEach(async ({ page }) => {
  await page.route(catalogMetadata, (route) => {
    const url = route.request().url();
    if (url.endsWith('index-v2.json')) return route.fulfill({ json: baseline });
    if (url.endsWith('.history.json'))
      return route.fulfill({
        json: {
          model: m.name,
          id: variant.id,
          path: variant.path,
          revisions: [
            {
              version: variant.version,
              commit: variant.commit,
              digest: variant.digest,
              releaseDate: variant.releaseDate,
              subject: 'Published source revision',
            },
          ],
        },
      });
    return route.abort();
  });
  await page.route(catalogFiles, (route) => {
    if (route.request().url().endsWith('.yaml'))
      return route.fulfill({ body: yaml, contentType: 'text/plain' });
    if (route.request().url().endsWith('mimo-v2.5-h100-report.html'))
      return route.fulfill({
        body: report,
        contentType: 'text/html',
      });
    return route.abort();
  });
});
for (const width of [390, 1440])
  test(`catalog always hides deprecated records without a switch at ${width}px`, async ({
    page,
  }, info) => {
    const source = structuredClone(parseCatalog(baseline));
    const retiredModel = source.models.find(
      (model) => model.name === 'glm5.3',
    )!;
    retiredModel.deprecated = true;
    const mixedModel = source.models.find((model) => model.name === m.name)!;
    mixedModel.variants.find((recipe) => recipe.id === variant.id)!.deprecated =
      'Replaced';
    await page.route('**/index-v2.json', (route) =>
      route.fulfill({ json: source }),
    );
    await page.setViewportSize({ width, height: 1000 });
    async function openCatalog(url: string) {
      const loaded = page.waitForResponse((response) =>
        response.url().endsWith('/index-v2.json'),
      );
      await page.goto(url);
      expect((await loaded).status()).toBe(200);
      await expect(page.locator('main')).toHaveAttribute(
        'data-catalog-status',
        'live',
      );
    }
    await openCatalog(`/models?q=${m.name}&view=recipes&hidedep=0`);
    await expect(page.locator('[data-recipe-id]')).toHaveCount(1);
    await expect(
      page.locator(`[data-recipe-id="${m.name}/${variant.id}"]`),
    ).toHaveCount(0);
    const statistics = page.getByRole('region', { name: '目录统计' });
    await expect(statistics.locator('strong').nth(0)).toHaveText('26');
    await expect(statistics.locator('strong').nth(1)).toHaveText(
      String(72 - retiredModel.variants.length - 1),
    );
    await page.getByText('更多筛选', { exact: true }).click();
    await expect(
      page.getByRole('checkbox', { name: '隐藏已弃用记录' }),
    ).toHaveCount(0);
    await expect(page.getByText('隐藏已弃用记录', { exact: true })).toHaveCount(
      0,
    );
    await page.screenshot({
      path: info.outputPath(`catalog-active-only-${width}.png`),
      fullPage: true,
    });
    await choose(page, '排序方式', '按模型名称 A–Z');
    expect(new URL(page.url()).searchParams.has('hidedep')).toBe(false);
    await openCatalog(`/models?q=${m.name}&view=models&layout=table&hidedep=0`);
    await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(1);
    await expect(page.getByRole('table')).not.toContainText(variant.id);
    await openCatalog(`/models?q=${retiredModel.name}&view=recipes&hidedep=0`);
    await expect(page.locator('[data-recipe-id]')).toHaveCount(0);
  });

for (const width of [320, 1440]) {
  test(`collapsed more filters show only active choices at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/models');
    const form = page.getByRole('search');
    const summary = form.locator('summary');
    const toggle = summary.getByText('更多筛选', { exact: true });
    const values = summary.locator('strong:visible');
    await expect(summary).toHaveText('更多筛选');
    await toggle.click();
    await choose(page, '推理引擎', 'sglang');
    await expect(values).toHaveCount(0);
    await toggle.click();
    await expect(values).toHaveText(['sglang']);
    await expect(summary).toContainText('推理引擎 sglang');
    await toggle.click();
    await choose(page, '配方', '基线');
    await choose(page, '部署拓扑', '单节点');
    await toggle.click();
    await expect(values).toHaveText(['sglang', '基线', '单节点']);
    await page.reload();
    await expect(values).toHaveText(['sglang', '基线', '单节点']);
    await expect(form.getByRole('combobox')).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await summary
      .locator('..')
      .locator('..')
      .screenshot({ path: info.outputPath('more-filters.png') });
    await toggle.click();
    await expect(values).toHaveCount(0);
    await choose(page, '配方', '全部配方');
    await toggle.click();
    await expect(values).toHaveText(['sglang', '单节点']);
    await form.getByRole('button', { name: '重置筛选' }).click();
    await expect(summary).toHaveText('更多筛选');
    await page.goBack();
    await expect(values).toHaveText(['sglang', '单节点']);
    await page.goto(
      '/en/models?engine=sglang&role=baseline&topology=single-node',
    );
    await expect(values).toHaveText(['sglang', 'Baseline', 'Single node']);
  });
}

for (const path of [
  '/models',
  '/models?view=recipes',
  '/model?id=glm-5.3-flash',
]) {
  test(`clicking an active filter removes only that value on ${path}`, async ({
    page,
  }) => {
    const params = new URLSearchParams(
      'family=glm&vendor=nvidia&engine=sglang&role=baseline&hardware=NVIDIA-H100-80GB-HBM3&hardware=NVIDIA-B300-SXM6-AC',
    );
    await page.goto(path + (path.includes('?') ? '&' : '?') + params);
    const filters = page.getByRole('group', { name: '硬件型号' });
    const h100 = filters.getByRole('checkbox', { name: /H100/ });
    const b300 = filters.getByRole('checkbox', { name: /B300/ });
    await expect(h100).toBeChecked();
    await expect(b300).toBeChecked();
    await filters.getByText('H100', { exact: true }).click();
    await expect(h100).not.toBeChecked();
    await expect(b300).toBeChecked();
    await page
      .getByRole('group', { name: '硬件厂商' })
      .getByRole('button', { name: /英伟达/ })
      .click();
    await expect(page).not.toHaveURL(/vendor=/);
    await expect(b300).toBeChecked();
    await page
      .getByRole('button', { name: '移除筛选 推理引擎 sglang' })
      .click();
    await expect(page).not.toHaveURL(/engine=/);
    await expect(page).toHaveURL(/role=baseline/);
    await expect(
      page.locator('details:has(summary strong)'),
    ).not.toHaveAttribute('open', '');
    await page
      .getByRole('button', { name: '移除筛选 配方 基线' })
      .press('Enter');
    await expect(page).not.toHaveURL(/role=/);
    await expect(b300).toBeChecked();
    await b300.press('Space');
    await expect(page).not.toHaveURL(/hardware=/);
    await expect(
      filters.getByRole('button', { name: /全部硬件/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(/family=glm/);
    if (path.startsWith('/model?'))
      await page.getByRole('button', { name: '移除筛选 模型家族 glm' }).click();
    else await selectFamily(page, 'glm');
    await expect(page).toHaveURL(path);
    await page.goBack();
    await expect(page).toHaveURL(/family=glm/);
  });
}

test('family choices collapse to one row and keep the selected family visible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 950 });
  await page.goto('/models');
  await expect(page.locator('main')).toHaveAttribute(
    'data-catalog-status',
    'live',
  );
  const row = page.getByRole('group', { name: '模型家族' });
  const toggle = row.locator('button[aria-expanded]');
  const qwen = row.getByRole('button', { name: /^qwen/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(qwen).toBeHidden();
  await expect(row.getByRole('button', { name: /^全部家族/ })).toContainText(
    '27',
  );
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await qwen.click();
  await expect(page).toHaveURL(/family=qwen/);
  await toggle.click();
  await expect(qwen).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toHaveCSS('height', '44px');
  await page.reload();
  await expect(qwen).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 1440, height: 950 });
  await expect(row).toHaveCSS('height', '32px');
  await expect(qwen).toBeVisible();
  await page.getByRole('button', { name: '重置筛选' }).click();
  await expect(page).toHaveURL('/models');
  await expect(row.getByRole('button', { name: /^全部家族/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('source-backed list, dynamic filters, shareable queries, model/table views and history navigation', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/models');
  await expect(
    page.getByRole('button', { name: '模型', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-model-id]')).toHaveCount(12);
  await page.getByRole('button', { name: '配方', exact: true }).click();
  await expect(page).toHaveURL('/models?view=recipes');
  await page.reload();
  await expect(page.locator('main')).toHaveAttribute(
    'data-catalog-status',
    'live',
  );
  await expect(page.locator('[data-recipe-id]')).toHaveCount(12);
  await expect(page.getByText('公开目录 ·', { exact: false })).toHaveCount(0);
  await expect(
    page
      .locator('main nav[aria-label="面包屑"]')
      .locator('..')
      .getByText('Model Catalog', { exact: true }),
  ).toHaveCount(0);
  const statistics = page.getByRole('region', { name: '目录统计' });
  await expect(statistics.locator(':scope > div')).toHaveCount(5);
  const pairs = statistics.locator(':scope > div').nth(2);
  await expect(pairs).toContainText('OPTIMIZED PAIRS');
  await expect(pairs.locator('strong')).toHaveText('23');
  await expect(pairs).toContainText('覆盖 81% 模型');
  const median = statistics.locator(':scope > div').nth(3);
  await expect(median).toContainText('MEDIAN IMPROVEMENT');
  await expect(median.locator('strong')).toHaveText('+32.4%');
  await expect(median).toContainText('范围 +5.3% 至 +195.3%');
  const best = statistics.locator(':scope > div').nth(4);
  await expect(best).toContainText('BEST IMPROVEMENT');
  await expect(best.locator('strong')).toHaveText('+195.3%');
  await expect(best.getByRole('link')).toHaveText(
    'glm5.3 · sglang-tp4-b300-optimized',
  );
  await expect(best.getByRole('link')).toHaveAttribute(
    'href',
    /recipe\?.*model=glm5.3.*tab=performance/,
  );
  await page
    .locator('label')
    .filter({ hasText: 'H100' })
    .filter({ has: page.locator('input[type=checkbox]') })
    .first()
    .click();
  await expect(page).toHaveURL(/hardware=NVIDIA-H100/);
  await expect(page.locator('[data-recipe-id]').first()).not.toContainText(
    'B300',
  );
  await page.getByRole('button', { name: '重置筛选' }).click();
  await page.getByRole('textbox', { name: '搜索模型与调优' }).fill('mimo-v2.5');
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(page.locator('[data-recipe-id]')).toHaveCount(2);
  await page.getByRole('button', { name: '表格视图' }).click();
  await expect(page.getByRole('table')).toBeVisible();
  await page.getByRole('button', { name: '模型', exact: true }).click();
  await expect(page).toHaveURL(/q=mimo-v2.5&layout=table/);
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tr[data-model-id] [data-gain-value]')).toHaveText(
    '8 卡归一化总吞吐量+119.9%',
  );
  await page.reload();
  await expect(page.getByRole('table').locator('tbody tr')).toHaveCount(1);
  expect(errors).toEqual([]);
});
test('vendor and chip filters narrow recipes, survive reload and history, and reset together', async ({
  page,
}) => {
  await page.goto('/models?view=recipes');
  const vendors = page.getByRole('group', { name: '硬件厂商' });
  const chips = page.getByRole('group', { name: '硬件型号' });
  await chips.getByRole('checkbox', { name: /H100/ }).check();
  await vendors.getByRole('button', { name: /^华为昇腾/ }).click();
  await expect(page).toHaveURL(/vendor=ascend/);
  expect(new URL(page.url()).searchParams.has('hardware')).toBe(false);
  await expect(chips.getByRole('checkbox')).toHaveCount(1);
  await expect(page.locator('[data-recipe-id]')).toHaveCount(1);
  await chips.getByRole('checkbox', { name: /Ascend-910B3/ }).check();
  await page.reload();
  await expect(
    vendors.getByRole('button', { name: /^华为昇腾/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.getByRole('checkbox')).toBeChecked();
  await page.getByRole('button', { name: '模型', exact: true }).click();
  await expect(page.locator('[data-model-id]')).toHaveCount(1);
  await vendors.getByRole('button', { name: /^英伟达 NVIDIA/ }).click();
  await expect(chips.getByRole('checkbox', { name: /H100/ })).toBeVisible();
  await expect(chips.getByRole('checkbox', { name: /Ascend/ })).toHaveCount(0);
  await page.goBack();
  await expect(chips.getByRole('checkbox', { name: /Ascend/ })).toBeChecked();
  await page.getByRole('button', { name: '重置筛选' }).click();
  await expect(page).toHaveURL(/\/models$/);
  await page.getByRole('button', { name: '配方', exact: true }).click();
  await expect(page).toHaveURL(/\/models\?view=recipes$/);
  await expect(
    vendors.getByRole('button', { name: /^全部厂商/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.getByRole('checkbox')).toHaveCount(6);
  await page.goto('/en/models?vendor=ascend');
  await expect(
    page
      .getByRole('group', { name: 'Hardware vendors', exact: true })
      .getByRole('button', { name: /^Huawei Ascend/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page
      .getByRole('group', { name: 'Hardware', exact: true })
      .getByRole('checkbox'),
  ).toHaveCount(1);
});

for (const width of [390, 1440])
  test(`recipe card navigation keeps model, copy and report controls independent at ${width}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const catalog = '/models?q=mimo-v2.5&view=recipes';
    const recipeHref = `/recipe?model=${m.name}&id=${variant.id}`;
    await page.goto(catalog);
    await expect(page.locator('main')).toHaveAttribute(
      'data-catalog-status',
      'live',
    );
    const card = page.locator(`[data-recipe-id="${m.name}/${variant.id}"]`);
    const action = card.getByRole('link', { name: '查看配方', exact: true });
    await expect(action).toHaveAttribute('href', recipeHref);
    const title = card
      .getByRole('heading', { level: 2 })
      .getByRole('link', { name: m.displayName!, exact: true });
    await title.click();
    await expect(page).toHaveURL(recipeHref);
    await page.goBack();

    // Card padding is covered by the native recipe link as well as its text.
    await card.click({ position: { x: 4, y: 4 } });
    await expect(page).toHaveURL(recipeHref);
    await expect(
      page.getByRole('link', { name: '返回模型与调优', exact: true }),
    ).toHaveAttribute('href', catalog);
    await page.goBack();
    await action.focus();
    await action.press('Enter');
    await expect(page).toHaveURL(recipeHref);
    await page.goBack();

    const modelLink = card.getByRole('link', {
      name: '查看该模型所有配方',
      exact: true,
    });
    const tooltip = card
      .getByRole('tooltip')
      .filter({ hasText: '查看该模型所有配方' });
    await modelLink.hover();
    await expect(tooltip).toBeVisible();
    await modelLink.press('Escape');
    await expect(tooltip).toBeHidden();
    await modelLink.click();
    await expect(page).toHaveURL(`/model?id=${m.name}`);
    await page.goBack();

    await card
      .getByRole('button', { name: '复制部署配置', exact: true })
      .click();
    await expect(card.getByRole('status')).toHaveText('已复制');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      yaml,
    );
    await expect(page).toHaveURL(catalog);

    await card
      .getByRole('link', { name: `查看 ${variant.id} 性能对照`, exact: true })
      .click();
    await expect(page).toHaveURL(recipeHref + '&tab=performance');
    await expect(
      page.getByRole('tab', { name: '性能对照', selected: true }),
    ).toBeVisible();
  });

for (const view of ['models', 'recipes']) {
  test(`${view} reserve two summary lines and reveal only clipped text after 300ms`, async ({
    page,
  }) => {
    const data = structuredClone(parseCatalog(baseline));
    const model = data.models.find((item) => item.name === m.name)!;
    const description = 'Long recipe description with deployment details. '
      .repeat(6)
      .trim();
    const workload =
      '50k + 1.5k, ' +
      'each configuration at its own seat limit, '.repeat(7).trim();
    model.variants.find((item) => item.id === variant.id)!.description =
      description;
    model.variants.find((item) => item.id !== variant.id)!.description =
      'Short.';
    model.tuning[0].workloads = [{ name: workload, uplift: 120 }];
    await page.route('**/index-v2.json', (route) =>
      route.fulfill({ json: data }),
    );
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await page.goto(`/models?view=${view}&q=mimo-v2.5`);
    await expect(page.locator('main')).toHaveAttribute(
      'data-catalog-status',
      'live',
    );
    await page.evaluate(() => document.fonts.ready);
    const card = page.locator(
      view === 'models'
        ? '[data-model-id="mimo-v2.5"]'
        : `[data-recipe-id="${m.name}/${variant.id}"]`,
    );
    const summary = card.locator(
      `[data-card-summary="${view === 'models' ? 'measurement' : 'description'}"]`,
    );
    const link = summary.getByRole('link');
    const tooltip = summary.getByRole('tooltip');
    await expect(link).toBeVisible();
    const expected =
      view === 'models' ? workload + ' tokens · 测于 v1.0.0' : description;
    await expect(link).toHaveText(expected);
    await expect(link).toHaveAttribute(
      'href',
      view === 'models'
        ? '/model?id=mimo-v2.5'
        : `/recipe?model=${m.name}&id=${variant.id}`,
    );
    const dimensions = await page
      .locator('[data-card-summary]')
      .evaluateAll((items) =>
        items.map((node) => {
          const text = node.querySelector('span')!;
          return {
            lines:
              node.getBoundingClientRect().height /
              parseFloat(getComputedStyle(text).lineHeight),
            clamp: getComputedStyle(text).webkitLineClamp,
            clipped: text.scrollHeight > text.clientHeight,
          };
        }),
      );
    for (const size of dimensions) {
      expect(size.lines).toBeCloseTo(2, 1);
      expect(size.clamp).toBe('2');
    }
    expect(dimensions.filter((size) => size.clipped)).toHaveLength(
      view === 'models' ? 1 : 2,
    );
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
    await link.hover();
    await page.clock.runFor(299);
    await expect(tooltip).toHaveCount(0);
    await page.clock.runFor(1);
    await expect(tooltip).toHaveText(expected);
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    await page.mouse.move(0, 0);
    await link.hover();
    await page.clock.runFor(150);
    await page.mouse.move(0, 0);
    await page.clock.runFor(350);
    await expect(tooltip).toHaveCount(0);
    if (view === 'recipes') {
      const short = page
        .locator('[data-card-summary="description"]')
        .filter({ hasText: 'Short.' });
      await short.hover({ force: true });
      await page.clock.runFor(350);
      await expect(short.getByRole('tooltip')).toHaveCount(0);
    }
    await link.focus();
    await expect(tooltip).toHaveText(expected);
    await link.blur();
    await expect(tooltip).toHaveCount(0);
  });
}

for (const width of [320, 390, 768, 1280, 1440])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`distinct model and recipe cards at ${width}px in ${colorScheme}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/models?q=mimo-v2.5&view=recipes');
      const recipe = page.locator(`[data-recipe-id="${m.name}/${variant.id}"]`);
      const title = recipe
        .getByRole('heading', { level: 2 })
        .getByRole('link', { name: m.displayName!, exact: true });
      await expect(title).toHaveText(m.displayName!);
      await expect(title).toHaveAttribute('href', /\/recipe\?model=/);
      const recipeLink = recipe
        .locator('dl')
        .filter({ has: page.getByText('配方', { exact: true }) })
        .getByRole('link');
      await expect(recipeLink).toHaveText(variant.id);
      const hardware = recipe.locator('[data-recipe-hardware]');
      await expect(hardware).toContainText('8 × H100');
      const cardSizes = () =>
        Promise.all(
          [recipe.getByRole('heading'), recipeLink, hardware].map((element) =>
            element.evaluate((node) =>
              parseFloat(getComputedStyle(node).fontSize),
            ),
          ),
        );
      const sizes = await cardSizes();
      expect(sizes[0]).toBeGreaterThan(sizes[1]);
      expect(sizes[2]).toBeLessThanOrEqual(sizes[1]);
      expect((await hardware.boundingBox())!.y).toBeGreaterThan(
        (await title.boundingBox())!.y,
      );
      expect((await recipeLink.boundingBox())!.y).toBeGreaterThan(
        (await hardware.boundingBox())!.y,
      );
      await expect(hardware.locator('strong')).toHaveCSS('font-weight', '700');
      await recipe.screenshot({
        path: info.outputPath(`recipe-card-${width}-${colorScheme}.png`),
      });
      const recipeWidth = (await recipe.boundingBox())!.width;
      const recipeUrl = new URL(
        (await recipeLink.getAttribute('href'))!,
        'http://localhost',
      );
      expect(recipeUrl.pathname).toBe('/recipe');
      expect(recipeUrl.searchParams.get('id')).toBe(variant.id);
      expect(recipeUrl.searchParams.has('dataVersion')).toBe(false);
      expect(recipeUrl.searchParams.has('tab')).toBe(false);
      await recipeLink.click();
      await expect(
        page.getByRole('tab', { name: '部署配置', selected: true }),
      ).toBeVisible();
      await page.goBack();
      await recipe
        .getByRole('link', { name: '查看该模型所有配方', exact: true })
        .click();
      await expect(page).toHaveURL(/\/model\?id=/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        m.displayName!,
      );
      const detailTitle = recipe
        .getByRole('heading', { level: 3 })
        .getByRole('link', { name: m.displayName!, exact: true });
      const href = recipeUrl.pathname + recipeUrl.search;
      await expect(detailTitle).toHaveAttribute('href', href);
      await expect(recipeLink).toHaveText(variant.id);
      await expect(recipeLink).toHaveAttribute('href', href);
      await expect(hardware).toContainText('8 × H100');
      expect(await cardSizes()).toEqual(sizes);
      expect((await hardware.boundingBox())!.y).toBeGreaterThan(
        (await detailTitle.boundingBox())!.y,
      );
      expect((await recipeLink.boundingBox())!.y).toBeGreaterThan(
        (await hardware.boundingBox())!.y,
      );

      const catalog = '/models?q=glm-5.3-flash&view=models';
      await page.goto(catalog);
      const model = baseline.models.find(
        (model) => model.name === 'glm-5.3-flash',
      )!;
      const card = page.locator(`[data-model-id="${model.name}"]`);
      await expect(page.locator('[data-recipe-id]')).toHaveCount(0);
      await expect(card.getByRole('heading', { level: 2 })).toHaveText(
        model.displayName!,
      );
      expect((await card.boundingBox())!.width).toBeCloseTo(recipeWidth, 0);
      await expect(card).toContainText('适配硬件 2');
      await expect(card).toContainText('sglang · B300 × 8');
      await expect(
        card.getByRole('heading', { level: 3, name: '调优最佳提升' }),
      ).toBeVisible();
      await expect(card.locator('[data-gain-value]')).toHaveText(
        '8 卡归一化总吞吐量+12.5%',
      );
      await expect(
        card.getByRole('link', {
          name: 'sglang-tp8-b300-optimized',
          exact: true,
        }),
      ).toHaveAttribute(
        'href',
        /model=glm-5.3-flash&id=sglang-tp8-b300-optimized&version=1.0.1/,
      );
      await expect(
        card.getByText(`可用配方 ${model.variants.length}`, { exact: true }),
      ).toBeVisible();
      const count = card.getByText(`可用配方 ${model.variants.length}`, {
        exact: true,
      });
      const hardwareCount = card.getByText('适配硬件 2', { exact: true });
      const metrics = await Promise.all(
        [hardwareCount, count].map((item) =>
          item.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const number = getComputedStyle(element.querySelector('strong')!);
            return {
              left: box.left,
              right: box.right,
              center: box.top + box.height / 2,
              color: number.color,
              size: number.fontSize,
            };
          }),
        ),
      );
      const [hardwareMetric, recipeMetric] = metrics;
      expect(hardwareMetric.right).toBeLessThan(recipeMetric.left);
      expect(
        Math.abs(hardwareMetric.center - recipeMetric.center),
      ).toBeLessThanOrEqual(1);
      expect(hardwareMetric.color).toBe(recipeMetric.color);
      expect(hardwareMetric.size).toBe(recipeMetric.size);
      const countStyle = await count.evaluate((element) => {
        const label = getComputedStyle(element);
        const number = getComputedStyle(element.querySelector('strong')!);
        return {
          labelSize: parseFloat(label.fontSize),
          numberSize: parseFloat(number.fontSize),
          color: label.color,
          background: getComputedStyle(element.closest('article')!)
            .backgroundColor,
        };
      });
      expect(countStyle.labelSize).toBeGreaterThanOrEqual(12);
      expect(hardwareMetric.color).not.toBe(countStyle.color);
      expect(countStyle.labelSize).toBeLessThanOrEqual(14);
      expect(countStyle.numberSize).toBeGreaterThan(countStyle.labelSize);
      expect(countStyle.numberSize).toBeLessThan(
        await card
          .getByRole('heading', { level: 2 })
          .evaluate((element) =>
            parseFloat(getComputedStyle(element).fontSize),
          ),
      );
      expect((await count.boundingBox())!.height).toBeLessThanOrEqual(24);
      expect(countStyle.color).not.toBe(
        await card.evaluate((element) => getComputedStyle(element).color),
      );
      const luminance = (color: string) => {
        const channels = color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map((n) => Number(n) / 255);
        const linear = channels.map((n) =>
          n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4,
        );
        return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
      };
      const colors = [
        luminance(countStyle.color),
        luminance(countStyle.background),
      ].sort((a, b) => a - b);
      expect((colors[1] + 0.05) / (colors[0] + 0.05)).toBeGreaterThanOrEqual(
        4.5,
      );
      await expect(
        page.getByRole('button', { name: '模型', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(
        page.getByRole('combobox', { name: '全部技术标签', exact: true }),
      ).toHaveCount(0);
      const family = page.getByRole('group', { name: '模型家族' });
      const familyBox = (await family.boundingBox())!;
      const products = (await page
        .getByRole('group', { name: '硬件型号' })
        .boundingBox())!;
      expect(familyBox.y).toBeGreaterThan(products.y + products.height);
      const viewGroup = page.getByRole('group', { name: '内容视图' });
      await expect(viewGroup.getByText('视角', { exact: true })).toBeVisible();
      const perspective = (await viewGroup.boundingBox())!;
      const vendors = (await page
        .getByRole('group', { name: '硬件厂商' })
        .boundingBox())!;
      expect(perspective.x).toBeCloseTo(familyBox.x, 0);
      expect(vendors.y).toBeGreaterThan(perspective.y + perspective.height);
      const hardwareHeight = (await page
        .getByRole('button', { name: /^全部硬件/ })
        .boundingBox())!.height;
      expect(hardwareHeight).toBe(width < 768 ? 44 : 32);
      const searchHeight = await page
        .getByRole('textbox', { name: '搜索模型与调优' })
        .evaluate(
          (element) => element.parentElement!.getBoundingClientRect().height,
        );
      expect(searchHeight).toBe(width < 768 ? 48 : 40);
      const viewToggleHeight = await page
        .getByRole('button', { name: '卡片视图', exact: true })
        .evaluate(
          (element) => element.parentElement!.getBoundingClientRect().height,
        );
      expect(viewToggleHeight).toBe(hardwareHeight);
      expect(familyBox.height).toBeCloseTo(hardwareHeight, 0);
      const form = page.getByRole('search');
      await expect(form.getByRole('combobox')).toHaveCount(1);
      const sort = (await form
        .getByRole('combobox', { name: '排序方式' })
        .boundingBox())!;
      expect(sort.height).toBeCloseTo(hardwareHeight, 0);
      if (width >= 768) {
        const total = (await form.getByRole('status').boundingBox())!;
        expect(sort.y).toBeCloseTo(perspective.y, 0);
        expect(total.y + total.height / 2).toBeCloseTo(
          perspective.y + perspective.height / 2,
          0,
        );
        expect(total.x).toBeGreaterThan(perspective.x + perspective.width);
      }
      await expect(card.getByRole('list')).toHaveCount(0);
      await expect(
        card.getByRole('link', {
          name: '查看 sglang-tp8-b300-optimized 性能对照',
        }),
      ).toHaveAttribute('href', /tab=performance/);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      await card.screenshot({
        path: info.outputPath(`model-card-${width}-${colorScheme}.png`),
      });
      await page.getByRole('search').evaluate((element) =>
        window.scrollTo({
          top: window.scrollY + element.getBoundingClientRect().top - 80,
          behavior: 'instant',
        }),
      );
      await page.screenshot({
        path: info.outputPath(
          `catalog-perspective-count-${width}-${colorScheme}.png`,
        ),
      });
      await card.getByRole('heading', { level: 2 }).getByRole('link').click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        model.displayName!,
      );
      const recipes = page.getByRole('region', { name: '可用部署配方' });
      await expect(recipes.locator('[data-recipe-id]')).toHaveCount(
        model.variants.length,
      );
      for (const v of model.variants) {
        const link = recipes.getByRole('link', { name: v.id, exact: true });
        const url = new URL(
          (await link.getAttribute('href'))!,
          'http://localhost',
        );
        expect(url.pathname).toBe('/recipe');
        expect(url.searchParams.get('id')).toBe(v.id);
        expect(url.searchParams.get('model')).toBe(model.name);
        expect(url.searchParams.has('dataVersion')).toBe(false);
        expect(url.searchParams.has('returnTo')).toBe(false);
      }
      await page.goBack();
      await expect(page).toHaveURL(catalog);
      await expect(card).toBeVisible();
    });

for (const filtered of [false, true])
  test(`best recipe shortcut opens the measured version independently (filtered=${filtered})`, async ({
    page,
  }) => {
    await page.goto(
      '/models?q=glm-5.3-flash' +
        (filtered ? '&hardware=NVIDIA-H100-80GB-HBM3' : ''),
    );
    const card = page.locator('article[data-model-id="glm-5.3-flash"]');
    await expect(card).toContainText(
      filtered ? 'sglang · H100 × 8' : 'sglang · B300 × 8',
    );
    const id = filtered
      ? 'sglang-tp8-h100-optimized'
      : 'sglang-tp8-b300-optimized';
    const recipe = card.getByRole('link', { name: id, exact: true });
    const shortcut = card.getByRole('link', {
      name: '查看该配方详情',
      exact: true,
    });
    const action = card.getByRole('link', {
      name: filtered ? '查看匹配配方' : '查看该模型所有配方',
      exact: true,
    });
    await expect(recipe).toHaveAttribute('href', /&version=/);
    const href = (await recipe.getAttribute('href'))!;
    await expect(shortcut).toHaveAttribute('href', href);
    const idle = await action.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    await action.hover();
    await expect(action.locator('svg')).not.toHaveCSS('transform', 'none');
    await expect(action).not.toHaveCSS('background-color', idle);
    await shortcut.hover();
    const tip = card.getByRole('tooltip').filter({ hasText: '查看该配方详情' });
    await expect(tip).toBeVisible();
    await expect(action).toHaveCSS('background-color', idle);
    await expect(action.locator('svg')).toHaveCSS('transform', 'none');
    await page.mouse.move(1, 1);
    await shortcut.focus();
    await expect(tip).toBeVisible();
    await expect(action).toHaveCSS('background-color', idle);
    await shortcut.press('Escape');
    await expect(tip).toBeHidden();
    await shortcut.click();
    await expect(page).toHaveURL(href);
    await expect(
      page.getByRole('tab', { name: '部署配置', selected: true }),
    ).toBeVisible();
  });

test('both card actions animate on keyboard focus and respect reduced motion', async ({
  page,
}) => {
  for (const view of ['models', 'recipes']) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(`/models?q=${m.name}&view=${view}`);
    await expect(
      page.locator('main[data-catalog-enhanced="true"]'),
    ).toHaveAttribute('data-catalog-status', 'live');
    const card = page.locator(
      view === 'models'
        ? `[data-model-id="${m.name}"]`
        : `[data-recipe-id="${m.name}/${variant.id}"]`,
    );
    const action = card.getByRole('link', {
      name: view === 'models' ? '查看该模型所有配方' : '查看配方',
      exact: true,
    });
    const arrow = action.locator('svg');
    await expect(arrow).toHaveCSS('transform', 'none');
    await action.focus();
    await expect(action).toBeFocused();
    await expect(arrow).toHaveCSS('opacity', '1');
    await expect(arrow).not.toHaveCSS('transform', 'none');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(arrow).toHaveCSS('transform', 'none');
  }
});

test('model hardware tags open matching recipes and keep the filter through sorting and history', async ({
  page,
}) => {
  const list = '/models?q=glm-5.3-flash&view=models';
  await page.goto(list);
  const card = page.locator('[data-model-id="glm-5.3-flash"]');
  const tag = card.getByRole('link', { name: 'H100', exact: true });
  const href = '/model?id=glm-5.3-flash&hardware=NVIDIA-H100-80GB-HBM3';
  await expect(tag).toHaveAttribute('href', href);
  const width = (await tag.boundingBox())!.width;
  const background = await tag.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  await tag.hover();
  await expect(card.getByRole('tooltip')).toHaveText('查看对应配方');
  await expect
    .poll(async () => (await tag.boundingBox())!.width)
    .toBeGreaterThan(width);
  await expect(tag).not.toHaveCSS('background-color', background);
  await tag.focus();
  await tag.press('Escape');
  await expect(card.getByRole('tooltip')).toHaveCount(0);
  await tag.click();
  await expect(page).toHaveURL(href);
  const filters = page.getByRole('group', { name: '硬件型号' });
  const h100 = filters.getByRole('checkbox', { name: /H100/ });
  await expect(h100).toBeChecked();
  await expect(page.locator('[data-recipe-id]')).toHaveCount(2);
  await expect(page.locator('[data-recipe-id*="-h100-"]')).toHaveCount(2);
  await page.goBack();
  await expect(page).toHaveURL(list);
  await page.goForward();
  await choose(page, '排序方式', '按配方名称 A–Z');
  await page.reload();
  await expect(h100).toBeChecked();
  await expect(page.getByRole('combobox', { name: '排序方式' })).toHaveText(
    '按配方名称 A–Z',
  );
  await filters.getByRole('checkbox', { name: /B300/ }).check();
  await expect(page.locator('[data-recipe-id]')).toHaveCount(4);
  await expect(h100).toBeChecked();
  await h100.uncheck();
  await expect(page.locator('[data-recipe-id*="-b300-"]')).toHaveCount(2);
  await expect(
    page.getByRole('heading', { name: '可用部署配方 · 2' }),
  ).toBeVisible();
  await filters.getByRole('button', { name: '全部硬件 4' }).click();
  await expect(page).toHaveURL('/model?id=glm-5.3-flash&sort=name-asc');
  await expect(page.locator('[data-recipe-id]')).toHaveCount(4);
});

for (const width of [390, 1440]) {
  test(`detail filters are scoped to the series, preserve URL state and combine at ${width}px`, async ({
    page,
  }) => {
    const source = parseCatalog(structuredClone(baseline));
    const model = source.models.find((m) => m.name === 'glm-5.3-flash')!;
    for (const v of model.variants.filter((v) => v.id.includes('b300'))) {
      v.engine = 'vllm';
      v.requires.gpuProduct = ['Ascend-910B4', 'Ascend-950DT'];
      v.requires.topology = 'lws';
    }
    await page.route('**/index-v2.json', (route) =>
      route.fulfill({ json: source }),
    );
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/model?id=glm-5.3-flash&hardware=NVIDIA-H100-80GB-HBM3');
    const section = page.locator(
      'section[aria-labelledby="model-recipes-title"]',
    );
    const vendors = section.getByRole('group', { name: '硬件厂商' });
    const chips = section.getByRole('group', { name: '硬件型号' });
    const cards = section.locator('[data-recipe-id]');
    await expect(
      vendors.getByRole('button', { name: /全部厂商/ }),
    ).toContainText('4');
    await expect(chips.getByRole('checkbox')).toHaveCount(3);
    await vendors.getByRole('button', { name: /华为昇腾/ }).click();
    await expect(page).toHaveURL('/model?id=glm-5.3-flash&vendor=ascend');
    await expect(chips.getByRole('checkbox')).toHaveCount(2);
    await chips.getByRole('checkbox', { name: /910B4/ }).check();
    await chips.getByRole('checkbox', { name: /950DT/ }).check();
    await expect(cards).toHaveCount(2);
    const more = section.getByText('更多筛选', { exact: true });
    await more.click();
    await choose(page, '推理引擎', 'vllm');
    await choose(page, '配方', '有调优记录');
    await choose(page, '部署拓扑', '多节点 LWS');
    await expect(cards).toHaveCount(1);
    await expect(chips.getByRole('button', { name: /全部硬件/ })).toContainText(
      '1',
    );
    await more.click();
    await expect(section.locator('summary strong')).toHaveText([
      'vllm',
      '有调优记录',
      '多节点 LWS',
    ]);
    await page.reload();
    await expect(section.locator('summary strong')).toHaveText([
      'vllm',
      '有调优记录',
      '多节点 LWS',
    ]);
    await expect(chips.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await expect(cards).toHaveCount(1);
    await expect(page).toHaveURL(/vendor=ascend/);
    await vendors.getByRole('button', { name: /英伟达/ }).click();
    await expect(section.getByText('未找到匹配内容')).toBeVisible();
    await page.goBack();
    await expect(cards).toHaveCount(1);
    await section.getByRole('button', { name: '重置筛选' }).click();
    await expect(page).toHaveURL('/model?id=glm-5.3-flash');
    await expect(cards).toHaveCount(4);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
  });
}

test('series navigation groups quantized members without mixing up same-ID recipes', async ({
  page,
}) => {
  const source = parseCatalog(baseline);
  const base = source.models.find((model) => model.name === 'glm-5.3-flash')!;
  const member = structuredClone(base);
  member.name += '-w8a8';
  member.displayName = 'GLM-5.3-Flash-W8A8';
  member.series = base.name;
  member.quantization = 'w8a8';
  member.tuning = [
    {
      ...member.tuning[0],
      metric: 'ttft_ms@p90',
      workloads: [{ name: 'long', uplift: 53.5 }],
    },
  ];
  for (const v of member.variants) {
    v.requires.gpuProduct = ['Ascend-950DT', 'Ascend-910B4'];
    v.path = `models/${member.name}/${v.id}.yaml`;
    v.history = `models/${member.name}/${v.id}.history.json`;
  }
  await page.route('**/index-v2.json', (route) =>
    route.fulfill({
      json: { ...source, count: 2, models: [member, base] },
    }),
  );
  await page.goto('/models?view=models');
  // Every navigation can render the bundled catalog before the fixture loads.
  const card = page.locator('main[data-catalog-status="live"] [data-model-id]');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('可用配方 8');
  await expect(card).toContainText('适配硬件 4');
  await expect(card.locator('[data-gain-value]')).toHaveText(
    '首 Token 延迟降幅 · P90+53.5%',
  );
  await card.getByRole('link', { name: 'Ascend-910B4' }).click();
  await expect(page).toHaveURL('/model?id=glm-5.3-flash&hardware=Ascend-910B4');
  await expect(page.locator('[data-recipe-id]')).toHaveCount(4);
  await expect(
    page.locator('[data-recipe-id^="glm-5.3-flash-w8a8/"]'),
  ).toHaveCount(4);
  await page.goBack();
  await expect(card).toHaveCount(1);
  await expect(card.locator('a[href*="tab=performance"]')).toHaveAttribute(
    'href',
    /model=glm-5.3-flash-w8a8&/,
  );
  await card.getByRole('heading').getByRole('link').click();
  await expect(page).toHaveURL(/\/model\?id=glm-5.3-flash$/);
  await expect(page.locator('[data-recipe-id]')).toHaveCount(8);
  for (const model of [base, member]) {
    const id = model.variants[0].id;
    const recipe = page.locator(`[data-recipe-id="${model.name}/${id}"]`);
    const href = `/recipe?model=${model.name}&id=${id}`;
    await expect(
      recipe.getByRole('heading').getByRole('link', {
        name: model.displayName || model.name,
        exact: true,
      }),
    ).toHaveAttribute('href', href);
    await expect(
      recipe.getByRole('link', { name: id, exact: true }),
    ).toHaveAttribute('href', href);
  }
  await page.goBack();
  await expect(card).toHaveCount(1);
  await page.getByRole('button', { name: '配方', exact: true }).click();
  await expect(page.locator('[data-recipe-id]')).toHaveCount(8);
  await page.goto('/en/models');
  await expect(card).toContainText('Hardware types 4');
  await expect(
    card.getByRole('heading', { level: 3, name: 'Best tuning gain' }),
  ).toBeVisible();
  await expect(card.locator('[data-gain-value]')).toHaveText(
    'Time to first token reduction · P90+53.5%',
  );
  await expect(page.getByText('View', { exact: true })).toBeVisible();
  await expect(
    page
      .getByRole('group', { name: 'Content view' })
      .getByRole('button', { name: 'Models' }),
  ).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/models?vendor=ascend&engine=sglang');
  await expect(card).toContainText('适配硬件 4');
  await expect(card).toContainText('匹配配方 4 / 8');
  await expect(card.locator('[data-hardware-match="true"]')).toHaveText([
    'Ascend-910B4',
    'Ascend-950DT',
  ]);
  await expect(card.locator('[data-hardware-match="false"]')).toHaveText([
    'B300',
    'H100',
  ]);
  await card.getByRole('link', { name: 'H100', exact: true }).click();
  await expect(page).toHaveURL(
    '/model?id=glm-5.3-flash&engine=sglang&hardware=NVIDIA-H100-80GB-HBM3',
  );
  await expect(page.locator('[data-recipe-id]')).toHaveCount(2);
  await expect(page.locator('[data-recipe-id*="-h100-"]')).toHaveCount(2);
});

test('model cards default missing fields and include models without recipes', async ({
  page,
}) => {
  const catalog = structuredClone(parseCatalog(baseline));
  const model = catalog.models[0];
  catalog.models = [model];
  catalog.count = 1;
  model.displayName = '';
  model.description = '';
  model.variants = [];
  model.tuning = [];
  await page.route('**/index-v2.json', (route) =>
    route.fulfill({ json: catalog }),
  );
  await page.goto('/models?view=models');
  const card = page.locator('[data-model-id]');
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('heading', { level: 2 })).toHaveText(model.name);
  await expect(card).toContainText('适配硬件 0');
  await expect(card.getByText('可用配方 0', { exact: true })).toBeVisible();
  await expect(card.getByRole('list')).toHaveCount(0);
  await expect(card.getByText('未提供', { exact: true })).toHaveCount(1);
  await expect(card).not.toContainText('0.0%');
  await expect(card.locator('a[href*="/recipe?"]')).toHaveCount(0);
});

test('model cards preserve measured zero without a report or baseline reference', async ({
  page,
}) => {
  const catalog = structuredClone(parseCatalog(baseline));
  const model = catalog.models.find((model) => model.name === m.name)!;
  catalog.models = [model];
  catalog.count = 1;
  model.variants = model.variants.filter((v) => v.id === variant.id);
  model.tuning = [
    {
      baseline: '',
      optimized: `${variant.id}@${variant.version}`,
      uplift: 0,
      workloads: [],
    },
  ];
  await page.route('**/index-v2.json', (route) =>
    route.fulfill({ json: catalog }),
  );
  await page.goto('/models?view=models');
  const card = page.locator('[data-model-id]');
  await expect(card).toHaveCount(1);
  await expect(card.locator('[data-gain-value]')).toHaveText('指标未提供+0.0%');
  await expect(card).toContainText('负载未提供');
  await expect(
    card.getByRole('link', { name: variant.id, exact: true }),
  ).toHaveAttribute(
    'href',
    `/recipe?model=${m.name}&id=${variant.id}&version=${variant.version}`,
  );
  await expect(card.locator('a[href*="tab=performance"]')).toHaveCount(0);
});

test('model filters show full matches and highlight hardware only for vendor or product selections', async ({
  page,
}) => {
  const card = page.locator('[data-model-id="glm-5.3-flash"]');
  await page.goto('/models?family=glm');
  await expect(card).toContainText('匹配配方 4 / 4');
  await expect(card.locator('[data-hardware-match]')).toHaveCount(0);
  await expect(
    card.getByRole('link', { name: '查看匹配配方' }),
  ).toHaveAttribute('href', '/model?id=glm-5.3-flash&family=glm');
  await page.goto(
    '/models?family=glm&vendor=nvidia&engine=sglang&topology=single-node',
  );
  await expect(card).toContainText('匹配配方 4 / 4');
  await expect(card.locator('[data-hardware-match="true"]')).toHaveText([
    'B300',
    'H100',
  ]);
  await card.getByRole('link', { name: 'H100', exact: true }).click();
  await expect(page.locator('[data-recipe-id]')).toHaveCount(2);
  await expect(page.locator('[data-recipe-id*="-h100-"]')).toHaveCount(2);
  await expect(
    page
      .getByRole('group', { name: '硬件厂商' })
      .getByRole('button', { name: /英伟达 NVIDIA/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  for (const label of ['推理引擎 sglang', '模型家族 glm', '部署拓扑 单节点'])
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '重置筛选' }).click();
  await expect(page).toHaveURL('/model?id=glm-5.3-flash');
  await expect(page.locator('[data-recipe-id]')).toHaveCount(4);
});

test('matching recipes preserve multi-select hardware, role and sort through detail navigation', async ({
  page,
}) => {
  await page.goto(
    '/models?family=glm&role=baseline&hardware=NVIDIA-H100-80GB-HBM3&hardware=NVIDIA-B300-SXM6-AC',
  );
  const card = page.locator('[data-model-id="glm-5.3-flash"]');
  await expect(card).toContainText('匹配配方 2 / 4');
  await expect(card).toContainText('匹配配方最佳提升');
  await expect(card.getByRole('link', { name: '查看该配方详情' })).toHaveCount(
    0,
  );
  await expect(card.getByText('未提供', { exact: true })).toBeVisible();
  await expect(card.locator('[data-gain-value]')).toHaveCount(0);
  await card.getByRole('link', { name: '查看匹配配方' }).click();
  const selected = page
    .getByRole('group', { name: '硬件型号' })
    .getByRole('checkbox', { checked: true });
  await expect(selected).toHaveCount(2);
  await choose(page, '排序方式', '按配方名称 A–Z');
  await page.reload();
  await expect(selected).toHaveCount(2);
  await expect(page.locator('[data-recipe-id]')).toHaveCount(2);
  await expect(page.locator('[data-recipe-id*="-baseline"]')).toHaveCount(2);
  await expect(page.getByText('配方 基线', { exact: true })).toBeVisible();
});

test('model pagination and recipe filters scope counts, hardware and gains', async ({
  page,
}) => {
  await page.goto('/models');
  await expect(page.locator('[data-model-id]')).toHaveCount(12);
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(page).toHaveURL('/models?page=2');
  await page.reload();
  await expect(page.locator('[data-model-id]')).toHaveCount(12);
  await page.goto(
    '/models?view=models&q=glm-5.3-flash&hardware=NVIDIA-H100-80GB-HBM3',
  );
  const card = page.locator('[data-model-id="glm-5.3-flash"]');
  await expect(card).toContainText('匹配配方 2 / 4');
  await expect(card).toContainText('适配硬件 2');
  const match = card.locator('[data-hardware-match="true"]');
  const muted = card.locator('[data-hardware-match="false"]');
  await expect(match).toHaveText(['H100']);
  await expect(muted).toHaveText(['B300']);
  await expect(muted).not.toHaveCSS(
    'color',
    await match.evaluate((el) => getComputedStyle(el).color),
  );
  await expect(muted).toHaveAttribute('href', /hardware=NVIDIA-B300-SXM6-AC$/);
  await expect(card.getByRole('listitem')).toHaveCount(0);
  await expect(card).toContainText('+5.4%');
  await page.getByRole('button', { name: '表格视图', exact: true }).click();
  const table = page.getByRole('table', { name: '模型与调优', exact: true });
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table).toContainText('+5.4%');
  await expect(table).toContainText('sglang · H100 × 8');
  await table.locator('summary').click();
  await expect(table.getByRole('listitem')).toHaveCount(2);
  await expect(table.locator('[data-hardware-match="true"]')).toHaveText([
    'H100',
  ]);
  await expect(table.locator('[data-hardware-match="false"]')).toHaveText([
    'B300',
  ]);
  await table.getByRole('link', { name: 'GLM-5.3-Flash', exact: true }).click();
  await expect(page.locator('[data-recipe-id]')).toHaveCount(2);
  await expect(page.locator('[data-recipe-id*="-h100-"]')).toHaveCount(2);
});

for (const width of [390, 1440])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`catalog dropdown keyboard, selection and dismissal at ${width}px in ${colorScheme}`, async ({
      page,
    }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/models?engine=sglang');
      await expect(
        page.getByRole('button', { name: '模型', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(
        page.getByRole('combobox', { name: '全部技术标签', exact: true }),
      ).toHaveCount(0);
      await expect(page).toHaveURL(/\/models\?engine=sglang$/);
      await expect(page.locator('[data-model-id]').first()).toBeVisible();
      await page.getByText('更多筛选', { exact: true }).click();
      const trigger = page.getByRole('combobox', {
        name: '推理引擎',
        exact: true,
      });
      await expect(trigger).toHaveText('sglang');
      await trigger.focus();
      await page.keyboard.press('Enter');
      const list = page.getByRole('listbox');
      await expect(list).toBeVisible();
      await expect(
        page.getByRole('option', { name: 'sglang', exact: true }),
      ).toHaveAttribute('aria-selected', 'true');
      const box = (await list.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(900);
      await page.screenshot({
        path: info.outputPath(`catalog-dropdown-${width}-${colorScheme}.png`),
      });
      await page.keyboard.press('/');
      await expect(list).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(list).toBeVisible();
      await expect(
        page.getByRole('option', { name: 'sglang', exact: true }),
      ).toBeFocused();
      // A modal select makes outside elements inert; use a real pointer click
      // in the visible page gutter to exercise outside dismissal.
      await page.mouse.click(width - 4, 450);
      await expect(list).toBeHidden();
      await trigger.focus();
      await page.keyboard.press('Space');
      await expect(
        page.getByRole('option', { name: 'sglang', exact: true }),
      ).toBeFocused();
      await page.keyboard.press('Home');
      await expect(
        page.getByRole('option', { name: '全部推理引擎', exact: true }),
      ).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/models$/);
      await expect(trigger).toHaveText('全部推理引擎');
      await expect(trigger).toBeFocused();
      await choose(page, '配方', '基线');
      await expect(page).toHaveURL(/role=baseline/);
      await choose(page, '部署拓扑', '单节点');
      await expect(page).toHaveURL(/topology=single-node/);
      await page.getByRole('button', { name: '重置筛选' }).click();
      await expect(page).toHaveURL(/\/models$/);
      await expect(page.getByRole('combobox', { name: '配方' })).toHaveText(
        '全部配方',
      );
      await expect(page.getByRole('combobox', { name: '部署拓扑' })).toHaveText(
        '全部拓扑',
      );
      expect(errors).toEqual([]);
    });

for (const width of [390, 1440])
  test(`catalog query changes preserve the viewport without a jump at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/models');
    await expect(page.locator('main')).toHaveAttribute(
      'data-catalog-status',
      'live',
    );
    const filters = page.getByRole('search');
    await filters.evaluate((element) =>
      window.scrollTo({
        top: window.scrollY + element.getBoundingClientRect().top - 90,
        behavior: 'instant',
      }),
    );
    const initialTop = await page.evaluate(() => window.scrollY);
    expect(initialTop).toBeGreaterThan(250);
    const family = page.getByRole('group', { name: '模型家族' });
    await family.getByRole('button', { name: /^全部家族/ }).focus();
    async function staysPut(action: () => Promise<unknown>, url: RegExp) {
      const samples = page.evaluate(async () => {
        const positions = [window.scrollY];
        for (let frame = 0; frame < 30; frame++) {
          await new Promise(requestAnimationFrame);
          positions.push(window.scrollY);
        }
        return positions;
      });
      await action();
      await expect(page).toHaveURL(url);
      const positions = await samples;
      await info.attach('scroll-position-samples', {
        body: JSON.stringify({ url: page.url(), initialTop, positions }),
        contentType: 'application/json',
      });
      expect(Math.min(...positions)).toBeGreaterThanOrEqual(initialTop - 2);
      expect(Math.max(...positions)).toBeLessThanOrEqual(initialTop + 2);
      expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(
        initialTop,
        0,
      );
    }
    await staysPut(() => selectFamily(page, 'glm'), /family=glm/);
    await expect(family.getByRole('button', { name: /^glm/ })).toBeFocused();
    const collapse = family.getByRole('button', { name: '收起' });
    if (await collapse.isVisible()) await collapse.click();
    await page.getByText('更多筛选', { exact: true }).click();
    await staysPut(() => choose(page, '推理引擎', 'sglang'), /engine=sglang/);
    await staysPut(
      () => page.getByRole('button', { name: '重置筛选' }).click(),
      /\/models$/,
    );
    await staysPut(
      () => page.getByRole('button', { name: /^全部硬件/ }).click(),
      /\/models$/,
    );
    await staysPut(
      () =>
        page
          .locator('label')
          .filter({ hasText: 'H100' })
          .filter({ has: page.locator('input[type=checkbox]') })
          .first()
          .click(),
      /hardware=NVIDIA-H100/,
    );
    await staysPut(
      () => choose(page, '排序方式', '按模型名称 A–Z'),
      /sort=name-asc/,
    );
    await staysPut(() => page.goBack(), /hardware=NVIDIA-H100[^#]*$/);
    await staysPut(() => page.goForward(), /sort=name-asc/);
    await page.screenshot({
      path: info.outputPath(`stationary-filters-${width}.png`),
    });
  });
for (const width of [390, 1440])
  test(`pagination brings filters below the header at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(
      '/models?hardware=NVIDIA-H100-80GB-HBM3&view=recipes&sort=name-asc',
    );
    await expect(page.locator('main')).toHaveAttribute(
      'data-catalog-status',
      'live',
    );
    await expect(page.locator('[data-recipe-id]')).toHaveCount(12);
    const filters = page.getByRole('search');
    const pager = page.getByRole('navigation', { name: '目录分页' });
    async function expectFiltersAtTop() {
      await expect(filters).toBeFocused();
      await expect
        .poll(() =>
          filters.evaluate(
            (element) =>
              element.getBoundingClientRect().top -
              (document.querySelector('.site-header')?.getBoundingClientRect()
                .bottom ?? 0),
          ),
        )
        .toBeCloseTo(16, 0);
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(250);
    }
    const firstRecipe = await page
      .locator('[data-recipe-id]')
      .first()
      .getAttribute('data-recipe-id');
    for (const number of [2, 3, 4]) {
      await pager.getByRole('button', { name: '下一页', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`page=${number}$`));
      await expectFiltersAtTop();
      expect(
        await page
          .locator('[data-recipe-id]')
          .first()
          .getAttribute('data-recipe-id'),
      ).not.toBe(firstRecipe);
      await expect(page.getByLabel('排序方式', { exact: true })).toHaveText(
        '按模型名称 A–Z',
      );
    }
    await expect(page.locator('[data-recipe-id]')).toHaveCount(6);
    await expect(
      pager.getByRole('button', { name: '下一页', exact: true }),
    ).toBeDisabled();
    await pager.getByRole('button', { name: '上一页', exact: true }).click();
    await expect(page).toHaveURL(/page=3$/);
    await expectFiltersAtTop();
    await page.screenshot({
      path: info.outputPath(`pagination-filters-${width}.png`),
    });
    const top = await page.evaluate(() => window.scrollY);
    await selectFamily(page, 'glm');
    await expect(page).toHaveURL(/family=glm/);
    expect(new URL(page.url()).searchParams.has('page')).toBe(false);
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeCloseTo(top, 0);
  });
test('skip-to-content still focuses main content and cross-page navigation starts at the top', async ({
  page,
}) => {
  await page.goto('/models');
  await expect(page.locator('[data-model-id]')).toHaveCount(12);
  const skip = page.getByRole('link', { name: '跳到主要内容', exact: true });
  await skip.focus();
  await skip.click();
  await expect(page.locator('main').first()).toBeFocused();
  await page.getByRole('search').evaluate((element) =>
    window.scrollTo({
      top: window.scrollY + element.getBoundingClientRect().top - 90,
      behavior: 'instant',
    }),
  );
  await page
    .getByRole('navigation', { name: '主导航', exact: true })
    .getByRole('link', { name: '文档指南', exact: true })
    .click();
  await expect(page).toHaveURL(/\/docs$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await skip.focus();
  await skip.click();
  await expect(page.locator('main').first()).toBeFocused();
});
for (const recipeRole of ['baseline', 'recipe'])
  test(`${recipeRole} recipe cards open deployment configuration`, async ({
    page,
  }) => {
    await page.goto(`/models?role=${recipeRole}&view=recipes`);
    await expect(page.locator('[data-catalog-enhanced="true"]')).toBeVisible();
    await expect(page.locator('main')).toHaveAttribute(
      'data-catalog-status',
      'live',
    );
    const cards = page.locator('[data-recipe-id]');
    await expect(cards.first()).toBeVisible();
    await expect(
      cards.getByRole('link', { name: '查看配方', exact: true }),
    ).toHaveCount(await cards.count());
    await expect(
      cards.getByRole('link', { name: '查看对照报告', exact: true }),
    ).toHaveCount(0);
    await cards
      .first()
      .getByRole('link', { name: '查看配方', exact: true })
      .click();
    await expect(
      page.getByRole('tab', { name: '部署配置', selected: true }),
    ).toBeVisible();
    expect(new URL(page.url()).searchParams.get('tab')).toBeNull();
  });

for (const layout of ['cards', 'table'])
  test(`recipe details consolidate deployment, performance and history from ${layout}`, async ({
    page,
  }) => {
    const catalog = `/models?q=mimo-v2.5&view=recipes&sort=name-asc&layout=${layout}`;
    await page.goto(catalog);
    await expect(page.locator('[data-catalog-enhanced="true"]')).toBeVisible();
    if (layout === 'cards') {
      await expect(
        page.getByRole('link', { name: '查看配方', exact: true }),
      ).toHaveCount(2);
    } else {
      await expect(
        page.getByRole('link', { name: '查看配方详情', exact: true }),
      ).toHaveCount(2);
    }
    await expect(
      page.getByRole('link', { name: '查看对照报告', exact: true }),
    ).toHaveCount(0);
    const recipe =
      layout === 'cards'
        ? page.locator(`[data-recipe-id="${m.name}/${variant.id}"]`)
        : page.getByRole('row').filter({ hasText: variant.id });
    await recipe
      .getByRole('link', {
        name: layout === 'cards' ? '查看配方' : '查看配方详情',
        exact: true,
      })
      .click();
    await expect(page).toHaveURL(/\/recipe\?/);
    expect(new URL(page.url()).searchParams.has('dataVersion')).toBe(false);
    expect(
      await page.evaluate(
        () => window.history.state?.state?.catalogDataVersion,
      ),
    ).toBe(baseline.commit);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      m.displayName?.trim() || m.name,
    );
    await expect(
      page.getByRole('tab', { name: '部署配置', selected: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
    ).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(2);
    await expect(page.getByRole('tab', { name: '版本历史' })).toHaveCount(0);
    await page.getByRole('tab', { name: '性能对照' }).click();
    await expect(page).toHaveURL(/tab=performance/);
    await expect(page.getByRole('search')).toHaveCount(0);
    await expect(reportBody(page)).toContainText('NVIDIA H100 80GB HBM3');
    await expect(reportBody(page)).toContainText('50000');
    await expect(reportBody(page)).toContainText('119.9%');
    expect(await page.evaluate(() => 'upstreamScriptExecuted' in window)).toBe(
      false,
    );
    await page.reload();
    await expect(
      page.getByRole('tab', { name: '性能对照', selected: true }),
    ).toBeVisible();
    await expect(reportBody(page)).toContainText('119.9%');
    await page
      .getByRole('link', { name: '返回模型与调优', exact: true })
      .click();
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(
      catalog,
    );
    await expect(page.locator('#benchmark')).toHaveCount(0);
    await expect(
      page.getByLabel('搜索模型与调优', { exact: true }),
    ).toHaveValue('mimo-v2.5');
    await page.goBack();
    await expect(page).toHaveURL(/\/recipe\?.*tab=performance/);
  });

test('model recipe entries and performance gains lead into the same recipe details', async ({
  page,
}) => {
  const catalog = '/models?q=mimo-v2.5&view=recipes&sort=name-asc';
  await page.goto(catalog);
  await expect(page.locator('[data-recipe-id]')).toHaveCount(2);
  await page
    .getByRole('link', { name: '查看该模型所有配方', exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/model\?id=/);
  await page
    .getByRole('link', { name: `查看 ${variant.id} 性能对照`, exact: true })
    .click();
  await expect(page).toHaveURL(/\/recipe\?.*tab=performance/);
  await expect(reportBody(page)).toContainText('119.9%');
  await page.getByRole('tab', { name: '部署配置' }).click();
  await expect(
    page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
  ).toBeVisible();
  await expect(page.locator('#benchmark')).toBeHidden();
  await page.getByRole('tab', { name: '性能对照' }).click();
  await expect(reportBody(page)).toContainText('119.9%');
  await page.getByRole('link', { name: '返回模型与调优', exact: true }).click();
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(
    catalog,
  );
});

test('returning from a report restores pagination and hardware filters', async ({
  page,
}) => {
  const catalog =
    '/models?hardware=NVIDIA-H100-80GB-HBM3&view=recipes&sort=name-asc&page=2';
  await page.goto(catalog);
  await expect(
    page.getByRole('navigation', { name: '目录分页' }),
  ).toContainText('第 2 /');
  await page
    .getByRole('link', { name: /性能对照$/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/recipe\?.*tab=performance/);
  await page.getByRole('link', { name: '返回模型与调优', exact: true }).click();
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(
    catalog,
  );
  await expect(
    page.getByRole('navigation', { name: '目录分页' }),
  ).toContainText('第 2 /');
});

for (const legacy of [
  `/models?q=mimo-v2.5&benchmark=mimo-v2.5%2F${variant.id}&dataVersion=${baseline.commit}#benchmark`,
  `/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}&dataVersion=${baseline.commit}#benchmark`,
  `/models/report?modelId=mimo-v2.5&recipeId=${variant.id}&dataVersion=${baseline.commit}`,
])
  test(`legacy report link redirects: ${legacy.split('?')[0]}`, async ({
    page,
  }) => {
    await page.goto('/community');
    await page.goto(legacy);
    await expect(page).toHaveURL(/\/recipe\?.*tab=performance/);
    await expect(reportBody(page)).toContainText('119.9%');
    await page.goBack();
    await expect(page).toHaveURL(/\/community$/);
  });

for (const width of [320, 1440])
  test(`recipe tabs keep keyboard focus, URL history and loaded data at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const counts = { yaml: 0, history: 0, report: 0, catalog: 0 };
    page.on('request', (request) => {
      const url = request.url();
      if (url.endsWith('.yaml')) counts.yaml++;
      if (url.endsWith('.history.json')) counts.history++;
      if (url.endsWith('mimo-v2.5-h100-report.html')) counts.report++;
      if (url.endsWith('index-v2.json')) counts.catalog++;
    });
    await page.goto(
      `/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}&dataVersion=${baseline.commit}`,
    );
    await expect(
      page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
    ).toBeVisible();
    await expect(page.locator('main')).toHaveAttribute(
      'data-catalog-status',
      'live',
    );
    const version = page.getByRole('combobox', { name: '配方版本' });
    await expect(version).toHaveText(`当前版本 ${variant.version}`);
    await version.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(version).toBeFocused();
    const before = { ...counts };
    expect(before.report).toBe(0);
    const deployment = page.getByRole('tab', { name: '部署配置' });
    const performance = page.getByRole('tab', { name: '性能对照' });
    await expect(page.getByRole('tab')).toHaveCount(2);
    await deployment.focus();
    await page.keyboard.press('ArrowRight');
    await expect(performance).toBeFocused();
    await expect(deployment).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(performance).toBeFocused();
    await expect(reportBody(page)).toContainText('119.9%');
    await expect(performance).toHaveAttribute('aria-selected', 'true');
    expect(counts.report).toBe(1);
    const top = await page.evaluate(() => window.scrollY);
    await page.keyboard.press('Home');
    await expect(deployment).toBeFocused();
    await page.keyboard.press('Space');
    await expect(deployment).toBeFocused();
    await expect(deployment).toHaveAttribute('aria-selected', 'true');
    expect(new URL(page.url()).searchParams.has('tab')).toBe(false);
    expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(top, 0);
    await page.goBack();
    await expect(performance).toHaveAttribute('aria-selected', 'true');
    await page.goForward();
    await expect(deployment).toHaveAttribute('aria-selected', 'true');
    await page.reload();
    await expect(deployment).toHaveAttribute('aria-selected', 'true');
    // Reload starts a new page lifecycle; verify tab reuse within that lifecycle.
    await deployment.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(performance).toBeFocused();
    await page.keyboard.press('End');
    await expect(performance).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(deployment).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
    ).toBeVisible();
    const afterReload = { ...counts };
    await performance.click();
    await expect(reportBody(page)).toContainText('119.9%');
    await deployment.click();
    await performance.click();
    expect(counts).toEqual({ ...afterReload, report: afterReload.report + 1 });
    expect(new URL(page.url()).searchParams.has('dataVersion')).toBe(false);
    expect(
      await page.evaluate(
        () => window.history.state?.state?.catalogDataVersion,
      ),
    ).toBe(baseline.commit);
  });

for (const width of [320, 1440])
  test(`original report remains interactive and isolated at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    const request = page.waitForRequest((r) =>
      r.url().endsWith('mimo-v2.5-h100-report.html'),
    );
    await page.goto(
      `/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}&dataVersion=${baseline.commit}&tab=performance`,
    );
    expect((await request).url()).toBe(
      `${new URL(page.url()).origin}/model-catalog/raw/${baseline.commit}/models/mimo-v2.5/mimo-v2.5-h100-report.html`,
    );
    const frame = page.locator('iframe[title="原始性能对照报告"]');
    await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
    await expect(reportBody(page)).toHaveAttribute(
      'data-parent-access',
      'blocked',
    );
    await expect(page.locator('body')).not.toHaveAttribute(
      'data-report-escaped',
    );
    expect(await page.evaluate(() => 'upstreamScriptExecuted' in window)).toBe(
      false,
    );
    const button = reportBody(page).getByRole('button', {
      name: 'Show raw results',
    });
    await button.click();
    await expect(
      reportBody(page).getByText('Original benchmark results'),
    ).toBeVisible();
    await page.getByRole('tab', { name: '部署配置' }).click();
    await page.getByRole('tab', { name: '性能对照' }).click();
    await expect(
      reportBody(page).getByText('Original benchmark results'),
    ).toBeVisible();
    const bounds = (await frame.boundingBox())!;
    expect(bounds.width).toBeGreaterThan(150);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.height).toBeGreaterThanOrEqual(640);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await info.attach(`original-report-${width}`, {
      body: await page.locator('#benchmark').screenshot(),
      contentType: 'image/png',
    });
  });

for (const width of [320, 1440])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`report fullscreen preserves content and fits ${width}px in ${colorScheme}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ colorScheme });
      let requests = 0;
      page.on('request', (request) => {
        if (request.url().endsWith('mimo-v2.5-h100-report.html')) requests++;
      });
      await page.goto(
        `/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}`,
      );
      await page.getByRole('tab', { name: '性能对照' }).click();
      await expect(reportBody(page)).toContainText('119.9%');
      await reportBody(page)
        .getByRole('button', { name: 'Show raw results' })
        .click();
      const button = page.getByRole('button', {
        name: '全屏观看',
        exact: true,
      });
      await expect(button).toBeEnabled();
      await button.click();
      await expect
        .poll(() => page.evaluate(() => document.fullscreenElement?.id))
        .toBe('benchmark-report');
      await expect(
        page.getByRole('button', { name: '退出全屏', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
      expect(
        await page.evaluate(() => document.fullscreenElement?.tagName),
      ).toBe('IFRAME');
      expect(
        await page
          .locator('#benchmark')
          .evaluate((el) => el.matches(':fullscreen')),
      ).toBe(false);
      await expect(
        reportBody(page).getByText('Original benchmark results'),
      ).toBeVisible();
      const viewport = page.viewportSize()!;
      const bounds = (await page.locator('#benchmark-report').boundingBox())!;
      expect(bounds.x).toBeCloseTo(0, 0);
      expect(bounds.y).toBeCloseTo(0, 0);
      expect(bounds.width).toBeCloseTo(viewport.width, 0);
      expect(bounds.height).toBeCloseTo(viewport.height, 0);
      const frame = (await page
        .locator('iframe[title="原始性能对照报告"]')
        .boundingBox())!;
      expect(frame.height).toBeCloseTo(viewport.height, 0);
      expect(frame.y + frame.height).toBeLessThanOrEqual(viewport.height);
      await info.attach('fullscreen-report', {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
      // Browser-controlled exits (including Escape) restore the page and trigger fullscreenchange.
      await page.evaluate(() => document.exitFullscreen());
      await expect(page.locator('#benchmark-title')).toBeVisible();
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await expect(button).toBeFocused();
      await expect
        .poll(() => page.evaluate(() => document.fullscreenElement))
        .toBeNull();
      await expect(
        reportBody(page).getByText('Original benchmark results'),
      ).toBeVisible();
      await button.click();
      await page.goBack();
      await expect(
        page.getByRole('tab', { name: '部署配置', selected: true }),
      ).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.fullscreenElement))
        .toBeNull();
      expect(requests).toBe(1);
    });

test('fullscreen failure keeps the original report readable in place', async ({
  page,
}) => {
  await page.addInitScript(() => {
    HTMLElement.prototype.requestFullscreen = () =>
      Promise.reject(new Error('Fullscreen denied'));
  });
  await page.goto(
    `/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}&tab=performance`,
  );
  await expect(reportBody(page)).toContainText('119.9%');
  await page.getByRole('button', { name: '全屏观看', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: '暂时无法全屏观看' }),
  ).toContainText('暂时无法全屏观看，请在下方阅读报告。');
  await expect(
    page.getByRole('button', { name: '查看完整报告', exact: true }),
  ).toHaveCount(0);
  await expect(reportBody(page)).toContainText('119.9%');
  await expect(
    page.getByRole('button', { name: '全屏观看', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false');
});

test('original report retries a failed request without requiring structured JSON', async ({
  page,
}) => {
  let attempts = 0;
  let available = false;
  // Keep the report unavailable until Retry, including any redirect remounts.
  await page.route('**/mimo-v2.5-h100-report.html', (route) => {
    attempts++;
    return available
      ? route.fulfill({ body: report, contentType: 'text/html' })
      : route.fulfill({ status: 503, body: 'Unavailable' });
  });
  await page.goto(
    `/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}&tab=performance`,
  );
  await expect(page.locator('#benchmark')).toContainText('报告数据加载失败');
  await expect(
    page.getByRole('button', { name: '全屏观看', exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: '全屏观看', exact: true }),
  ).toBeDisabled();
  const attemptsBeforeRetry = attempts;
  available = true;
  await page.getByRole('button', { name: '重试', exact: true }).click();
  await expect(reportBody(page)).toContainText('119.9%');
  await expect(
    page.getByRole('button', { name: '全屏观看', exact: true }),
  ).toBeEnabled();
  expect(attempts).toBe(attemptsBeforeRetry + 1);
});

test('history opens the exact configuration and keeps reports bound to their measured version', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const oldVersion = '0.9.0';
  const oldCommit = 'c'.repeat(40);
  const oldYaml = yaml.replace(
    `version: ${variant.version}`,
    `version: ${oldVersion}`,
  );
  const oldDigest =
    'sha256:' + createHash('sha256').update(oldYaml).digest('hex');
  await page.route('**/*.history.json', (route) =>
    route.fulfill({
      json: {
        model: m.name,
        id: variant.id,
        path: variant.path,
        revisions: [
          {
            version: variant.version,
            commit: variant.commit,
            digest: variant.digest,
            subject: 'Current revision',
          },
          {
            version: oldVersion,
            commit: oldCommit,
            digest: oldDigest,
            subject: 'Historical revision',
          },
        ],
      },
    }),
  );
  await page.route(
    `**/model-catalog/raw/${oldCommit}/${variant.path}`,
    (route) => route.fulfill({ body: oldYaml, contentType: 'text/plain' }),
  );
  const returnTo = '/models?q=mimo&layout=table&page=2';
  await page.goto(
    `/models/recipe?modelId=${m.name}&recipeId=${variant.id}&dataVersion=${baseline.commit}&tab=history&returnTo=${encodeURIComponent(returnTo)}`,
  );
  await expect(
    page.getByRole('tab', { name: '部署配置', selected: true }),
  ).toBeVisible();
  await choose(page, '配方版本', `${oldVersion} · 日期未提供`);
  await expect(
    page.getByRole('tab', { name: '部署配置', selected: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
  ).toBeVisible();
  await expect(page.getByRole('combobox', { name: '配方版本' })).toHaveText(
    `${oldVersion} · 日期未提供`,
  );
  await page.getByRole('button', { name: '复制完整配方' }).click();
  await expect(page.getByText('已复制', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    oldYaml,
  );
  await page.getByRole('tab', { name: '性能对照' }).click();
  await expect(reportBody(page)).toContainText('119.9%');
  await expect(page.getByRole('tabpanel', { name: '性能对照' })).toContainText(
    `报告对应测量版本：${variant.id}@${variant.version}`,
  );
  expect(new URL(page.url()).searchParams.get('version')).toBe(oldVersion);
  await page.reload();
  await expect(
    page.getByRole('tab', { name: '性能对照', selected: true }),
  ).toBeVisible();
  await page.getByRole('tab', { name: '部署配置' }).click();
  await expect(
    page.getByRole('tabpanel', { name: '部署配置' }).locator('pre').first(),
  ).toHaveText(oldYaml);
  await choose(page, '配方版本', `当前版本 ${variant.version}`);
  expect(new URL(page.url()).searchParams.has('version')).toBe(false);
  await expect(
    page.getByRole('tabpanel', { name: '部署配置' }).locator('pre').first(),
  ).toHaveText(yaml);
  await choose(page, '配方版本', `${oldVersion} · 日期未提供`);
  await expect(page).toHaveURL(new RegExp(`version=${oldVersion}`));
  await expect(
    page.getByRole('tabpanel', { name: '部署配置' }).locator('pre').first(),
  ).toHaveText(oldYaml);
  await page.getByRole('link', { name: '返回模型与调优', exact: true }).click();
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(
    returnTo,
  );
});

test('configuration and history failures leave performance available and support retry', async ({
  page,
}) => {
  let historyFailed = true;
  await page.route('**/*.history.json', async (route) => {
    if (historyFailed) return route.abort();
    await route.fallback();
  });
  await page.goto(
    `/models/recipe?modelId=${m.name}&recipeId=${variant.id}&version=99.0.0&tab=history`,
  );
  const deployment = page.getByRole('tabpanel', { name: '部署配置' });
  await expect(
    page.getByRole('tab', { name: '部署配置', selected: true }),
  ).toBeVisible();
  await expect(deployment).toContainText('版本历史暂时不可用');
  historyFailed = false;
  await deployment.getByRole('button', { name: '重试' }).first().click();
  await expect(deployment).not.toContainText('版本历史暂时不可用');
  await expect(page.getByRole('alert')).toContainText('不在所选目录');
  await page.getByRole('tab', { name: '性能对照' }).click();
  await expect(reportBody(page)).toContainText('119.9%');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('an unknown tab falls back to deployment without discarding the configuration version', async ({
  page,
}) => {
  await page.goto(
    `/models/recipe?modelId=${m.name}&recipeId=${variant.id}&version=${variant.version}&tab=unknown`,
  );
  await expect(
    page.getByRole('tab', { name: '部署配置', selected: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
  ).toBeVisible();
  await expect(page.getByRole('combobox', { name: '配方版本' })).toHaveText(
    `${variant.version} · ${variant.releaseDate ?? '日期未提供'}`,
  );
});

test('report routes distinguish incomplete, missing, unassociated and unavailable records', async ({
  page,
}) => {
  await page.goto('/models/report');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '详情参数不完整',
  );
  await page.goto('/models/report?modelId=mimo-v2.5&recipeId=missing');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '未找到模型或配方',
  );
  await page.goto(
    '/models/report?modelId=mimo-v2.5&recipeId=sglang-tp8-h100-baseline',
  );
  await expect(
    page.getByRole('status').filter({ hasText: '该配方暂无可用对照报告' }),
  ).toBeVisible();
  await expect(page.locator('#benchmark')).toHaveCount(0);
  await page.goto(
    `/models/report?modelId=mimo-v2.5&recipeId=${variant.id}&dataVersion=${'a'.repeat(40)}`,
  );
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '目录版本不可用',
  );
  await expect(page.locator('#benchmark')).toHaveCount(0);
  await page.goto('/models?benchmark=missing');
  await expect(page).toHaveURL(/\/recipe\?.*tab=performance/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    '详情参数不完整',
  );
});

test('a report keeps its marked baseline when the catalog is offline and rejects external return links', async ({
  page,
}) => {
  await page.route('**/index-v2.json', (r) => r.abort());
  await page.goto(
    `/models/report?modelId=mimo-v2.5&recipeId=${variant.id}&dataVersion=${baseline.commit}&returnTo=https%3A%2F%2Fevil.test%2Fmodels`,
  );
  await expect(
    page.getByText('公开数据暂时不可达', { exact: false }),
  ).toBeVisible();
  await expect(reportBody(page)).toContainText('119.9%');
  await expect(
    page.getByRole('link', { name: '返回模型与调优', exact: true }),
  ).toHaveAttribute('href', '/models');
});

for (const width of [320, 390, 768, 1440])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`recipe tabs stay readable at ${width}px in ${colorScheme}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(
        `/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}&tab=performance`,
      );
      await expect(reportBody(page)).toContainText('119.9%');
      for (const [tab, name] of [
        ['performance', '性能对照'],
        ['deployment', '部署配置'],
      ]) {
        await page.getByRole('tab', { name, exact: true }).click();
        await expect(
          page.getByRole('tabpanel', { name, exact: true }),
        ).toBeVisible();
        if (tab === 'deployment') {
          await expect(
            page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
          ).toBeVisible();
          const code = page
            .getByRole('tabpanel', { name: '部署配置' })
            .locator('pre');
          const copy = page.getByRole('button', {
            name: '复制完整配方',
            exact: true,
          });
          const codeBox = (await code.boundingBox())!;
          const copyBox = (await copy.boundingBox())!;
          expect(copyBox.width).toBe(30);
          expect(copyBox.height).toBe(30);
          expect(copyBox.y - codeBox.y).toBe(8);
          expect(codeBox.x + codeBox.width - copyBox.x - copyBox.width).toBe(8);
          await page.getByRole('combobox', { name: '配方版本' }).click();
          const list = page.getByRole('listbox');
          await expect(list).toBeVisible();
          const box = (await list.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width);
          await page.screenshot({
            path: info.outputPath('recipe-version-dropdown.png'),
          });
          await page.keyboard.press('Escape');
        }
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        ).toBe(true);
        await page.screenshot({
          path: info.outputPath(`recipe-${tab}-${width}-${colorScheme}.png`),
          fullPage: true,
        });
      }
    });

test('recipe details validate complete YAML without duplicate sections and report missing versions explicitly', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(
    `/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}&dataVersion=${baseline.commit}`,
  );
  await expect(
    page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
  ).toBeVisible();
  await expect(page.getByText('原始 YAML · SHA-256 校验通过')).toHaveCount(0);
  await page.getByRole('button', { name: '复制完整配方', exact: true }).click();
  await expect(page.getByText('已复制', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(yaml);
  await expect(page.getByRole('tab')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: '版本历史' })).toHaveCount(0);
  await expect(page.locator('#recipe-panel-history')).toHaveCount(0);
  await expect(
    page.locator('summary').filter({ hasText: '启动参数' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
  ).toHaveText(yaml);
  await page.goto(
    `/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}&version=99.0.0`,
  );
  await expect(page.getByRole('alert')).toContainText('不在所选目录');
});
for (const width of [390, 1440])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`model overview and recipe region preserve content at ${width}px in ${colorScheme}`, async ({
      page,
    }, info) => {
      const model = baseline.models.find((model) => model.name === 'glm5.3')!;
      const returnTo = '/models?family=glm&sort=name-asc&page=2';
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(
        `/models/detail?modelId=${model.name}&dataVersion=${baseline.commit}&returnTo=${encodeURIComponent(returnTo)}`,
      );
      const heading = page.getByRole('heading', {
        name: model.displayName,
        level: 1,
        exact: true,
      });
      await expect(heading).toBeVisible();
      await expect(heading.locator('..')).toContainText(model.description!);
      for (const tag of model.tags)
        await expect(
          heading.locator('..').getByText(tag, { exact: true }),
        ).toBeVisible();
      await expect(
        page.getByRole('link', { name: `Hugging Face：${model.source!.hf}` }),
      ).toHaveAttribute('href', `https://huggingface.co/${model.source!.hf}`);
      const recipes = page.getByRole('region', { name: '可用部署配方' });
      await expect(recipes.locator('[data-recipe-id]')).toHaveCount(
        model.variants.length,
      );
      await expect(recipes.getByRole('heading', { level: 3 })).toHaveCount(
        model.variants.length,
      );
      await expect(
        recipes.getByRole('button', { name: '复制部署配置' }),
      ).toHaveCount(model.variants.length);
      const copyButton = recipes
        .getByRole('button', { name: '复制部署配置', exact: true })
        .first();
      const copyTooltip = recipes
        .getByRole('tooltip')
        .filter({ hasText: '复制部署配置' })
        .first();
      await expect(copyTooltip).toBeHidden();
      await copyButton.hover();
      await expect(copyTooltip).toHaveText('复制部署配置');
      await expect(copyTooltip).toBeVisible();
      await copyButton.press('Escape');
      await expect(copyTooltip).toBeHidden();
      await page.getByRole('button', { name: /切换到[深浅]色模式/ }).focus();
      await copyButton.focus();
      await expect(copyTooltip).toBeVisible();
      for (const link of await recipes
        .getByRole('link', { name: '查看配方', exact: true })
        .all()) {
        const url = new URL(
          (await link.getAttribute('href'))!,
          'http://localhost',
        );
        expect(url.searchParams.has('dataVersion')).toBe(false);
        expect(url.searchParams.has('returnTo')).toBe(false);
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`model-detail-${width}-${colorScheme}.png`),
        fullPage: true,
      });
    });
test('network failure, invalid identities and unavailable data versions keep distinct states', async ({
  page,
}) => {
  await page.route('**/index-v2.json', (r) => r.abort());
  await page.goto('/models');
  await expect(
    page.getByText('公开数据暂时不可达', { exact: false }),
  ).toBeVisible();
  await expect(page.locator('[data-model-id]')).toHaveCount(12);
  await page.goto('/models/detail?modelId=missing');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    '来源不可用',
  );
  await page.goto(
    '/models/detail?modelId=mimo-v2.5&dataVersion=' + 'a'.repeat(40),
  );
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    '目录版本不可用',
  );
  await page.goto('/models/recipe');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    '参数不完整',
  );
});
for (const width of [320, 390, 768, 1280, 1440])
  for (const colorScheme of ['light', 'dark'] as const)
    test(`catalog stays readable at ${width}px in ${colorScheme}`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto('/models');
      await expect(page.locator('[data-model-id]')).toHaveCount(12);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      await page.screenshot({
        path: info.outputPath(`catalog-${width}-${colorScheme}.png`),
        fullPage: true,
      });
    });
test('source confidence disclosure remains accessible at its own route', async ({
  page,
}) => {
  await page.goto('/models/evidence');
  await expect(
    page.getByRole('heading', { name: '当前源数据没有，页面不补造' }),
  ).toBeVisible();
});
test('static HTML contains the entire baseline and parameter detail routes work through Nginx', async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const response = await page.goto(baseURL + '/models');
  expect(response?.status()).toBe(200);
  await expect(page.locator('[data-model-id]')).toHaveCount(27);
  await page.goto(baseURL + '/models/recipe?modelId=mimo-v2.5');
  await expect(page.locator('main noscript p')).toBeVisible();
  await expect(page.locator('main noscript p')).toContainText(
    '实时模型和配方详情需要 JavaScript。',
  );
  const reportResponse = await page.goto(
    baseURL + '/models/report?modelId=mimo-v2.5&recipeId=' + variant.id,
  );
  expect(reportResponse?.status()).toBe(200);
  await expect(
    page.getByText('对照报告需要 JavaScript。', { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: '阅读原始目录', exact: true }),
  ).toHaveAttribute('href', 'https://modelsphere.tech/model-catalog/');
  await context.close();
});

test('a newly published model appears in fixed routes without rebuilding the website', async ({
  page,
}) => {
  const newer = structuredClone(parseCatalog(baseline));
  newer.commit = 'b'.repeat(40);
  newer.count++;
  const added = structuredClone(newer.models[0]);
  added.name = 'new-public-model';
  added.displayName = 'New public model';
  added.tuning = [];
  added.reports = [];
  added.variants = added.variants.slice(0, 1).map((v) => ({
    ...v,
    path: `models/new-public-model/${v.id}.yaml`,
    history: `models/new-public-model/${v.id}.history.json`,
  }));
  newer.models.push(added);
  await page.route('**/index-v2.json', (r) => r.fulfill({ json: newer }));
  await page.goto('/models?q=new-public-model');
  await expect(page.locator('[data-model-id]')).toHaveCount(1);
  const statistics = page.getByRole('region', { name: '目录统计' });
  // The baseline has 28 records in 27 series. This adds a new series.
  await expect(statistics.locator('strong').first()).toHaveText('28');
  await expect(statistics.locator(':scope > div').nth(2)).toContainText(
    '覆盖 79% 模型',
  );
  await page
    .getByRole('link', { name: '查看该模型所有配方', exact: true })
    .click();
  await expect(page).toHaveURL(/\/model\?id=/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'New public model',
  );
  await expect(page.locator('main')).toContainText('可用部署配方 · 1');
});

test('statistics follow live measurements and show missing gains without invented percentages', async ({
  page,
}) => {
  const newer = structuredClone(parseCatalog(baseline));
  newer.commit = 'c'.repeat(40);
  for (const model of newer.models)
    for (const tuning of model.tuning) {
      tuning.workloads = [];
      delete tuning.uplift;
    }
  newer.models.find((model) => model.tuning.length)!.tuning[0].uplift = -2;
  await page.route('**/index-v2.json', (route) =>
    route.fulfill({ json: newer }),
  );
  await page.goto('/models');
  await expect(page.locator('main')).toHaveAttribute(
    'data-catalog-status',
    'live',
  );
  const statistics = page.getByRole('region', { name: '目录统计' });
  await expect(statistics.locator('strong').nth(3)).toHaveText('-2.0%');
  await expect(statistics.locator('strong').nth(4)).toHaveText('-2.0%');
  delete newer.models.find((model) => model.tuning.length)!.tuning[0].uplift;
  await page.reload();
  await expect(page.locator('main')).toHaveAttribute(
    'data-catalog-status',
    'live',
  );
  await expect(statistics.locator('strong').nth(3)).toHaveText('未提供');
  await expect(statistics.locator('strong').nth(4)).toHaveText('未提供');
  await expect(statistics.getByRole('link')).toHaveCount(0);
});

test('deployment YAML still requires a matching checksum without Web Crypto', async ({
  page,
}) => {
  // Playwright runs on localhost, where browsers normally expose SubtleCrypto.
  await page.addInitScript(() => {
    Object.defineProperty(window.crypto, 'subtle', { value: undefined });
  });
  await page.goto(`/recipe?model=${m.name}&id=${variant.id}&tab=deployment`);
  const config = page
    .getByRole('tabpanel', { name: '部署配置' })
    .locator('pre');
  await expect(config.first()).toHaveText(yaml);
  await page.route(catalogFiles, (route) =>
    route.fulfill({ body: yaml + '\n', contentType: 'text/plain' }),
  );
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('校验值与目录不一致');
  await expect(config).toHaveCount(0);
});

test('inconsistent configuration bytes and unreadable reports do not become verified facts', async ({
  page,
}) => {
  await page.route(catalogFiles, (r) =>
    r.fulfill({
      body: 'wrong configuration bytes',
      contentType: 'text/plain',
    }),
  );
  await page.goto(`/models/recipe?modelId=mimo-v2.5&recipeId=${variant.id}`);
  await expect(page.getByRole('alert')).toContainText('校验值与目录不一致');
  await expect(
    page.getByRole('tabpanel', { name: '部署配置' }).locator('pre'),
  ).toHaveCount(0);
  await expect(page.locator('#benchmark')).toHaveCount(0);
  await page.goto(`/models/report?modelId=mimo-v2.5&recipeId=${variant.id}`);
  await expect(page.locator('#benchmark')).toContainText('报告数据加载失败');
  await expect(
    page.getByRole('button', { name: '全屏观看', exact: true }),
  ).toBeDisabled();
  await expect(page.locator('#benchmark a[href*="model-catalog"]')).toHaveCount(
    0,
  );
});
