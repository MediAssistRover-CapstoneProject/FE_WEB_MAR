import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Accessibility, Bone, Check, ConciergeBell, DoorOpen, HeartPulse, Pill, ScanLine, Stethoscope, Syringe, Toilet, Waves } from 'lucide-react';
import { roomLabelPosition, svgPoint } from '../../../features/facility/mapPresentation.js';
import { contentBounds, toView } from '../../../features/facility/mapPresentationView.js';
import useMapImageAlignment from '../../../features/facility/useMapImageAlignment.js';
import { timeLabel } from '../../../features/operations/staffShifts.js';
import { fitRoomName, shiftRoomTitle } from '../../../features/operations/shiftRoomLabels.js';
import MapPresentationCanvas from '../mapStudio/MapPresentationCanvas.jsx';

const symbols = [
  [/sos/i, HeartPulse, '#d73860'], [/chỉnh hình/i, Bone, '#007d95'], [/thuốc/i, Pill, '#2563d5'],
  [/tiêm/i, Syringe, '#c6396f'], [/trị liệu/i, Accessibility, '#7451c6'], [/khám/i, Stethoscope, '#1269bc'],
  [/lễ tân|tiếp đón/i, ConciergeBell, '#1574ae'], [/vệ sinh|^wc$/i, Toilet, '#536883'],
  [/siêu âm/i, Waves, '#008276'], [/x[ -]?quang/i, ScanLine, '#96571c'],
];

export function RoomSymbol({ room, name = shiftRoomTitle(room), ...props }) {
  const title = room.roomType === 'SOS' ? 'SOS' : name;
  const [, Icon = DoorOpen, color] = symbols.find(([pattern]) => pattern.test(title)) || [];
  return <Icon aria-hidden="true" style={{ '--symbol': color }} {...props} />;
}

let ruler;
function measureWord(word) {
  if (!ruler) {
    ruler = document.createElement('canvas').getContext('2d');
    ruler.font = '600 100px "Segoe UI", Arial, sans-serif';
  }
  return ruler.measureText(word).width / 100;
}

function RoomLabel({ room, feature, at, source, rotation, scale, selected }) {
  const name = shiftRoomTitle(room, feature);
  // The live map offsets captions to make room for robot pins. Here each room is a single button.
  const { point, width, height, layout } = useMemo(() => {
    if (!feature) return { point: svgPoint(at, source) };
    const anchor = roomLabelPosition({ ...feature, labelPosition: null });
    const center = toView(anchor, source, rotation);
    const vertices = feature.points.map(p => toView(p, source, rotation));
    const span = axis => {
      const offsets = vertices.map(p => p[axis] - center[axis]);
      return 2 * Math.min(-Math.min(...offsets), Math.max(...offsets)) / scale;
    };
    const width = span('x'), height = span('y');
    return { point: svgPoint(anchor, source), width, height, layout: fitRoomName(name, width, height, measureWord) };
  }, [name, feature, at, source, rotation, scale]);
  const { lines, fontSize, lineHeight, textHeight, iconSize } = layout || {};
  const iconSpace = iconSize ? iconSize + 4 : 0;
  const badge = layout && (iconSize || height - textHeight >= 32) && width >= 54;
  const radius = selected ? (width >= 100 ? 9 : 7) : 4;
  return <g transform={`translate(${point.x} ${point.y}) rotate(${-rotation}) scale(${scale})`}
    textAnchor="middle" dominantBaseline="central" pointerEvents="none" aria-hidden="true">
    {layout ? <>
      {iconSize > 0 && <RoomSymbol room={room} name={name} size={iconSize} strokeWidth={1.9}
        x={-iconSize / 2} y={-(iconSpace + textHeight) / 2} />}
      <text fontSize={fontSize} fontWeight="600" fill="currentColor">
        {lines.map((line, i) => <tspan key={i} x="0" y={(iconSpace - textHeight + lineHeight) / 2 + i * lineHeight}>
          {i ? ' ' + line : line}
        </tspan>)}
      </text>
    </> : <>
      <circle r={feature ? 6 : 10} fill="var(--dot)" stroke="white" strokeWidth="2" />
      {!feature && <text y={21} fontSize={12} fontWeight="600" fill="currentColor" stroke="white" strokeWidth="3" paintOrder="stroke">{name}</text>}
    </>}
    {(badge || (!layout && selected)) && <g transform={badge ? `translate(${width / 2 - radius - 5} ${-height / 2 + radius + 5})` : undefined}>
      <circle r={radius} fill="var(--dot)" stroke="white" strokeWidth="1.5" />
      {selected && <Check x={-radius * .75} y={-radius * .75} size={radius * 1.5} color="white" strokeWidth={3} />}
    </g>}
  </g>;
}

