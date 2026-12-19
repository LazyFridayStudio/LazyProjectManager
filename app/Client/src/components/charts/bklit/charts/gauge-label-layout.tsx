'use client';

import type { ReactNode } from 'react';
import { cn } from '../lib/utils.js';
import {
  chartCenterContainerClassName,
  chartCenterLabelClassName,
  chartCenterValueClassName,
} from './chart-center-typography.js';
import {
  ChartStatFlow,
  type ChartStatFlowFormat,
  defaultChartStatFlowFormat,
} from './chart-stat-flow.js';
import utility from '../utilities.module.css';

export type GaugeLabelPlacement = 'top' | 'bottom' | 'left' | 'right';
export type GaugeLabelAlign = 'start' | 'center' | 'end';

export interface GaugeLabelShellProps {
  centerValue: number;
  defaultLabel?: string;
  prefix?: string;
  suffix?: string;
  formatOptions?: ChartStatFlowFormat;
  align?: GaugeLabelAlign;
  className?: string;
}

const labelAlignClass: Record<GaugeLabelAlign, string> = {
  start: cn(utility['items-start'], utility['text-left']),
  center: cn(utility['items-center'], utility['text-center']),
  end: cn(utility['items-end'], utility['text-right']),
};

export function GaugeLabelShell({
  centerValue,
  defaultLabel = 'Total',
  prefix,
  suffix,
  formatOptions = defaultChartStatFlowFormat,
  align = 'center',
  className,
}: GaugeLabelShellProps) {
  return (
    <div
      className={cn(
        chartCenterContainerClassName,
        utility.flex,
        utility['min-w-0'],
        utility['flex-col'],
        labelAlignClass[align],
        className,
      )}
    >
      <ChartStatFlow
        formatOptions={formatOptions}
        label={defaultLabel}
        labelClassName={cn(chartCenterLabelClassName)}
        prefix={prefix}
        suffix={suffix}
        value={centerValue}
        valueClassName={cn(chartCenterValueClassName)}
      />
    </div>
  );
}

const crossAxisSelf: Record<GaugeLabelAlign, string> = {
  start: cn(utility['self-start']),
  center: cn(utility['self-center']),
  end: cn(utility['self-end']),
};

const crossAxisAlign: Record<GaugeLabelAlign, string> = {
  start: cn(utility['items-start']),
  center: cn(utility['items-center']),
  end: cn(utility['items-end']),
};

const inlineAxisAlign: Record<GaugeLabelAlign, string> = {
  start: cn(utility['justify-start']),
  center: cn(utility['justify-center']),
  end: cn(utility['justify-end']),
};

export function GaugeLabelLayout({
  placement,
  align,
  label,
  children,
  className,
}: {
  placement: GaugeLabelPlacement;
  align: GaugeLabelAlign;
  label: ReactNode | null;
  children: ReactNode;
  className?: string;
}) {
  if (!label) {
    return <div className={cn(utility['w-full'], utility['min-w-0'], className)}>{children}</div>;
  }

  if (placement === 'top') {
    return (
      <div
        className={cn(
          utility.flex,
          utility['w-full'],
          utility['min-w-0'],
          utility['flex-col'],
          utility['gap-3'],
          crossAxisAlign[align],
          className,
        )}
      >
        <div className={crossAxisSelf[align]}>{label}</div>
        <div className={cn(utility['w-full'], utility['min-w-0'])}>{children}</div>
      </div>
    );
  }

  if (placement === 'bottom') {
    return (
      <div
        className={cn(
          utility.flex,
          utility['w-full'],
          utility['min-w-0'],
          utility['flex-col'],
          utility['gap-3'],
          crossAxisAlign[align],
          className,
        )}
      >
        <div className={cn(utility['w-full'], utility['min-w-0'])}>{children}</div>
        <div className={crossAxisSelf[align]}>{label}</div>
      </div>
    );
  }

  if (placement === 'left') {
    return (
      <div
        className={cn(
          utility.flex,
          utility['w-full'],
          utility['min-w-0'],
          utility['items-center'],
          utility['gap-4'],
          inlineAxisAlign[align],
          className,
        )}
      >
        <div className={utility['shrink-0']}>{label}</div>
        <div className={cn(utility['min-w-0'], utility['flex-1'])}>{children}</div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        utility.flex,
        utility['w-full'],
        utility['min-w-0'],
        utility['items-center'],
        utility['gap-4'],
        inlineAxisAlign[align],
        className,
      )}
    >
      <div className={cn(utility['min-w-0'], utility['flex-1'])}>{children}</div>
      <div className={utility['shrink-0']}>{label}</div>
    </div>
  );
}
