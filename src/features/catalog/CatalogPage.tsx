import { translateCopy } from '@site/src/lib/translate-copy';
import { translate } from '@docusaurus/Translate';
import { useSitePath } from '@site/src/lib/use-site-path';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Layout from '@theme/Layout';
import Link from '@docusaurus/Link';
import CatalogLink from './CatalogLink';
import useIsBrowser from '@docusaurus/useIsBrowser';
import useIsomorphicLayoutEffect from '@docusaurus/useIsomorphicLayoutEffect';
import { useHistory, useLocation } from '@docusaurus/router';
import {
  config,
  detailHref,
  hardwareText,
  loadYaml,
  modelHref,
  recipesOf,
  seriesId,
  reportUrl,
} from './data';
import {
  activeCatalog,
  facets,
  initialQuery,
  parseQuery,
  queryHref,
  queryRecipes,
  queryModels,
  type Query,
} from './query';
import { Icon, RecipeCard, SourceState, Stats } from './components';
import { useCatalog } from './useCatalog';
import {
  legacyCatalogReportHref,
  modelRoute,
  modelNavigationState,
  reportHref,
} from './routes';
import CatalogSort from './CatalogSort';
import FamilyFilter from './FamilyFilter';
import RecipeFilters from './RecipeFilters';
import ModelCard, {
  ModelHardware,
  ModelRecipeList,
  ModelTuning,
  RecipeCount,
} from './ModelCard';
import styles from './styles.module.css';

