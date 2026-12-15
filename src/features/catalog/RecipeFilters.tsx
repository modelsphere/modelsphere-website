import { translate } from '@docusaurus/Translate';
import { translateCopy } from '@site/src/lib/translate-copy';
import React from 'react';
import { matchesRecipe, initialQuery, type Query, type facets } from './query';
import { hardwareLabel, seriesId, type Recipe } from './data';
import CatalogSelect from './CatalogSelect';
import { variantVendors, vendorLabel } from './hardware';
import styles from './styles.module.css';

function moreFilterOptions(engines: string[]) {
  return [
    {
      key: 'engine' as const,
      label: translate({ id: 'catalog.engineFilter', message: '推理引擎' }),
      options: [
        {
          value: '',
          label: translate({
            id: 'site.0ebae330da89',
            message: '全部推理引擎',
          }),
        },
        ...engines.map((engine) => ({
          value: engine,
          label: engine,
        })),
      ],
    },
    {
      key: 'role' as const,
      label: translate({ id: 'catalog.recipeName', message: '配方' }),
      options: [
        {
          value: '',
          label: translate({
            id: 'catalog.allRecipes',
            message: '全部配方',
          }),
        },
        {
          value: 'optimized',
          label: translate({
            id: 'site.0100b669ea31',
            message: '有调优记录',
          }),
        },
        {
          value: 'baseline',
          label: translate({
            id: 'site.a7ac587ab52d',
            message: '基线',
          }),
        },
        {
          value: 'default',
          label: translate({
            id: 'site.bb88a59baf57',
            message: '默认配方',
          }),
        },
        {
          value: 'recipe',
          label: translate({
            id: 'site.ed34d7702f8e',
            message: '其他部署配方',
          }),
        },
      ],
    },
    {
      key: 'topology' as const,
      label: translate({ id: 'site.527ecfca8fad', message: '部署拓扑' }),
      options: [
        {
          value: '',
          label: translate({
            id: 'site.40dcb54875ac',
            message: '全部拓扑',
          }),
        },
        {
          value: 'single-node',
          label: translate({
            id: 'site.f8c3f7bee9ee',
            message: '单节点',
          }),
        },
        {
          value: 'lws',
          label: translate({
            id: 'site.c5807fa6fafa',
            message: '多节点 LWS',
          }),
        },
        {
          value: 'pd',
          label: translate({
            id: 'site.a0dc79c85d61',
            message: 'Prefill / Decode 分离',
          }),
        },
      ],
    },
  ];
}

function ActiveFilter({
  label,
  value,
  remove,
}: {
  label: string;
  value: string;
  remove: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.activeFilter}
      aria-label={translate(
        { id: 'catalog.removeFilter', message: '移除筛选 {label} {value}' },
        { label, value },
      )}
      onClick={(event) => {
        // Removing a chip inside the disclosure must not expand it.
        event.preventDefault();
        event.currentTarget.closest('summary')?.focus({ preventScroll: true });
        remove();
      }}
    >
      {label} <strong>{value}</strong>
    </button>
  );
}

interface Props {
  query: Query;
  recipes: Recipe[];
  options: ReturnType<typeof facets>;
  update: (patch: Partial<Query>) => void;
  onReset: () => void;
  detail?: boolean;
  children?: React.ReactNode;
}

