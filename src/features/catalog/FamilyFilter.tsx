import { translate } from '@docusaurus/Translate';
import useIsomorphicLayoutEffect from '@docusaurus/useIsomorphicLayoutEffect';
import React, { useId, useRef, useState } from 'react';
import { Icon } from './components';
import styles from './styles.module.css';

export default function FamilyFilter({
  options,
  value,
  onChange,
}: {
  options: { family: string; count: number }[];
  value: string;
  onChange: (family: string) => void;
}) {
  const id = useId();
  const choices = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [visible, setVisible] = useState(() => new Set([value]));
  const overflow = visible.size < options.length;
  const label = translate({ id: 'catalog.familyFilter', message: '模型家族' });

  useIsomorphicLayoutEffect(() => {
    const group = choices.current!;
    const more = toggle.current!;
    const buttons = Array.from(group.querySelectorAll('button'));
    // Keep every chip measurable, even when it is outside the collapsed row.
    const measure = () => {
      const gap = parseFloat(getComputedStyle(group).columnGap);
      const width = group.parentElement!.getBoundingClientRect().width;
      const sizes = buttons.map(
        (button) => button.getBoundingClientRect().width + gap,
      );
      const fits = sizes.reduce((sum, size) => sum + size, -gap) <= width;
      let remaining =
        width - (fits ? 0 : more.getBoundingClientRect().width + gap) + gap;
      const next = new Set<string>();
      // Reserve room for the active family, keeping the original display order.
      const selected = buttons.findIndex((button) => button.value === value);
      if (selected >= 0) {
        next.add(value);
        remaining -= sizes[selected];
      }
      for (const [index, button] of buttons.entries()) {
        if (index === selected) continue;
        if (!fits && sizes[index] > remaining) break;
        next.add(button.value);
        remaining -= sizes[index];
      }
      setVisible(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(group.parentElement!);
    observer.observe(more);
    buttons.forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, [value, options]);

  return (
    <div className={styles.familyRow} role="group" aria-label={label}>
      <span className={styles.filterLabel}>{label}</span>
      <div className={styles.familyContent}>
        <div
          className={`${styles.hardware} ${styles.familyOptions}`}
          ref={choices}
          id={id}
        >
          {options.map(({ family, count }) => (
            <button
              key={family}
              value={family}
              type="button"
              aria-pressed={value === family}
              className={
                !expanded && !visible.has(family) ? styles.offRow : undefined
              }
              onClick={() => onChange(family === value ? '' : family)}
            >
              <span>
                {family ||
                  translate({ id: 'catalog.allFamilies', message: '全部家族' })}
              </span>
              <small>{count}</small>
            </button>
          ))}
        </div>
        <button
          ref={toggle}
          className={
            overflow
              ? styles.familyToggle
              : `${styles.familyToggle} ${styles.offRow}`
          }
          type="button"
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? translate({ id: 'catalog.collapseFamilies', message: '收起' })
            : translate({ id: 'catalog.expandFamilies', message: '展开' })}
          <Icon name="chevron" />
        </button>
      </div>
    </div>
  );
}
