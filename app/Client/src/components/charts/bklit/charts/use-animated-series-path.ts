'use client';

import { animate, useReducedMotion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LINE_LOADING_PULSE_EASE } from './line-loading-timing.js';
import {
  computeSeriesPathPoints,
  interpolateSeriesPathPoints,
  type SeriesPathPoint,
  seriesPathFromPoints,
  seriesPathTransitionSignature,
} from './series-path-utils.js';

import type { CurveFactory } from 'd3-shape';

export interface UseAnimatedSeriesPathOptions {
  renderData: Record<string, unknown>[];
  xAccessor: (datum: Record<string, unknown>) => Date;
  xScale: (value: Date) => number | undefined;
  yScale: (value: number) => number | undefined;
  dataKey: string;
  curve: CurveFactory;
  chartPhase: string;
  durationMs: number;
  innerWidth: number;
  enabled: boolean;
}

export function useAnimatedSeriesPath({
  renderData,
  xAccessor,
  xScale,
  yScale,
  dataKey,
  curve,
  chartPhase,
  durationMs,
  innerWidth,
  enabled,
}: UseAnimatedSeriesPathOptions) {
  const reducedMotion = useReducedMotion();
  const [animatedPoints, setAnimatedPoints] = useState<SeriesPathPoint[] | null>(null);
  const displayedPointsRef = useRef<SeriesPathPoint[] | null>(null);
  const animatingRef = useRef(false);

  const xScaleDomain = useMemo(() => {
    const scaleWithDomain = xScale as { domain?: () => [Date, Date] };
    return scaleWithDomain.domain?.() ?? [new Date(0), new Date(0)];
  }, [xScale]);

  const transitionSignature = useMemo(
    () =>
      seriesPathTransitionSignature({
        renderData,
        xAccessor,
        dataKey,
        innerWidth,
        xDomainMin: xScaleDomain[0]?.getTime?.() ?? 0,
        xDomainMax: xScaleDomain[1]?.getTime?.() ?? 0,
      }),
    [renderData, xAccessor, dataKey, innerWidth, xScaleDomain],
  );

  const targetPoints = useMemo(
    () => computeSeriesPathPoints(renderData, xAccessor, xScale, yScale, dataKey),
    [renderData, xAccessor, xScale, yScale, dataKey],
  );

  const prevTransitionSignatureRef = useRef(transitionSignature);

  // What a running tween reads each frame. Kept out of the tween's effect: the
  // y-domain tweens alongside it, so the scales change every frame, and an
  // effect that depended on them stopped the path tween on its first frame and
  // never started another (its signature had not changed), leaving the line
  // frozen where the old scale put the new values — usually off the chart.
  const latestRef = useRef({ renderData, xAccessor, xScale, yScale, dataKey, targetPoints });
  latestRef.current = { renderData, xAccessor, xScale, yScale, dataKey, targetPoints };

  useEffect(() => {
    if (!animatingRef.current) {
      displayedPointsRef.current = targetPoints;
    }
  }, [targetPoints]);

  useEffect(() => {
    const shouldAnimate =
      enabled &&
      !reducedMotion &&
      chartPhase === 'ready' &&
      durationMs > 0 &&
      renderData.length > 0;

    if (!shouldAnimate) {
      animatingRef.current = false;
      setAnimatedPoints(null);
      displayedPointsRef.current = latestRef.current.targetPoints;
      prevTransitionSignatureRef.current = transitionSignature;
      return;
    }

    if (prevTransitionSignatureRef.current === transitionSignature) {
      return;
    }
    prevTransitionSignatureRef.current = transitionSignature;

    const fromPoints = displayedPointsRef.current ?? latestRef.current.targetPoints;
    if (fromPoints.length === 0) {
      displayedPointsRef.current = latestRef.current.targetPoints;
      return;
    }

    animatingRef.current = true;
    const fromSnapshot = fromPoints;

    const control = animate(0, 1, {
      duration: durationMs / 1000,
      ease: [...LINE_LOADING_PULSE_EASE],
      onUpdate: (progress) => {
        const latest = latestRef.current;
        const currentTarget = computeSeriesPathPoints(
          latest.renderData,
          latest.xAccessor,
          latest.xScale,
          latest.yScale,
          latest.dataKey,
        );
        const next = interpolateSeriesPathPoints(fromSnapshot, currentTarget, progress);
        displayedPointsRef.current = next;
        setAnimatedPoints(next);
      },
      onComplete: () => {
        animatingRef.current = false;
        displayedPointsRef.current = latestRef.current.targetPoints;
        setAnimatedPoints(null);
      },
    });

    return () => {
      control.stop();
      animatingRef.current = false;
      // A tween cut short hands back to the line as it now is, rather than
      // leaving the last frame it drew on screen.
      setAnimatedPoints(null);
    };
  }, [transitionSignature, chartPhase, durationMs, enabled, reducedMotion]);

  const activePoints = animatedPoints ?? targetPoints;
  const pathD = useMemo(() => seriesPathFromPoints(activePoints, curve), [activePoints, curve]);

  return {
    pathD,
    isPathAnimating: animatedPoints != null,
  };
}
