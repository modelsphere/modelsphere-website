import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  baseline,
  baselineInfo,
  detailHref,
  modelHref,
  parseCatalog,
  recipesOf,
  summarizeModel,
  tuningMetric,
  stats,
  role,
  isDefault,
  hardwareText,
  tuningHardwareText,
  loadCatalog,
  loadYaml,
  sourceUrl,
  loadHistory,
  rawUrl,
  safeUrl,
  type Catalog,
} from '../../src/features/catalog/data';
import {
  catalogReturnTo,
  legacyCatalogReportHref,
  legacyRecipeReportHref,
  reportHref,
  recipeTab,
  recipeTabHref,
} from '../../src/features/catalog/routes';
import {
  activeCatalog,
  facets,
  initialQuery,
  parseQuery,
  queryRecipes,
  queryModels,
  queryHref,
  compare,
} from '../../src/features/catalog/query';
import {
  hardwareVendor,
  variantVendors,
  vendorLabel,
} from '../../src/features/catalog/hardware';
afterEach(() => vi.unstubAllGlobals());
describe('public catalog contract and provenance', () => {
  it('keeps the verified source snapshot intact and accounts for mock records', () => {
    const raw = readFileSync('content/catalog/baseline.json');
    // The preserved upstream acquisition hash and the local baseline digest are separate.
    expect(baselineInfo.dataCommit).toBe(baseline.commit);
    expect(baselineInfo.sha256).toBe(
      createHash('sha256').update(raw).digest('hex'),
    );
    expect(JSON.parse(raw.toString()).commit).toBe(baseline.commit);
    expect(stats(baseline)).toMatchObject({
      models: 27,
      recipes: 72,
      optimizedPairs: 23,
      optimizedCoverage: 81,
      medianImprovement: 32.4,
      minImprovement: 5.3,
      bestImprovement: 195.3,
      tunedModels: 22,
      reports: 23,
      hardware: 6,
    });
    expect(baseline.models.some((m) => m.name === 'mock-llm')).toBe(true);
    expect(stats(baseline).bestRecipe?.key).toBe(
      'glm5.3/sglang-tp4-b300-optimized',
    );
  });
  it('reads the live index from the website while keeping source links on GitHub', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json(baseline));
    vi.stubGlobal('fetch', fetch);
    const catalog = await loadCatalog();
    expect(fetch.mock.calls[0][0]).toBe(
      'https://modelsphere.tech/model-catalog/index-v2.json',
    );
    const variant = catalog.models[0].variants[0];
    expect(sourceUrl(variant)).toBe(
      `https://github.com/modelsphere/model-catalog/blob/${variant.commit}/${variant.path}`,
    );
  });
  it('rejects inconsistent counts, traversal, duplicate identities and non-finite gains', () => {
    const bad = structuredClone(baseline);
    bad.count++;
    expect(() => parseCatalog(bad)).toThrow();
    bad.count--;
    bad.models[0].variants[0].path = 'models/../private.yaml';
    expect(() => parseCatalog(bad)).toThrow();
    const dup = structuredClone(baseline);
    dup.models[0].variants.push(dup.models[0].variants[0]);
    expect(() => parseCatalog(dup)).toThrow();
    const gain = structuredClone(baseline);
    gain.models.find((m) => m.tuning.length)!.tuning[0].uplift = Infinity;
    expect(() => parseCatalog(gain)).toThrow();
  });
  it('distinguishes source comparisons from defaults and keeps measured versions', () => {
    const r = recipesOf(baseline).find(
      (r) => r.key === 'qwen3.6-35b-a3b/sglang-tp2-h100',
    )!;
    expect(isDefault(r)).toBe(true);
    expect(role(r)).toBe('recipe');
    expect(r.quotedGain).toBeNull();
    const glm = recipesOf(baseline).find(
      (r) => r.key === 'glm5.3/sglang-tp4-b300-optimized',
    )!;
    expect(glm.quotedGain).toBe(195.3);
    expect(glm.workload).toBe('50k + 1.5k');
    expect(glm.tuning[0].optimized).toContain('@1.0.4');
  });
  it('does not pretend a PD recipe GPU count is the total deployment count', () => {
    const pd = recipesOf(baseline).find(
      (r) => r.variant.requires.topology === 'pd',
    )!;
    expect(hardwareText(pd.variant)).not.toContain('1 ×');
    expect(rawUrl(baseline.commit, 'models/a/b.yaml')).toContain(
      baseline.commit,
    );
    expect(() => rawUrl('master', 'models/a/b.yaml')).toThrow();
    expect(safeUrl('javascript:alert(1)')).toBeNull();
  });
});
describe('catalog improvement statistics', () => {
  function withGains(gains: (number | undefined)[]): Catalog {
    const models = structuredClone(baseline.models)
      .filter((m) => m.tuning.length)
      .slice(0, gains.length)
      .map((m, i) => ({
        ...m,
        tuning: [{ ...m.tuning[0], workloads: [], uplift: gains[i] }],
      }));
    return { ...baseline, count: models.length, models };
  }
  it('calculates odd and even medians numerically, retaining zero and negative gains', () => {
    expect(stats(withGains([10, -5, 0]))).toMatchObject({
      optimizedPairs: 3,
      optimizedCoverage: 100,
      medianImprovement: 0,
      minImprovement: -5,
      bestImprovement: 10,
    });
    expect(stats(withGains([100, 2, 10, 4])).medianImprovement).toBe(7);
    expect(stats(withGains([-10, -2])).bestImprovement).toBe(-2);
  });
  it('uses each pair’s best workload, falling back only when workloads are absent', () => {
    const c = withGains([200, 10, undefined]);
    c.models[0].tuning[0].workloads = [
      { name: 'long', uplift: 5 },
      { name: 'short', uplift: 20 },
    ];
    expect(stats(c)).toMatchObject({
      optimizedPairs: 3,
      medianImprovement: 15,
      minImprovement: 10,
      bestImprovement: 20,
    });
    expect(stats(c).bestRecipe?.model.name).toBe(c.models[0].name);
  });
  it('does not count older measurements or references to missing optimized recipes', () => {
    const c = withGains([12]);
    const t = c.models[0].tuning[0];
    c.models[0].tuning.push(
      { ...t, optimized: t.optimized.split('@')[0] + '@0.0.1', uplift: 999 },
      { ...t, optimized: 'unavailable@1.0.0', uplift: 999 },
    );
    expect(stats(c)).toMatchObject({
      optimizedPairs: 1,
      medianImprovement: 12,
      bestImprovement: 12,
    });
  });
  it('keeps missing improvements and empty catalogs distinct from measured zero', () => {
    for (const c of [withGains([]), withGains([undefined])])
      expect(stats(c)).toMatchObject({
        medianImprovement: null,
        minImprovement: null,
        bestImprovement: null,
        bestRecipe: null,
      });
    expect(stats(withGains([])).optimizedCoverage).toBe(0);
    expect(stats(withGains([0]))).toMatchObject({
      medianImprovement: 0,
      minImprovement: 0,
      bestImprovement: 0,
    });
    const c = withGains([10]);
    c.models[0].tuning = [];
    expect(stats(c)).toMatchObject({ optimizedPairs: 0, optimizedCoverage: 0 });
  });
});
describe('catalog queries', () => {
  it('defaults to models and preserves an explicit recipe view in shared links', () => {
    for (const search of ['', '?view=models', '?view=invalid']) {
      const query = parseQuery(search, baseline);
      expect(query.view).toBe('models');
      expect(queryHref(query)).toBe('/models');
    }
    const recipes = parseQuery('?view=recipes', baseline);
    expect(recipes.view).toBe('recipes');
    expect(queryHref(recipes)).toBe('/models?view=recipes');
  });

  it('always excludes deprecated records from lists, summaries, facets and counts, including legacy opt-out URLs', () => {
    const source = structuredClone(baseline);
    const retiredModel = source.models.find(
      (model) => model.name === 'glm5.3',
    )!;
    retiredModel.deprecated = true;
    retiredModel.family = 'retired-family';
    const mixedModel = source.models.find(
      (model) => model.name === 'mimo-v2.5',
    )!;
    const retiredVariant = mixedModel.variants[0];
    retiredVariant.deprecated = 'Replaced by a maintained recipe';
    retiredVariant.engine = 'retired-engine';
    retiredVariant.requires.gpuProduct = ['Retired-X1'];
    mixedModel.variants[1].deprecated = false;
    const original = JSON.stringify(source);
    const active = activeCatalog(source);
    const expectedCount = 72 - retiredModel.variants.length - 1;
    expect(stats(active)).toMatchObject({ models: 26, recipes: expectedCount });
    expect(facets(source).family).not.toContain('retired-family');
    expect(facets(source).engine).not.toContain('retired-engine');
    expect(facets(source).hardware).not.toContain('Retired-X1');
    for (const search of ['', '?hidedep=0', '?hidedep=1']) {
      const query = parseQuery(search, source);
      const recipes = queryRecipes(source, query);
      expect(recipes.total).toBe(expectedCount);
      expect(
        recipes.all.some((recipe) => recipe.model.name === retiredModel.name),
      ).toBe(false);
      expect(
        recipes.all.some(
          (recipe) => recipe.model.deprecated || recipe.variant.deprecated,
        ),
      ).toBe(false);
      const summaries = queryModels(source, query).all;
      expect(summaries).toHaveLength(26);
      expect(
        summaries
          .find((summary) => summary.model.name === mixedModel.name)!
          .recipes.map((recipe) => recipe.variant.id),
      ).toEqual([mixedModel.variants[1].id]);
      expect(queryHref(query)).toBe('/models');
    }
    expect(JSON.stringify(source)).toBe(original);
  });
  it('ignores removed technical-tag filters without changing the recipe results', () => {
    const query = parseQuery('?tag=moe&engine=sglang', baseline);
    const expected = { ...initialQuery, engine: 'sglang' };
    expect(query).toEqual(expected);
    expect(
      queryRecipes(baseline, query).all.map((recipe) => recipe.key),
    ).toEqual(queryRecipes(baseline, expected).all.map((recipe) => recipe.key));
    expect(queryHref(query)).toBe('/models?engine=sglang');
  });
  it('derives vendor facets from real recipes and normalizes hardware for shared vendor URLs', () => {
    expect(facets(baseline).vendor).toEqual(['ascend', 'nvidia']);
    expect(facets(baseline, 'ascend').hardware).toEqual(['Ascend-910B3']);
    const q = parseQuery(
      '?vendor=ascend&hardware=NVIDIA-H100-80GB-HBM3',
      baseline,
    );
    expect(q.hardware).toEqual([]);
    const recipes = queryRecipes(baseline, q);
    expect(recipes.total).toBe(1);
    expect(recipes.all[0].variant.requires.gpuProduct).toEqual([
      'Ascend-910B3',
    ]);
    expect(queryModels(baseline, q).total).toBe(1);
    expect(queryRecipes(baseline, { ...q, engine: 'sglang' }).total).toBe(0);
    expect(
      parseQuery(
        queryHref({ ...q, hardware: ['Ascend-910B3'] }).split('?')[1],
        baseline,
      ),
    ).toEqual({ ...q, hardware: ['Ascend-910B3'] });
    expect(parseQuery('?vendor=unavailable', baseline).vendor).toBe('');
  });
  it('recognizes chip vendor aliases and retains new source vendors without inventing supported hardware', () => {
    expect(hardwareVendor('NVIDIA-H100')).toBe('nvidia');
    expect(hardwareVendor('Ascend-910B3')).toBe('ascend');
    expect(hardwareVendor('BI-V100', 'iluvatarcorex')).toBe('iluvatar');
    expect(vendorLabel('iluvatar')).toBe('天数智芯');
    const variant = structuredClone(recipesOf(baseline)[0].variant);
    variant.requires = { gpuProduct: ['Future-X1'], vendor: 'future-vendor' };
    expect(variantVendors(variant)).toEqual(['future-vendor']);
    expect(vendorLabel('future-vendor')).toBe('future-vendor');
    variant.requires = { gpuProduct: ['Unknown-X1'] };
    expect(variantVendors(variant)).toEqual(['other']);
    variant.requires = { gpuProduct: [], gpus: 0 };
    expect(variantVendors(variant)).toEqual([]);
  });
  it('combines OR hardware selection with AND engine/family filters and stable URL round trips', () => {
    const query = {
      ...initialQuery,
      hardware: ['NVIDIA-H100-80GB-HBM3', 'NVIDIA-B300-SXM6-AC'],
      family: 'glm',
      engine: 'sglang',
    };
    const q = parseQuery(queryHref(query).split('?')[1], baseline);
    const rs = queryRecipes(baseline, q);
    expect(rs.total).toBe(6);
    expect(rs.all.map((r) => r.key).sort()).toEqual([
      'glm-5.3-flash/sglang-tp8-b300-baseline',
      'glm-5.3-flash/sglang-tp8-b300-optimized',
      'glm-5.3-flash/sglang-tp8-h100-baseline',
      'glm-5.3-flash/sglang-tp8-h100-optimized',
      'glm5.3/sglang-tp4-b300-optimized',
      'glm5.3/sglang-tp8-b300-baseline',
    ]);
    expect(
      rs.all.every(
        (r) => r.model.family === 'glm' && r.variant.engine === 'sglang',
      ),
    ).toBe(true);
    expect(q.hardware).toEqual(query.hardware);
  });
  it('matches actual image and hardware fields, deduplicates model view, preserves missing values last', () => {
    expect(
      queryRecipes(baseline, {
        ...initialQuery,
        q: 'vllm/vllm-openai',
      }).all.every((r) => r.variant.image?.repository === 'vllm/vllm-openai'),
    ).toBe(true);
    const models = queryModels(baseline, {
      ...initialQuery,
      view: 'models',
      hardware: ['NVIDIA-H100-80GB-HBM3'],
    });
    expect(new Set(models.all.map((r) => r.model.name)).size).toBe(
      models.total,
    );
    const all = queryRecipes(baseline, initialQuery).all;
    const firstMissing = all.findIndex((r) => r.quotedGain == null);
    expect(all.slice(firstMissing).every((r) => r.quotedGain == null)).toBe(
      true,
    );
    expect(all[0].quotedGain).toBe(195.3);
    expect(compare(all[0], all[0], 'improvement-desc')).toBe(0);
  });
  it('normalizes invalid parameters and keeps report selection out of list state', () => {
    const q = parseQuery(
      '?engine=nope&hardware=missing&page=-2&layout=bad&benchmark=mimo-v2.5%2Fx',
      baseline,
    );
    expect(q.engine).toBe('');
    expect(q.page).toBe(1);
    expect(q.layout).toBe('cards');
    expect(q).not.toHaveProperty('benchmark');
    expect(queryHref(q)).not.toContain('benchmark');
    expect(queryRecipes(baseline, { ...q, page: 999 }).page).toBe(6);
  });
  it('supports new source records without adding site routes and processes 5000 recipes', () => {
    const large: Catalog = {
      ...baseline,
      count: 1,
      models: [
        {
          ...baseline.models[0],
          name: 'capacity-test',
          variants: Array.from({ length: 5000 }, (_, i) => ({
            ...baseline.models[0].variants[0],
            id: `recipe-${i}`,
            path: `models/capacity-test/recipe-${i}.yaml`,
            history: `models/capacity-test/recipe-${i}.history.json`,
          })),
        },
      ],
    };
    expect(
      queryRecipes(parseCatalog(large), { ...initialQuery, q: 'recipe-4999' })
        .total,
    ).toBe(1);
  });
});
describe('model summaries and model queries', () => {
  it('uses the reported metric before an exact legacy report match', () => {
    const model = baseline.models.find((m) => m.name === 'kimi-k3')!;
    const result = model.tuning[0];
    expect(tuningMetric(model, result)).toBe('total_tps_normalized_8gpu');
    expect(
      tuningMetric(model, { ...result, metric: 'output_tpm_per_gpu' }),
    ).toBe('output_tpm_per_gpu');
    expect(tuningMetric({ ...model, name: 'other' }, result)).toBeUndefined();
    expect(
      tuningMetric(model, { ...result, report: 'other.html' }),
    ).toBeUndefined();
    expect(
      tuningMetric(model, { ...result, optimized: 'new@1.0.5' }),
    ).toBeUndefined();
  });
  it('defaults omitted recipes and baseline references without inventing measurements', () => {
    const model = baseline.models.find((m) => m.tuning.length)!;
    const withoutRecipes = { ...model, variants: undefined };
    expect(
      parseCatalog({ ...baseline, count: 1, models: [withoutRecipes] })
        .models[0].variants,
    ).toEqual([]);
    const withoutBaseline = { ...model.tuning[0], baseline: undefined };
    const parsed = parseCatalog({
      ...baseline,
      count: 1,
      models: [{ ...model, tuning: [withoutBaseline] }],
    });
    expect(summarizeModel(parsed.models[0]).best?.tuning.baseline).toBe('');
  });
  it('binds the best workload to its measured recipe and exact baseline', () => {
    const model = structuredClone(
      baseline.models.find((m) => m.name === 'gemma-4-26b-a4b-it')!,
    );
    const t = model.tuning[0];
    model.tuning = [
      {
        ...t,
        metric: 'total_tpm',
        uplift: 999,
        workloads: [{ name: 'long', uplift: 20 }],
      },
      {
        ...t,
        baseline: 'another-baseline@1.0.0',
        metric: 'ttft_ms@p90',
        workloads: [{ name: 'short', uplift: 30 }],
      },
      {
        ...t,
        optimized: t.optimized.split('@')[0] + '@0.0.1',
        workloads: [{ name: 'old', uplift: 1000 }],
      },
      {
        ...t,
        optimized: 'missing@1.0.0',
        workloads: [{ name: 'missing', uplift: 2000 }],
      },
    ];
    const summary = summarizeModel(model);
    expect(summary.recipes).toHaveLength(model.variants.length);
    expect(summary.best).toMatchObject({
      gain: 30,
      workload: 'short',
      tuning: {
        baseline: 'another-baseline@1.0.0',
        optimized: t.optimized,
        metric: 'ttft_ms@p90',
      },
      recipe: {
        tuning: [
          expect.objectContaining({ baseline: 'another-baseline@1.0.0' }),
          expect.anything(),
        ],
      },
    });
  });
  it('distinguishes missing gains from zero and negative measurements', () => {
    const model = structuredClone(
      baseline.models.find((m) => m.tuning.length)!,
    );
    const t = model.tuning[0];
    for (const gain of [0, -5]) {
      model.tuning = [{ ...t, workloads: [], uplift: gain }];
      expect(summarizeModel(model).best?.gain).toBe(gain);
    }
    model.tuning = [
      { baseline: t.baseline, optimized: t.optimized, workloads: [] },
    ];
    expect(summarizeModel(model).best).toBeNull();
    model.variants = [];
    expect(summarizeModel(model)).toMatchObject({ recipes: [], best: null });
  });
  it('distinguishes a whole-series search from a selected filter or a recipe search', () => {
    const model = (search: string) =>
      queryModels(baseline, parseQuery(search, baseline)).all.find(
        (entry) => entry.model.name === 'glm-5.3-flash',
      )!;
    expect(model('?q=glm-5.3-flash').filters).toBeUndefined();
    for (const facet of [
      'family=glm',
      'vendor=nvidia',
      'engine=sglang',
      'topology=single-node',
    ]) {
      const entry = model('?' + facet);
      expect(entry.filters).toBeDefined();
      expect(entry.recipes).toHaveLength(entry.totalRecipes);
    }
    const narrowed = model('?q=sglang-tp8-h100-optimized');
    expect(narrowed.filters?.q).toBe('sglang-tp8-h100-optimized');
    expect(narrowed.recipes).toHaveLength(1);
    expect(narrowed.best?.gain).toBe(5.4);
  });
  it('shows the measured recipe GPU total only when the topology gives a reliable count', () => {
    const variant = baseline.models[0].variants[0];
    const gpuProduct = ['NVIDIA-H100-80GB-HBM3', 'NVIDIA-B300-SXM6-AC'];
    const label = (topology: string, gpus?: number, nodes?: number) =>
      tuningHardwareText(
        { ...variant, requires: { gpuProduct, topology, gpus, nodes } },
        [gpuProduct[0]],
      );
    expect(label('single-node', 1)).toBe('H100 × 1');
    expect(label('lws', 8, 4)).toBe('H100 × 32');
    expect(label('pd', 1)).toBe('H100');
    expect(label('single-node')).toBe('H100');
  });
  it('uses only matching hardware and measurements, retaining the unfiltered total', () => {
    const models = queryModels(baseline, {
      ...initialQuery,
      q: 'glm-5.3-flash',
      hardware: ['NVIDIA-H100-80GB-HBM3'],
    });
    expect(models.total).toBe(1);
    const summary = models.all[0];
    expect(summary.recipes).toHaveLength(2);
    expect(summary.totalRecipes).toBe(4);
    expect(summary.products).toEqual(['NVIDIA-H100-80GB-HBM3']);
    expect(summary.hardwareTags).toMatchObject([
      { product: 'NVIDIA-B300-SXM6-AC', matched: false },
      { product: 'NVIDIA-H100-80GB-HBM3', matched: true },
    ]);
    expect(summary.best?.recipe.variant.id).toBe('sglang-tp8-h100-optimized');
    expect(summary.best?.gain).toBe(5.4);
    const sorted = queryModels(baseline, { ...initialQuery, view: 'models' });
    expect(sorted.all[0].best?.gain).toBe(195.3);
    const missing = sorted.all.findIndex((s) => !s.best);
    expect(sorted.all.slice(missing).every((s) => s.best == null)).toBe(true);
    expect(queryModels(baseline, { ...initialQuery, page: 999 }).page).toBe(3);
  });
  it('groups quantizations before pagination, with member-specific tuning and links', () => {
    const base = baseline.models.find((m) => m.name === 'glm-5.3-flash')!;
    const name = base.name + '-w8a8';
    const quantized = {
      ...base,
      name,
      displayName: 'GLM-5.3-Flash-W8A8',
      series: base.name,
      quantization: 'w8a8',
      variants: base.variants.map((v) => ({
        ...v,
        path: `models/${name}/${v.id}.yaml`,
        history: `models/${name}/${v.id}.history.json`,
        requires: {
          ...v.requires,
          gpuProduct: ['Ascend-910B4', 'Ascend-950DT'],
        },
      })),
      tuning: [
        { ...base.tuning[0], workloads: [{ name: 'long', uplift: 53.5 }] },
      ],
    };
    const catalog = parseCatalog({
      ...baseline,
      count: 2,
      models: [quantized, base],
    });
    const result = queryModels(catalog, initialQuery);
    expect(result.total).toBe(1);
    const summary = result.all[0];
    expect(summary.model.name).toBe(base.name);
    expect(summary.products).toHaveLength(4);
    expect(summary.recipes).toHaveLength(8);
    expect(new Set(summary.recipes.map((r) => r.key)).size).toBe(8);
    expect(summary.best?.gain).toBe(53.5);
    expect(detailHref(summary.best!.recipe, '')).toBe(
      `/recipe?model=${name}&id=sglang-tp8-h100-optimized`,
    );
    expect(modelHref(summary.best!.recipe.model)).toBe(
      `/model?id=${base.name}`,
    );
    expect(stats(catalog)).toMatchObject({
      models: 1,
      recipes: 8,
      optimizedPairs: 3,
      tunedModels: 1,
      optimizedCoverage: 100,
    });
    const match = queryModels(catalog, {
      ...initialQuery,
      hardware: ['Ascend-910B4'],
    }).all[0];
    expect(match).toMatchObject({
      products: ['Ascend-910B4'],
      totalRecipes: 8,
      model: { name: base.name },
    });
    expect(match.recipes).toHaveLength(4);
    expect(match.hardwareTags).toMatchObject([
      { product: 'Ascend-910B4', matched: true },
      { product: 'Ascend-950DT', matched: false },
      { product: 'NVIDIA-B300-SXM6-AC', matched: false },
      { product: 'NVIDIA-H100-80GB-HBM3', matched: false },
    ]);
    const vendor = queryModels(catalog, {
      ...initialQuery,
      vendor: 'ascend',
      engine: 'sglang',
    }).all[0];
    expect(vendor.hardwareTags).toMatchObject([
      { matched: true, filters: { vendor: 'ascend' } },
      { matched: true, filters: { vendor: 'ascend' } },
      { matched: false, filters: { vendor: '', engine: 'sglang' } },
      { matched: false, filters: { vendor: '', engine: 'sglang' } },
    ]);
    expect(
      queryModels(catalog, { ...initialQuery, q: 'w8a8' }).all[0].recipes,
    ).toHaveLength(4);
    delete catalog.models[0].series;
    expect(queryModels(catalog, initialQuery).total).toBe(2);
  });
  it('retains models without recipes when no recipe-specific filter is active', () => {
    const model = {
      ...baseline.models[0],
      name: 'empty-model',
      displayName: undefined,
      description: undefined,
      tuning: [],
      variants: [],
    };
    const catalog = { ...baseline, count: 1, models: [model] };
    expect(
      queryModels(catalog, { ...initialQuery, q: 'empty-model' }).all[0],
    ).toMatchObject({
      model: { name: 'empty-model' },
      recipes: [],
      best: null,
    });
    expect(
      queryModels(catalog, { ...initialQuery, engine: 'sglang' }).total,
    ).toBe(0);
    expect(
      queryModels(catalog, { ...initialQuery, q: 'unmatched' }).total,
    ).toBe(0);
  });
});
describe('configuration integrity and history ownership', () => {
  it('checks downloaded bytes before showing or copying a configuration', async () => {
    const r = recipesOf(baseline).find(
        (r) => r.key === 'mimo-v2.5/sglang-tp8-h100-optimized',
      )!,
      text = readFileSync('tests/fixtures/catalog/mimo.yaml', 'utf8');
    expect('sha256:' + createHash('sha256').update(text).digest('hex')).toBe(
      r.variant.digest,
    );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(text)));
    await expect(loadYaml(r.variant)).resolves.toBe(text);
    expect(fetch).toHaveBeenCalledWith(
      `https://modelsphere.tech/model-catalog/raw/${r.variant.commit}/${r.variant.path}`,
      expect.anything(),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(text + '\n')),
    );
    await expect(loadYaml(r.variant)).rejects.toThrow('校验值');
  });
  it('checks a historical UTF-8 recipe against its own digest without Web Crypto', async () => {
    const { variant } = recipesOf(baseline)[0];
    const text = '# 推理配置\nreplicas: 2\n';
    const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
    const commit = 'a'.repeat(40);
    vi.stubGlobal('crypto', {});
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response(text))
        .mockResolvedValueOnce(new Response(text + '\n')),
    );
    await expect(loadYaml(variant, undefined, commit, digest)).resolves.toBe(
      text,
    );
    await expect(loadYaml(variant, undefined, commit, digest)).rejects.toThrow(
      '校验值',
    );
  });
  it('propagates native digest failures instead of trying another verifier', async () => {
    const { variant } = recipesOf(baseline)[0];
    const text = 'replicas: 2\n';
    const digest = 'sha256:' + createHash('sha256').update(text).digest('hex');
    const error = new Error('Native digest failed');
    vi.stubGlobal('crypto', {
      subtle: { digest: vi.fn().mockRejectedValue(error) },
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(text)));
    await expect(loadYaml({ ...variant, digest })).rejects.toBe(error);
  });
  it('trims newer revisions and rejects histories belonging to a different model', async () => {
    const r = recipesOf(baseline)[0],
      revision = {
        version: r.variant.version,
        digest: r.variant.digest,
        subject: 'fixture',
        commit: r.variant.commit,
      };
    const h = {
      model: r.model.name,
      id: r.variant.id,
      path: r.variant.path,
      revisions: [
        { ...revision, digest: 'sha256:' + 'a'.repeat(64) },
        revision,
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify(h))),
    );
    expect((await loadHistory(r)).revisions).toHaveLength(1);
    expect(fetch).toHaveBeenCalledWith(
      `https://modelsphere.tech/model-catalog/${r.variant.history}`,
      expect.anything(),
    );
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ ...h, model: 'different-model' })),
        ),
    );
    await expect(loadHistory(r)).rejects.toThrow('不属于');
  });
});

