const TRAVEL_TIME_MS = 9000;
const STOP_TIME_MS = 550;

// Replay one pass of the calculated route, with time proportional to distance.
export function buildPatrolSimulation(paths) {
  if (!paths.length || paths.some(path => !path?.length)) return null;
  const legs = paths.map(path => {
    const segments = [];
    let length = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const distance = Math.hypot(dx, dy);
      if (distance === 0) continue;
      segments.push({ a, dx, dy, start: length, end: length + distance, yawRad: Math.atan2(dy, dx) });
      length += distance;
    }
    return { origin: path[0], segments, length };
  });
  const totalLength = legs.reduce((sum, leg) => sum + leg.length, 0);
  let elapsed = 0;
  for (const [index, leg] of legs.entries()) {
    leg.startMs = elapsed;
    leg.travelMs = totalLength ? TRAVEL_TIME_MS * leg.length / totalLength : 0;
    leg.arriveMs = elapsed + leg.travelMs;
    leg.endMs = leg.arriveMs + (index < legs.length - 1 ? STOP_TIME_MS : 0);
    elapsed = leg.endMs;
  }
  return { legs, durationMs: elapsed };
}

export function samplePatrolSimulation(plan, elapsedMs, reducedMotion = false) {
  const firstPending = plan.legs.findIndex(leg => elapsedMs < leg.endMs);
  const index = firstPending < 0 ? plan.legs.length - 1 : firstPending;
  const leg = plan.legs[index];
  const arrived = elapsedMs >= leg.arriveMs;
  const progress = arrived ? 1 : reducedMotion ? 0 : (elapsedMs - leg.startMs) / leg.travelMs;
  const distance = progress * leg.length;
  const segment = leg.segments.find(part => distance < part.end) ?? leg.segments.at(-1);
  const fraction = segment ? (distance - segment.start) / (segment.end - segment.start) : 0;
  const [x, y] = segment?.a ?? leg.origin;
  return {
    legIndex: index,
    progress,
    visited: index + (arrived ? 2 : 1),
    arrived,
    pose: { xM: x + (segment?.dx ?? 0) * fraction, yM: y + (segment?.dy ?? 0) * fraction, yawRad: segment?.yawRad ?? 0 },
  };
}
