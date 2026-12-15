import { translate } from '@docusaurus/Translate';
import React, { useId, useState } from 'react';
import CatalogLink from './CatalogLink';
import { CardActionLink, CardIconLink } from './components';
import CardSummary, { measurementText } from './CardSummary';
import {
  detailHref,
  hardwareLabel,
  seriesId,
  reportUrl,
  role,
  tuningMetric,
  tuningHardwareText,
} from './data';
import type { ModelResult } from './query';
import { modelRoute, reportHref } from './routes';
import styles from './styles.module.css';
import GainMeter from './GainMeter';
import { metricLabel } from './metricLabel';

interface Props {
  summary: ModelResult;
  version: string;
  returnTo?: string;
}

export function RecipeCount({ summary }: Pick<Props, 'summary'>) {
  const filtered = Boolean(summary.filters);
  return (
    <span className={styles.modelCount}>
      <span>
        {filtered
          ? translate({ id: 'catalog.matchingRecipes', message: '匹配配方' })
          : translate({ id: 'site.c5591decc296', message: '可用配方' })}
      </span>{' '}
      <strong>{summary.recipes.length}</strong>
      {filtered && <span> / {summary.totalRecipes}</span>}
    </span>
  );
}

export function ModelHardware({
  summary,
  version,
  returnTo,
  showRecipeCount = false,
}: Props & { showRecipeCount?: boolean }) {
  const tooltipId = useId();
  const [hint, setHint] = useState<string | null>(null);
  return (
    <div className={styles.modelHardware}>
      <div className={styles.modelCounts}>
        <span className={styles.modelCount}>
          <span>
            {translate({ id: 'catalog.hardwareTypes', message: '适配硬件' })}
          </span>{' '}
          <strong>{summary.hardwareTags.length}</strong>
        </span>
        {showRecipeCount && <RecipeCount summary={summary} />}
      </div>
      <div className={styles.hardwareTags}>
        {summary.hardwareTags.map(({ product, matched, filters }) => (
          <span
            key={product}
            className={styles.hardwareTag}
            onMouseEnter={() => setHint(product)}
            onMouseLeave={() => setHint(null)}
          >
            <CatalogLink
              to={modelRoute(seriesId(summary.model), '', {
                ...filters,
                hardware: product,
              })}
              version={version}
              returnTo={returnTo}
              data-hardware-match={matched}
              aria-describedby={hint === product ? tooltipId : undefined}
              onFocus={() => setHint(product)}
              onBlur={() => setHint(null)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setHint(null);
              }}
            >
              {hardwareLabel(product)}
            </CatalogLink>
            {hint === product && (
              <span
                id={tooltipId}
                role="tooltip"
                className={styles.copyTooltip}
              >
                {translate({
                  id: 'catalog.viewHardwareRecipes',
                  message: '查看对应配方',
                })}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

export function ModelTuning({
  summary,
  version,
  returnTo,
  cardHref,
}: Props & { cardHref?: string }) {
  const best = summary.best;
  const bestHref =
    best &&
    detailHref(
      best.recipe,
      version,
      best.tuning.optimized.split('@')[1],
      returnTo,
    );
  const metric = best && tuningMetric(best.recipe.model, best.tuning);
  return (
    <div className={styles.modelTuning}>
      <div className={styles.gain}>
        <div className={styles.modelTuningTitle}>
          <h3>
            {summary.filters
              ? translate({
                  id: 'catalog.matchingGain',
                  message: '匹配配方最佳提升',
                })
              : translate({
                  id: 'catalog.bestTuningGain',
                  message: '调优最佳提升',
                })}
          </h3>
          {bestHref && (
            <CardIconLink
              to={bestHref}
              version={version}
              returnTo={returnTo}
              label={translate({
                id: 'catalog.viewBestRecipe',
                message: '查看该配方详情',
              })}
            />
          )}
        </div>
        <GainMeter
          value={best?.gain ?? null}
          version={version}
          returnTo={returnTo}
          label={
            best && (
              <span
                className={styles.modelMetric}
                title={best.tuning.metric || undefined}
              >
                {metric
                  ? metricLabel(metric)
                  : translate({
                      id: 'catalog.metric.missing',
                      message: '指标未提供',
                    })}
              </span>
            )
          }
          valueHref={
            best && reportUrl(best.recipe, best.tuning)
              ? reportHref(best.recipe, version, returnTo, best.tuning.report)
              : undefined
          }
          valueLabel={
            best
              ? translate(
                  { id: 'site.50123e2643ec', message: '查看 {v0} 性能对照' },
                  { v0: best.recipe.variant.id },
                )
              : undefined
          }
        />
        {best && bestHref && (
          <>
            <div className={styles.bestRecipe}>
              <strong>
                {[
                  best.recipe.variant.engine,
                  best.recipe.model.quantization?.toUpperCase(),
                  tuningHardwareText(best.recipe.variant, summary.products),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </strong>
              <CatalogLink to={bestHref} version={version} returnTo={returnTo}>
                {best.recipe.variant.id}
              </CatalogLink>
            </div>
            <CardSummary
              kind="measurement"
              text={measurementText(best.workload, best.tuning.optimized)}
              to={cardHref}
              version={version}
              returnTo={returnTo}
            />
          </>
        )}
      </div>
    </div>
  );
}

export function ModelRecipeList({ summary, version, returnTo }: Props) {
  return summary.recipes.length ? (
    <ul className={styles.modelRecipeList}>
      {summary.recipes.map((r) => (
        <li key={r.key}>
          <CatalogLink
            to={detailHref(r, version, undefined, returnTo)}
            version={version}
            returnTo={returnTo}
          >
            {r.model.name !== summary.model.name && (
              <small>{r.model.displayName || r.model.name} · </small>
            )}
            {r.variant.id}
          </CatalogLink>
          <span>
            {role(r) === 'optimized'
              ? translate({ id: 'site.c805b06152c6', message: '已调优' })
              : role(r) === 'baseline'
                ? translate({ id: 'site.a7ac587ab52d', message: '基线' })
                : translate({ id: 'site.8be3a0d72f4d', message: '部署配方' })}
          </span>
        </li>
      ))}
    </ul>
  ) : (
    <p className={styles.measurement}>
      {translate({ id: 'site.ea677bf1a4fc', message: '暂无配方' })}
    </p>
  );
}

export default function ModelCard(props: Props) {
  const { summary, version, returnTo } = props;
  const { model } = summary;
  const href = modelRoute(seriesId(model), '', summary.filters);
  return (
    <article
      className={`${styles.recipeCard} ${styles.modelCard}`}
      data-model-id={seriesId(model)}
    >
      <div className={styles.cardBody}>
        <div className={styles.cardHeading}>
          <div>
            <p className={styles.kicker}>
              {model.family ||
                translate({ id: 'site.c98e118e0a43', message: '模型' })}
            </p>
            <h2>
              <CatalogLink
                to={href}
                version={version}
                returnTo={returnTo}
                title={model.displayName || model.name}
              >
                {model.displayName || model.name}
              </CatalogLink>
            </h2>
          </div>
        </div>
        <ModelHardware {...props} showRecipeCount />
        <ModelTuning {...props} cardHref={href} />
      </div>
      <div className={styles.cardFooter}>
        <CardActionLink
          to={href}
          version={version}
          returnTo={returnTo}
          label={
            summary.filters
              ? translate({
                  id: 'catalog.viewMatchingRecipes',
                  message: '查看匹配配方',
                })
              : translate({
                  id: 'catalog.viewModelRecipes',
                  message: '查看该模型所有配方',
                })
          }
        />
      </div>
    </article>
  );
}
