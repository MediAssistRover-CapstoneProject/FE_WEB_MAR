const frameInset = 4;
const gap = 4;
// Orbit projection produces fractional CSS pixels, including at exact geometric tangencies.
const tolerance = 1e-7;
const priority = { label: 0, room: 1, charger: 2, endpoint: 3 };

const isPin = item => item.kind === 'endpoint' || item.kind === 'charger';
const pinRadius = item => Number.isFinite(item.radius) ? Math.max(0, item.radius) : 5;
const clamp = (value, low, high) => Math.max(low, Math.min(value, high));

// The map editor and the destination catalogue can name the same physical room differently.
function nameKey(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^(?:diem (?:den|dich) )?(?:phong )?/, '');
}

function coversPin(box, pin) {
  const dx = pin.x - clamp(pin.x, box.left, box.right);
  const dy = pin.y - clamp(pin.y, box.top, box.bottom);
  return dx * dx + dy * dy < (pin.radius + gap - tolerance) ** 2;
}

function intersects(a, b) {
  return a.left < b.right + gap - tolerance && b.left < a.right + gap - tolerance
    && a.top < b.bottom + gap - tolerance && b.top < a.bottom + gap - tolerance;
}

function placements(label, pins) {
  const { x, y, width, height } = label;
  let above = gap, below = gap, left = gap, right = gap;
  let maxDistance = Math.max(22, pinRadius(label) + gap);
  for (const pin of pins) {
    const reach = pin.radius + gap;
    if (Math.abs(x - pin.x) > reach || Math.abs(y - pin.y) > reach) continue;
    if (Math.hypot(x - pin.x, y - pin.y) <= pin.radius + tolerance) maxDistance = Math.max(maxDistance, reach);
    above = Math.max(above, y - pin.y + reach);
    below = Math.max(below, pin.y - y + reach);
    left = Math.max(left, x - pin.x + reach);
    right = Math.max(right, pin.x - x + reach);
  }
  const centerX = x - width / 2, centerY = y - height / 2;
  const abovePin = [centerX, y - above - height], belowPin = [centerX, y + below];
  const options = label.kind === 'charger' ? [belowPin, abovePin] : [abovePin, belowPin];
  options.push([x + right, centerY], [x - left - width, centerY]);
  if (!isPin(label)) options.unshift([centerX, centerY]);
  return { options, maxDistance };
}

/** Positions measured label boxes in viewport CSS pixels. Hidden labels are omitted. */
export function layoutMapLabels(labels, width, height, reservedPins = []) {
  const visible = new Map();
  if (!(width > frameInset * 2 && height > frameInset * 2)) return visible;
  const pins = [...reservedPins, ...labels.filter(isPin)]
    .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
    .map(p => ({ x: p.x, y: p.y, radius: pinRadius(p) }));
  const ordered = labels.filter(label => label.text?.trim() && label.id != null
    && label.x >= 0 && label.x <= width && label.y >= 0 && label.y <= height
    && label.width > 0 && label.width <= width - 2 * frameInset
    && label.height > 0 && label.height <= height - 2 * frameInset)
    .sort((a, b) => priority[a.kind] - priority[b.kind]);
  const boxes = [];
  const names = new Map();
  for (const label of ordered) {
    const key = nameKey(label.text), sameName = names.get(key) || [];
    // A destination and its room may have slightly different anchors. Preserve other rooms of the same name.
    const alreadyNamed = sameName.some(other => {
      if (label.kind === 'endpoint' && other.kind === 'room' && label.endpointId && label.endpointId === other.endpointId) return true;
      return Math.hypot(label.x - other.x, label.y - other.y) <= (label.kind === other.kind ? 2 : 22);
    });
    if (alreadyNamed) continue;
    const { options, maxDistance } = placements(label, pins);
    for (const [x, y] of options) {
      const left = clamp(x, frameInset, width - frameInset - label.width);
      const top = clamp(y, frameInset, height - frameInset - label.height);
      const box = { left, top, right: left + label.width, bottom: top + label.height };
      const dx = label.x - clamp(label.x, left, box.right), dy = label.y - clamp(label.y, top, box.bottom);
      if (Math.hypot(dx, dy) > maxDistance + tolerance) continue;
      if (pins.some(pin => coversPin(box, pin)) || boxes.some(other => intersects(box, other))) continue;
      visible.set(label.id, { left, top });
      boxes.push(box);
      sameName.push(label);
      names.set(key, sameName);
      break;
    }
  }
  return visible;
}
