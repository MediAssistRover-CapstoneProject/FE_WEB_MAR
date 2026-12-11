import { useEffect, useMemo, useState } from 'react';
import { buildPatrolSimulation, samplePatrolSimulation } from './patrolSimulation.js';

export function usePatrolSimulation(routeId, paths) {
  const plan = useMemo(() => routeId && paths ? buildPatrolSimulation(paths) : null, [routeId, paths]);
  const [playback, setPlayback] = useState(null);
  const run = plan && playback?.plan === plan ? playback : null;
  const phase = run?.phase ?? 'ready';

  useEffect(() => {
    if (phase !== 'running') return undefined;
    let frame, previous;
    const advance = timestamp => {
      // Returning from a background tab should resume from the position on screen.
      const delta = previous === undefined ? 0 : Math.min(timestamp - previous, 100);
      previous = timestamp;
      if (delta > 0) setPlayback(current => {
        if (current?.plan !== plan || current.phase !== 'running') return current;
        const elapsed = Math.min(current.elapsed + delta, plan.durationMs);
        return { ...current, elapsed, phase: elapsed === plan.durationMs ? 'complete' : 'running' };
      });
      frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [phase, plan]);

  const toggle = () => {
    if (!plan) return;
    if (phase === 'running') setPlayback({ ...run, phase: 'paused' });
    else if (phase === 'paused') setPlayback({ ...run, phase: 'running' });
    else setPlayback({
      plan, elapsed: 0, phase: plan.durationMs > 0 ? 'running' : 'complete',
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
  };
  return {
    ready: Boolean(plan), phase, toggle, reset: () => setPlayback(null),
    frame: run ? samplePatrolSimulation(plan, run.elapsed, run.reducedMotion) : null,
  };
}