export default function ShiftRoomPlan({ asset, outlines, markers, coverage, roomId, onChange, zoom, period, disabled }) {
  const { source, document, url } = asset;
  const rotation = document.rotationDegrees ?? 0;
  const viewport = useRef(null);
  const [size, setSize] = useState({ width: 750, height: 340 });
  const [hover, setHover] = useState(null);
  const previousZoom = useRef(1);
  const scan = useMapImageAlignment(url);
  const backdrop = useMemo(() => {
    const assigned = new Set(outlines.map(row => row.feature.id));
    return { ...document, features: document.features.filter(feature => !assigned.has(feature.id)) };
  }, [document, outlines]);
  const bounds = useMemo(() => contentBounds(source, document.features, [], rotation, {
    tight: outlines.length > 0 && !markers.length,
    outline: document.features.length ? [] : scan.outline, localPoints: markers.map(marker => marker.at),
  }), [source, document, rotation, scan.outline, markers, outlines.length]);
  const padding = Math.max(bounds.width, bounds.height) * (markers.length ? .04 : .025);
  const width = bounds.width + 2 * padding, height = bounds.height + 2 * padding;
  const pixel = Math.max(width / size.width, height / size.height) / zoom;
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = viewport.current, ratio = zoom / previousZoom.current;
    el.scrollLeft = (el.scrollLeft + el.clientWidth / 2) * ratio - el.clientWidth / 2;
    el.scrollTop = (el.scrollTop + el.clientHeight / 2) * ratio - el.clientHeight / 2;
    previousZoom.current = zoom;
    setHover(null);
  }, [zoom]);
  function showInfo(event, room) {
    const rect = event.currentTarget.getBoundingClientRect(), parent = viewport.current.getBoundingClientRect();
    const y = rect.top + rect.height / 2 - parent.top;
    const margin = Math.min(120, parent.width / 2);
    const x = Math.max(margin, Math.min(parent.width - margin, rect.left + rect.width / 2 - parent.left));
    setHover({ room, x, y, above: y > parent.height / 2 });
  }
  const hovered = hover && coverage.get(hover.room.roomId);
  return <div className={'ss-plan-window' + (width / height < 1.55 ? ' is-tall' : '')}>
    <div className="ss-plan-viewport" ref={viewport} onScroll={() => setHover(null)}>
      <MapPresentationCanvas preview source={source} document={backdrop} imageUrl={scan.url || url}
        opacity={document.features.length ? 0 : 1} aria-label="Sơ đồ chọn phòng trực" role="group" tabIndex={-1}
        viewBox={[bounds.x - padding, bounds.y - padding, width, height].join(' ')}
        style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}>
        {[...outlines, ...markers].map(({ room, feature, at, endpoint }) => {
          const { state } = coverage.get(room.roomId);
          const point = svgPoint(at, source);
          const selected = room.roomId === roomId;
          const activate = () => { if (!disabled) onChange(room.roomId); };
          return <g key={feature ? 'room-' + feature.id : 'point-' + endpoint.endpointId}
            role="button" tabIndex={disabled ? -1 : 0} className="ss-floor-room" data-room-id={room.roomId} data-coverage={state}
            aria-pressed={selected} aria-disabled={disabled} aria-label={shiftRoomTitle(room, feature) + ' ' + (room.roomCode || '')}
            onClick={activate} onPointerEnter={event => { if (event.pointerType === 'mouse') showInfo(event, room); }}
            onPointerLeave={() => setHover(null)} onFocus={event => { if (event.currentTarget.matches(':focus-visible')) showInfo(event, room); }}
            onBlur={() => setHover(null)}
            onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); } }}>
            {feature ? <polygon points={feature.points.map(p => p.x + ',' + (source.heightM - p.y)).join(' ')}
              vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              : <circle cx={point.x} cy={point.y} r={17 * pixel} fill="transparent" />}
            <RoomLabel {...{ room, feature, at, source, rotation, selected }} scale={pixel} />
          </g>;
        })}
      </MapPresentationCanvas>
    </div>
    {hovered && <div className={'ss-room-tip' + (hover.above ? ' is-above' : '')}
      style={{ left: hover.x, top: hover.y }} role="tooltip">
      <strong>{shiftRoomTitle(hover.room)}</strong>
      <span>{period.name} · {timeLabel(period.startsAt)} – {timeLabel(period.endsAt)}</span>
      <span>{hovered.state === 'empty' ? 'Chưa phân nhân viên' : hovered.state === 'partial' ? 'Thiếu giờ' : 'Đủ giờ'}
        {!!hovered.names.length && ' · ' + hovered.names.join(', ')}</span>
    </div>}
  </div>;
}