export default function CatalogPage() {
  const { siteHref, localHref } = useSitePath();
  const browser = useIsBrowser(),
    location = useLocation(),
    history = useHistory();
  const version = browser
    ? (new URLSearchParams(location.search).get('dataVersion') ?? '')
    : '';
  const state = useCatalog(version),
    c = useMemo(() => activeCatalog(state.catalog), [state.catalog]);
  const q = useMemo(
    () => (browser ? parseQuery(location.search, c) : initialQuery),
    [browser, location.search, c],
  );
  const f = useMemo(() => facets(c, q.vendor), [c, q.vendor]),
    recipeResult = useMemo(() => queryRecipes(c, q), [c, q]),
    modelResult = useMemo(
      () => queryModels(c, q, recipeResult.all),
      [c, q, recipeResult],
    );
  const result = q.view === 'models' ? modelResult : recipeResult;
  const all = useMemo(() => recipesOf(c), [c]);
  const familyOptions = useMemo(() => {
    const entries =
      q.view === 'models'
        ? c.models.map((model) => ({
            family: model.family,
            id: seriesId(model),
          }))
        : all.map((recipe) => ({
            family: recipe.model.family,
            id: recipe.key,
          }));
    return ['', ...f.family].map((family) => ({
      family,
      count: new Set(
        entries
          .filter((entry) => !family || entry.family === family)
          .map((entry) => entry.id),
      ).size,
    }));
  }, [all, c.models, f.family, q.view]);
  const returnTo = localHref(location.pathname) + location.search;
  const legacyReport = browser
    ? legacyCatalogReportHref(location.search)
    : null;
  useEffect(() => {
    if (legacyReport)
      history.replace(
        siteHref(legacyReport),
        modelNavigationState(version, returnTo),
      );
  }, [history, legacyReport, siteHref, version, returnTo]);
  const [draft, setDraft] = useState(''),
    search = useRef<HTMLInputElement>(null),
    filters = useRef<HTMLFormElement>(null),
    paginationHref = useRef<string | null>(null),
    composing = useRef(false);
  useEffect(() => setDraft(q.q), [q.q]);
  useIsomorphicLayoutEffect(() => {
    const href = paginationHref.current;
    paginationHref.current = null;
    if (
      !href ||
      href !== location.pathname + location.search + location.hash ||
      !filters.current
    )
      return;
    filters.current.focus({ preventScroll: true });
    const headerBottom =
      document.querySelector('.site-header')?.getBoundingClientRect().bottom ??
      0;
    window.scrollTo({
      top: Math.max(
        0,
        window.scrollY +
          filters.current.getBoundingClientRect().top -
          headerBottom -
          16,
      ),
      behavior: 'instant',
    });
  }, [location.pathname, location.search, location.hash]);
  useEffect(() => {
    if (!browser) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (
        e.key === '/' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.isComposing &&
        !composing.current &&
        !t.closest(
          'input,textarea,select,[role="combobox"],[role="listbox"],[contenteditable="true"],dialog[open]',
        )
      ) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [browser]);
  function update(patch: Partial<Query>, page = false) {
    const next = { ...q, ...patch, ...(page ? {} : { page: 1 }) };
    const href = siteHref(queryHref(next) + location.hash);
    if (href !== location.pathname + location.search + location.hash) {
      paginationHref.current = page ? href : null;
      history.push(href);
    }
  }
  const items = browser ? recipeResult.items : recipeResult.all;
  const modelItems = browser ? modelResult.items : modelResult.all;
  return (
    <Layout
      title={translate({ id: 'site.34b3cac2a496', message: '模型与调优' })}
      description={translate({
        id: 'site.d4db040011ae',
        message: '浏览 ModelSphere 模型部署配方、硬件要求与源性能报告。',
      })}
    >
      <main
        id="main-content"
        className={`${styles.page} ${styles.catalog}`}
        data-catalog-enhanced={browser}
        data-catalog-status={state.status}
      >
        <div className={styles.container}>
          <div className={styles.topbar}>
            <nav
              aria-label={translate({
                id: 'site.6770d01e7d15',
                message: '面包屑',
              })}
            >
              <Link to="/">
                {translate({ id: 'site.203c08e0d44a', message: '首页' })}
              </Link>
              <span>/</span>
              <span>
                {translate({
                  id: 'site.5246cfab3d47',
                  message: '模型与调优',
                })}
              </span>
            </nav>
            <SourceState {...state} />
          </div>
          <header className={styles.hero}>
            <span className={styles.eyebrow}>
              <Icon name="tune" />
              MODEL DEPLOYMENT RECIPES
            </span>
            <h1>
              {translate({ id: 'site.34b3cac2a496', message: '模型与调优' })}
              <span>
                {translate({
                  id: 'site.cf8de3c1a445',
                  message: '模型部署配方与调优报告',
                })}
              </span>
            </h1>
            <p>
              {translate({
                id: 'site.50d4088626c4',
                message:
                  '查阅模型的推理引擎、容器镜像、启动参数、GPU 硬件要求与基线 / 调优报告。',
              })}
            </p>
          </header>
          <Stats catalog={c} returnTo={returnTo} />
          {state.unavailable ? (
            <p className={styles.notice} role="alert">
              {state.status === 'loading'
                ? translate({
                    id: 'site.f77b18ff38e7',
                    message: '正在读取指定目录版本…',
                  })
                : state.error}{' '}
              <Link to="/models">
                {translate({
                  id: 'site.b7e877f61317',
                  message: '打开当前目录',
                })}
              </Link>
            </p>
          ) : (
            <>
              <form
                ref={filters}
                tabIndex={-1}
                className={styles.toolbar}
                role="search"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!composing.current) update({ q: draft });
                }}
              >
                <div className={styles.search}>
                  <Icon name="search" />
                  <span className="sr-only">
                    {translate({
                      id: 'site.2cd026674d25',
                      message: '搜索模型与调优',
                    })}
                  </span>
                  <input
                    ref={search}
                    aria-label={translate({
                      id: 'site.2cd026674d25',
                      message: '搜索模型与调优',
                    })}
                    value={draft}
                    placeholder={translate({
                      id: 'site.6e086a60c3f6',
                      message: '搜索部署配方、模型名称、容器镜像、硬件型号…',
                    })}
                    onCompositionStart={() => {
                      composing.current = true;
                    }}
                    onCompositionEnd={() => {
                      composing.current = false;
                    }}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        (e.nativeEvent.isComposing || composing.current)
                      )
                        e.preventDefault();
                    }}
                  />
                  <kbd aria-hidden="true">/</kbd>
                  <button type="submit">
                    {translate({ id: 'site.ecfbffc6fb77', message: '搜索 ' })}
                    <Icon name="arrow" />
                  </button>
                </div>
                <div className={styles.controls}>
                  <div
                    className={styles.hardware}
                    role="group"
                    aria-label={translate({
                      id: 'site.372a79bbe944',
                      message: '内容视图',
                    })}
                  >
                    <span className={styles.filterLabel}>
                      {translate({ id: 'catalog.viewLabel', message: '视角' })}
                    </span>
                    <div
                      className={`${styles.viewButtons} ${styles.perspective}`}
                    >
                      <button
                        type="button"
                        aria-pressed={q.view === 'models'}
                        onClick={() => update({ view: 'models' })}
                      >
                        <Icon name="box" />
                        {translate({
                          id: 'site.bb15403ee7c7',
                          message: '模型',
                        })}
                      </button>
                      <button
                        type="button"
                        aria-pressed={q.view === 'recipes'}
                        onClick={() => update({ view: 'recipes' })}
                      >
                        <Icon name="code" />
                        {translate({
                          id: 'site.c4d6c65764e8',
                          message: '配方',
                        })}
                      </button>
                    </div>
                  </div>
                  <div className={styles.tools}>
                    <span role="status">
                      {translate({ id: 'site.2428420e407f', message: '共 ' })}
                      <strong>{result.total}</strong>{' '}
                      {translate({ id: 'site.7aaf96ad52e0', message: ' 个' })}
                      {q.view === 'recipes'
                        ? translate({
                            id: 'site.f25ff1efa238',
                            message: '配方',
                          })
                        : translate({
                            id: 'catalog.modelCountLabel',
                            message: '模型',
                          })}
                    </span>
                    <span className={styles.select}>
                      <CatalogSort
                        value={q.sort}
                        onValueChange={(value) => update({ sort: value })}
                        context={q.view === 'models' ? 'models' : 'recipes'}
                      />
                    </span>
                    <div className={styles.viewButtons}>
                      <button
                        type="button"
                        aria-label={translate({
                          id: 'site.7904ff565aaa',
                          message: '卡片视图',
                        })}
                        aria-pressed={q.layout === 'cards'}
                        onClick={() => update({ layout: 'cards' })}
                      >
                        <Icon name="grid" />
                      </button>
                      <button
                        type="button"
                        aria-label={translate({
                          id: 'site.a3de52de404b',
                          message: '表格视图',
                        })}
                        aria-pressed={q.layout === 'table'}
                        onClick={() => update({ layout: 'table' })}
                      >
                        <Icon name="table" />
                      </button>
                    </div>
                  </div>
                </div>
                <RecipeFilters
                  query={q}
                  options={f}
                  recipes={all}
                  update={update}
                  onReset={() => {
                    setDraft('');
                    update({
                      ...initialQuery,
                      view: q.view,
                      layout: q.layout,
                      dataVersion: q.dataVersion,
                    });
                  }}
                >
                  <FamilyFilter
                    value={q.family}
                    onChange={(family) => update({ family })}
                    options={familyOptions}
                  />
                </RecipeFilters>
              </form>
              <noscript>
                <p className={styles.notice}>
                  {translate({
                    id: 'site.5d82123dfc9f',
                    message: '当前为构建时基线目录，版本 ',
                  })}
                  {c.commit}
                  {translate({
                    id: 'site.016d83ff8349',
                    message:
                      '。搜索、筛选、分页与实时详情需要 JavaScript；可通过来源链接阅读原始资料。',
                  })}
                </p>
              </noscript>
              {!result.total ? (
                <div className={styles.empty}>
                  <h2>
                    {translate({
                      id: 'site.04069b9f5e16',
                      message: '未找到匹配内容',
                    })}
                  </h2>
                  <p>
                    {translate({
                      id: 'site.df3a5ea67d00',
                      message: '保留了当前筛选条件，可修改关键词或重置筛选。',
                    })}
                  </p>
                </div>
              ) : q.layout === 'table' && q.view === 'models' ? (
                <div className={styles.tableScroll}>
                  <table className={styles.modelTable}>
                    <caption>
                      {translate({
                        id: 'site.34b3cac2a496',
                        message: '模型与调优',
                      })}
                    </caption>
                    <thead>
                      <tr>
                        <th>
                          {translate({
                            id: 'site.c98e118e0a43',
                            message: '模型',
                          })}
                        </th>
                        <th>
                          {translate({
                            id: 'site.996fc25f11e3',
                            message: '调优对照',
                          })}
                        </th>
                        <th>
                          {modelItems.some((entry) => entry.filters)
                            ? translate({
                                id: 'catalog.matchingRecipes',
                                message: '匹配配方',
                              })
                            : translate({
                                id: 'site.c5591decc296',
                                message: '可用配方',
                              })}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {modelItems.map((summary) => (
                        <tr
                          key={seriesId(summary.model)}
                          data-model-id={seriesId(summary.model)}
                        >
                          <th>
                            <CatalogLink
                              to={modelRoute(
                                seriesId(summary.model),
                                '',
                                summary.filters,
                              )}
                              version={c.commit}
                              returnTo={returnTo}
                            >
                              {summary.model.displayName || summary.model.name}
                            </CatalogLink>
                            <ModelHardware
                              summary={summary}
                              version={c.commit}
                              returnTo={returnTo}
                            />
                          </th>
                          <td>
                            <ModelTuning
                              summary={summary}
                              version={c.commit}
                              returnTo={returnTo}
                            />
                          </td>
                          <td>
                            <details className={styles.recipeDisclosure}>
                              <summary>
                                <RecipeCount summary={summary} />
                              </summary>
                              <ModelRecipeList
                                summary={summary}
                                version={c.commit}
                                returnTo={returnTo}
                              />
                            </details>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : q.layout === 'table' ? (
                <div className={styles.tableScroll}>
                  <table>
                    <caption>
                      {translate({
                        id: 'site.ae941df6611c',
                        message: '模型部署目录',
                      })}
                    </caption>
                    <thead>
                      <tr>
                        <th>
                          {translate({
                            id: 'site.c98e118e0a43',
                            message: '模型',
                          })}
                        </th>
                        <th>
                          {translate({
                            id: 'site.4580d14d5c54',
                            message: '配方 / 引擎',
                          })}
                        </th>
                        <th>
                          {translate({
                            id: 'site.a0e5308a1627',
                            message: '硬件',
                          })}
                        </th>
                        <th>
                          {translate({
                            id: 'site.d8e84eb82b24',
                            message: '最佳负载提升',
                          })}
                        </th>
                        <th>
                          {translate({
                            id: 'site.4fd2e35fdb77',
                            message: '配方详情',
                          })}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((r) => (
                        <tr key={r.key}>
                          <th>
                            <CatalogLink
                              to={modelHref(r.model, c.commit, returnTo)}
                              version={c.commit}
                              returnTo={returnTo}
                            >
                              {r.model.displayName ?? r.model.name}
                            </CatalogLink>
                          </th>
                          <td>
                            <CatalogLink
                              to={detailHref(r, c.commit, undefined, returnTo)}
                              version={c.commit}
                              returnTo={returnTo}
                            >
                              {r.variant.id}
                            </CatalogLink>
                            <br />
                            {r.variant.engine}
                          </td>
                          <td>{translateCopy(hardwareText(r.variant))}</td>
                          <td>
                            {r.quotedGain != null && reportUrl(r) ? (
                              <CatalogLink
                                to={reportHref(r, c.commit, returnTo)}
                                version={c.commit}
                                returnTo={returnTo}
                                aria-label={translate(
                                  {
                                    id: 'site.50123e2643ec',
                                    message: '查看 {v0} 性能对照',
                                  },
                                  { v0: r.variant.id },
                                )}
                              >
                                {`${r.quotedGain >= 0 ? '+' : ''}${r.quotedGain.toFixed(1)}%`}
                              </CatalogLink>
                            ) : r.quotedGain == null ? (
                              translate({
                                id: 'site.756762e293f2',
                                message: '未提供',
                              })
                            ) : (
                              `${r.quotedGain >= 0 ? '+' : ''}${r.quotedGain.toFixed(1)}%`
                            )}
                            <small>{r.workload}</small>
                          </td>
                          <td>
                            <CatalogLink
                              to={detailHref(r, c.commit, undefined, returnTo)}
                              version={c.commit}
                              returnTo={returnTo}
                            >
                              {translate({
                                id: 'site.ad28b6a65be6',
                                message: '查看配方详情',
                              })}
                            </CatalogLink>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <section
                  className={styles.grid}
                  aria-label={
                    q.view === 'recipes'
                      ? translate({
                          id: 'site.8be3a0d72f4d',
                          message: '部署配方',
                        })
                      : translate({
                          id: 'site.ea4bf042d1bc',
                          message: '模型列表',
                        })
                  }
                >
                  {q.view === 'models'
                    ? modelItems.map((summary) => (
                        <ModelCard
                          key={seriesId(summary.model)}
                          summary={summary}
                          version={c.commit}
                          returnTo={returnTo}
                        />
                      ))
                    : items.map((r) => (
                        <RecipeCard
                          key={r.key}
                          r={r}
                          version={c.commit}
                          returnTo={returnTo}
                          copy={() => loadYaml(r.variant)}
                        />
                      ))}
                </section>
              )}
              {browser && result.total > 0 && (
                <nav
                  className={styles.pagination}
                  aria-label={translate({
                    id: 'site.aa64e4bdf879',
                    message: '目录分页',
                  })}
                >
                  <button
                    disabled={result.page <= 1}
                    onClick={() => update({ page: result.page - 1 }, true)}
                  >
                    {translate({ id: 'site.c9b9ae7a6144', message: '上一页' })}
                  </button>
                  <span>
                    {translate({ id: 'site.9552fe3bd366', message: '第 ' })}
                    {result.page} / {result.pages}{' '}
                    {translate({ id: 'site.85ca81cf6abd', message: ' 页' })}
                  </span>
                  <button
                    disabled={result.page >= result.pages}
                    onClick={() => update({ page: result.page + 1 }, true)}
                  >
                    {translate({ id: 'site.8a8542f69648', message: '下一页' })}
                  </button>
                </nav>
              )}
            </>
          )}
          <footer className={styles.catalogFoot}>
            <a
              href={`${config.repository}/commit/${c.commit}`}
              target="_blank"
              rel="noreferrer"
            >
              {translate({ id: 'site.1ce41e26b4c9', message: '目录版本 ' })}
              {c.commit.slice(0, 7)} ↗
            </a>
          </footer>
        </div>
      </main>
    </Layout>
  );
}