describe('unified recipe navigation', () => {
  const recipe = recipesOf(baseline).find(
    (r) => r.key === 'mimo-v2.5/sglang-tp8-h100-optimized',
  )!;
  it('keeps the report snapshot separate from the original list query', () => {
    const returnTo =
      '/models?q=mimo&layout=table&page=2&hardware=NVIDIA-H100-80GB-HBM3';
    const url = new URL(
      reportHref(recipe, baseline.commit, returnTo),
      'https://site.test',
    );
    expect(url.pathname).toBe('/recipe');
    expect(url.searchParams.get('tab')).toBe('performance');
    expect(url.searchParams.get('model')).toBe(recipe.model.name);
    expect(url.searchParams.get('id')).toBe(recipe.variant.id);
    expect(url.searchParams.has('dataVersion')).toBe(false);
    expect(url.searchParams.has('returnTo')).toBe(false);
    expect(url.searchParams.has('benchmark')).toBe(false);
  });
  it('only restores catalog queries and removes legacy report selection', () => {
    expect(catalogReturnTo('/models?q=mimo&benchmark=old#benchmark')).toBe(
      '/models?q=mimo',
    );
    for (const value of [
      null,
      '',
      'https://evil.test/models',
      '//evil.test/models',
      '/models/report',
      '/models-extra',
      '/models\\evil',
      '/models?x=\n',
    ])
      expect(catalogReturnTo(value)).toBe('/models');
  });
  it('redirects old catalog report links while preserving their list context', () => {
    const url = new URL(
      legacyCatalogReportHref(
        '?q=mimo&page=2&benchmark=mimo-v2.5%2Fsglang-tp8-h100-optimized&dataVersion=' +
          baseline.commit,
      )!,
      'https://site.test',
    );
    expect(url.pathname).toBe('/recipe');
    expect(url.searchParams.get('tab')).toBe('performance');
    expect(url.searchParams.get('id')).toBe(recipe.variant.id);
    expect(url.searchParams.get('returnTo')).toBe(
      '/models?q=mimo&page=2&dataVersion=' + baseline.commit,
    );
    expect(legacyCatalogReportHref('?q=mimo')).toBeNull();
    const missing = new URL(
      legacyCatalogReportHref('?benchmark=unknown')!,
      'https://site.test',
    );
    expect(missing.searchParams.get('model')).toBe('unknown');
    expect(missing.searchParams.get('id')).toBe('');
  });
  it('redirects legacy recipe report anchors while retaining the selected configuration version', () => {
    const search =
      '?modelId=mimo-v2.5&recipeId=sglang-tp8-h100-optimized&version=1.0.0&dataVersion=' +
      baseline.commit;
    const url = new URL(
      legacyRecipeReportHref(search, '#benchmark')!,
      'https://site.test',
    );
    expect(url.pathname).toBe('/recipe');
    expect(url.searchParams.get('tab')).toBe('performance');
    expect(url.searchParams.get('dataVersion')).toBe(baseline.commit);
    expect(url.searchParams.get('version')).toBe('1.0.0');
    expect(legacyRecipeReportHref(search, '')).toBeNull();
  });
  it('round trips tabs without losing recipe, configuration or catalog context', () => {
    const params = new URLSearchParams({
      modelId: recipe.model.name,
      recipeId: recipe.variant.id,
      version: '1.0.0',
      dataVersion: baseline.commit,
      returnTo: '/models?q=mimo&layout=table&page=2',
    });
    for (const tab of ['deployment', 'performance'] as const) {
      const url = new URL(
        recipeTabHref(params.toString(), tab),
        'https://site.test',
      );
      expect(recipeTab(url.searchParams.get('tab'))).toBe(tab);
      expect(url.searchParams.get('model')).toBe(recipe.model.name);
      expect(url.searchParams.get('id')).toBe(recipe.variant.id);
      expect(url.searchParams.has('modelId')).toBe(false);
      expect(url.searchParams.has('recipeId')).toBe(false);
      for (const key of ['version', 'dataVersion', 'returnTo'])
        expect(url.searchParams.get(key)).toBe(params.get(key));
    }
    expect(recipeTab('unknown')).toBe('deployment');
    expect(recipeTab('history')).toBe('deployment');
    expect(recipeTab(null)).toBe('deployment');
    const unsafe = new URL(
      recipeTabHref('?returnTo=https://evil.test', 'performance'),
      'https://site.test',
    );
    expect(unsafe.searchParams.get('returnTo')).toBe('/models');
  });
});
