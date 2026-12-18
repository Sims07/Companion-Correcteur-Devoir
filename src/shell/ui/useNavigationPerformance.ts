import { useEffect } from 'react';

const MEASURE = 'companion:navigation-post-commit-frame';

/** Local User Timing sample, bounded to the last completed navigation. It
 * measures the effect-to-next-frame delay, not click-to-paint. No route or
 * student identifiers are sent or stored in the measurement. */
export function useNavigationPerformance(route: string): void {
  useEffect(() => {
    if (typeof requestAnimationFrame !== 'function' || typeof performance?.measure !== 'function') return;
    const start = performance.now();
    const frame = requestAnimationFrame(() => {
      performance.clearMeasures(MEASURE);
      performance.measure(MEASURE, { start, end: performance.now() });
    });
    return () => cancelAnimationFrame(frame);
  }, [route]);
}