export default function RecipeFilters({
  query: q,
  recipes,
  options: f,
  update,
  onReset,
  detail = false,
  children,
}: Props) {
  // Count recipes before applying the hardware choice so other GPUs stay selectable.
  const base = { ...q, vendor: '', hardware: [] };
  const all = detail ? recipes.filter((r) => matchesRecipe(r, base)) : recipes;
  const count = (rows: Recipe[]) =>
    !detail && q.view === 'models'
      ? new Set(rows.map((r) => seriesId(r.model))).size
      : rows.length;
  const vendorRecipes = all.filter(
    (r) => !q.vendor || variantVendors(r.variant).includes(q.vendor),
  );
  const showVendors = !detail || f.vendor.length > 1 || !!q.vendor;
  const showHardware = !detail || f.hardware.length > 0;
  const moreFilters = moreFilterOptions(f.engine)
    .map((filter) => {
      if (!detail || filter.key === 'engine') return filter;
      const { key } = filter;
      const options = filter.options.filter(
        ({ value }) =>
          !value ||
          value === q[key] ||
          recipes.some((recipe) =>
            matchesRecipe(recipe, { ...initialQuery, [key]: value }),
          ),
      );
      return { ...filter, options };
    })
    .filter(({ key, options }) => !detail || q[key] || options.length > 2);
  const inherited = detail && (q.q || q.family);
  const showReset = !!(
    inherited ||
    q.vendor ||
    q.hardware.length ||
    q.engine ||
    q.role ||
    q.topology
  );
  if (
    detail &&
    !showVendors &&
    !showHardware &&
    !moreFilters.length &&
    !showReset
  )
    return null;
  const controls = (
    <>
      {inherited && (
        <div className={styles.appliedFilters}>
          {q.q && (
            <ActiveFilter
              label={translate({
                id: 'site.ecfbffc6fb77',
                message: '搜索 ',
              }).trim()}
              value={q.q}
              remove={() => update({ q: '' })}
            />
          )}
          {q.family && (
            <ActiveFilter
              label={translate({
                id: 'catalog.familyFilter',
                message: '模型家族',
              })}
              value={q.family}
              remove={() => update({ family: '' })}
            />
          )}
        </div>
      )}
      {(showVendors || showHardware || children) && (
        <div className={styles.hardwareFilters}>
          {showVendors && (
            <div
              className={styles.hardware}
              role="group"
              aria-label={translate({
                id: 'catalog.vendorFilter',
                message: '硬件厂商',
              })}
            >
              <span className={styles.filterLabel}>
                {translate({ id: 'catalog.vendor', message: '厂商' })}
              </span>
              <button
                type="button"
                aria-pressed={!q.vendor}
                onClick={() => update({ vendor: '' })}
              >
                {translate({
                  id: 'catalog.allVendors',
                  message: '全部厂商',
                })}
                <small>{count(all)}</small>
              </button>
              {f.vendor.map((vendor) => (
                <button
                  key={vendor}
                  type="button"
                  aria-pressed={q.vendor === vendor}
                  onClick={() =>
                    update(
                      q.vendor === vendor
                        ? { vendor: '' }
                        : { vendor, hardware: [] },
                    )
                  }
                >
                  {translateCopy(vendorLabel(vendor))}
                  <small>
                    {count(
                      all.filter((r) =>
                        variantVendors(r.variant).includes(vendor),
                      ),
                    )}
                  </small>
                </button>
              ))}
            </div>
          )}
          {showHardware && (
            <div
              className={styles.hardware}
              role="group"
              aria-label={translate({
                id: 'catalog.hardwareFilter',
                message: '硬件型号',
              })}
            >
              <span className={styles.filterLabel}>
                {translate({
                  id: 'catalog.hardwareModel',
                  message: '型号',
                })}
              </span>
              <button
                type="button"
                aria-pressed={!q.hardware.length}
                onClick={() => update({ hardware: [] })}
              >
                {translate({
                  id: 'site.a8b9eb42893a',
                  message: '全部硬件 ',
                })}
                <small>{count(vendorRecipes)}</small>
              </button>
              {f.hardware.map((x) => (
                <label
                  key={x}
                  className={q.hardware.includes(x) ? styles.checked : ''}
                >
                  <input
                    type="checkbox"
                    checked={q.hardware.includes(x)}
                    onChange={(event) =>
                      update({
                        hardware: event.currentTarget.checked
                          ? [...q.hardware, x]
                          : q.hardware.filter((v) => v !== x),
                      })
                    }
                  />
                  <span>{hardwareLabel(x)}</span>
                  <small>
                    {count(
                      vendorRecipes.filter((r) =>
                        r.variant.requires.gpuProduct.includes(x),
                      ),
                    )}
                  </small>
                </label>
              ))}
            </div>
          )}
          {children}
        </div>
      )}
      {(moreFilters.length > 0 || showReset) && (
        <div className={styles.additionalFilters}>
          {moreFilters.length > 0 && (
            <details className={styles.more}>
              <summary>
                <span className={styles.moreLabel}>
                  {translate({
                    id: 'site.6724ef3be3e4',
                    message: '更多筛选',
                  })}
                </span>
                {moreFilters.map(({ key, label, options }) => {
                  const selected =
                    q[key] && options.find((option) => option.value === q[key]);
                  return (
                    selected && (
                      <ActiveFilter
                        key={key}
                        label={label}
                        value={selected.label}
                        remove={() => update({ [key]: '' })}
                      />
                    )
                  );
                })}
              </summary>
              <div>
                {moreFilters.map(({ key, label, options }) => (
                  <label className={styles.moreSelect} key={key}>
                    <span>{label}</span>
                    <CatalogSelect
                      label={label}
                      active={Boolean(q[key])}
                      value={q[key]}
                      onValueChange={(value) => update({ [key]: value })}
                      options={options}
                    />
                  </label>
                ))}
              </div>
            </details>
          )}
          <button type="button" className={styles.reset} onClick={onReset}>
            {translate({
              id: 'site.13a431e59b65',
              message: '重置筛选',
            })}
          </button>
        </div>
      )}
    </>
  );
  return detail ? (
    <div className={styles.catalog}>
      <div className={styles.toolbar}>{controls}</div>
    </div>
  ) : (
    controls
  );
}
