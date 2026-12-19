'use client';

import type { ReactNode } from 'react';
import { cn } from '../../lib/utils.js';
import { intFmt } from '../chart-formatters.js';
import utility from '../../utilities.module.css';

export interface TooltipRow {
  color: string;
  label: string;
  value: string | number;
}

export interface TooltipContentProps {
  title?: string;
  rows: TooltipRow[];
  /** Optional additional content (e.g., markers) */
  children?: ReactNode;
}

export interface TooltipHeaderProps {
  children: ReactNode;
  className?: string;
}

/**
 * Popover-style header row: medium-weight label separated from the body by a
 * full-width border. Use it at the top of custom `ChartTooltip` `content`.
 */
export function TooltipHeader({ children, className }: TooltipHeaderProps) {
  return (
    <div
      className={cn(
        utility['border-b'],
        utility['px-3_5'],
        utility['py-2_5'],
        utility['text-left'],
        utility['font-medium'],
        utility['text-chart-tooltip-foreground'],
        utility['text-sm'],
        className,
      )}
    >
      {children}
    </div>
  );
}

TooltipHeader.displayName = 'TooltipHeader';

export function TooltipContent({ title, rows, children }: TooltipContentProps) {
  const hasBody = rows.length > 0 || Boolean(children);
  return (
    <div>
      {title && <TooltipHeader>{title}</TooltipHeader>}
      {hasBody && (
        <div className={cn(utility['px-3_5'], utility['py-3'])}>
          {rows.length > 0 && (
            <div className={utility['space-y-2']}>
              {rows.map((row) => (
                <div
                  className={cn(
                    utility.flex,
                    utility['items-center'],
                    utility['justify-between'],
                    utility['gap-6'],
                  )}
                  key={`${row.label}-${row.color}`}
                >
                  <div
                    className={cn(
                      utility.flex,
                      utility['min-w-0'],
                      utility['items-center'],
                      utility['gap-2'],
                    )}
                  >
                    <span
                      className={cn(
                        utility['size-2'],
                        utility['shrink-0'],
                        utility['rounded-full'],
                      )}
                      style={{ backgroundColor: row.color }}
                    />
                    <span
                      className={cn(
                        utility.truncate,
                        utility['text-chart-tooltip-muted'],
                        utility['text-sm'],
                      )}
                    >
                      {row.label}
                    </span>
                  </div>
                  <span
                    className={cn(
                      utility['text-right'],
                      utility['font-medium'],
                      utility['text-chart-tooltip-foreground'],
                      utility['text-sm'],
                      utility['tabular-nums'],
                    )}
                  >
                    {typeof row.value === 'number' ? intFmt(row.value) : row.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {children && (
            <div className={cn(utility['transition-opacity'], rows.length > 0 && utility['mt-2'])}>
              {children}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

TooltipContent.displayName = 'TooltipContent';

export default TooltipContent;
