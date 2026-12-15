import { translate } from '@docusaurus/Translate';
import React, { useEffect, useId, useRef, useState } from 'react';
import CatalogLink from './CatalogLink';
import styles from './styles.module.css';

export function measurementText(workload: string | null, optimized: string) {
  const load = workload
    ? `${workload} tokens`
    : translate({ id: 'site.26e392942cda', message: '负载未提供' });
  const version =
    optimized.split('@')[1] ||
    translate({ id: 'site.756762e293f2', message: '未提供' });
  return (
    load +
    translate({ id: 'site.54130614ce4a', message: ' · 测于 v' }) +
    version
  );
}

export default function CardSummary({
  kind,
  text,
  to,
  version,
  returnTo,
}: {
  kind: 'description' | 'measurement';
  text: string;
  to?: string;
  version: string;
  returnTo?: string;
}) {
  const id = useId();
  const root = useRef<HTMLParagraphElement>(null);
  const content = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);
  const [trigger, setTrigger] = useState<'hover' | 'focus' | null>(null);
  const [placement, setPlacement] = useState<'above' | 'below' | null>(null);

  useEffect(() => {
    const measure = () => {
      const node = content.current;
      setTruncated(!!node && node.scrollHeight > node.clientHeight);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root.current!);
    document.fonts.addEventListener('loadingdone', measure);
    measure();
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
    };
  }, [text]);

  useEffect(() => {
    if (!trigger || !truncated) return;
    const show = () => {
      const box = root.current!.getBoundingClientRect();
      setPlacement(
        box.top > window.innerHeight - box.bottom ? 'above' : 'below',
      );
    };
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTrigger(null);
    };
    const timer =
      trigger === 'hover' ? window.setTimeout(show, 300) : undefined;
    if (trigger === 'focus') show();
    document.addEventListener('keydown', dismiss);
    return () => {
      document.removeEventListener('keydown', dismiss);
      window.clearTimeout(timer);
      setPlacement(null);
    };
  }, [text, truncated, trigger]);

  const summary = (
    <span
      ref={content}
      className={styles.summaryText}
      tabIndex={truncated && !to ? 0 : undefined}
      aria-describedby={!to && placement ? id : undefined}
    >
      {text}
    </span>
  );
  return (
    <p
      ref={root}
      className={`${styles[kind]} ${styles.cardSummary}`}
      data-card-summary={kind}
      onMouseEnter={() => setTrigger('hover')}
      onMouseLeave={() => setTrigger(null)}
      onFocus={() => setTrigger('focus')}
      onBlur={() => setTrigger(null)}
    >
      {/* Truncated text sits above the stretched card action and keeps its destination. */}
      {truncated && to ? (
        <CatalogLink
          className={styles.summaryLink}
          to={to}
          version={version}
          returnTo={returnTo}
          aria-describedby={placement ? id : undefined}
        >
          {summary}
        </CatalogLink>
      ) : (
        summary
      )}
      {placement && truncated && (
        <span
          id={id}
          role="tooltip"
          data-placement={placement}
          className={`${styles.copyTooltip} ${styles.summaryTooltip}`}
        >
          {text}
        </span>
      )}
    </p>
  );
}
