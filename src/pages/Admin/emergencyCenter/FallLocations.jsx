import { useLayoutEffect, useRef, useState } from 'react';
import { Bot, MoveHorizontal, UserRound } from 'lucide-react';
import { incidentPinPosition } from '../../../features/operations/incidentLocation.js';

const metres = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const coordinate = value => metres.format(Math.abs(value) < .005 ? 0 : value);
const coordinates = point => `X ${coordinate(point.xM)} m · Y ${coordinate(point.yM)} m`;

function LocationDetail({ robot, position, visible, estimated }) {
  const Icon = robot ? Bot : UserRound;
  const title = robot ? 'Robot lúc phát hiện' : estimated ? 'Vị trí người ước tính' : 'Vị trí người';
  const missing = robot ? 'Chưa có vị trí robot' : 'Chưa xác định vị trí người';
  return <div className={`${robot ? 'ec-robot-detail' : 'ec-person-detail'}${estimated ? ' is-estimate' : ''}${position ? '' : ' is-missing'}`}>
    <strong><Icon size={15} aria-hidden="true" />{title}</strong>
    <span>{position ? coordinates(position) : missing}</span>
    {position && !visible && <span className="ec-inline-warning">Ngoài vùng hiển thị</span>}
  </div>;
}

export function FallLocationDetails({ scoped, personVisible, robotVisible }) {
  const estimated = !!scoped.estimate;
  return <div className="ec-fall-details">
    <LocationDetail position={scoped.patient || scoped.estimate} estimated={estimated} visible={personVisible} />
    <LocationDetail robot position={scoped.observation} visible={robotVisible} />
    {Number.isFinite(scoped.separationM) && <div className="ec-fall-distance">
      <MoveHorizontal size={15} aria-hidden="true" />
      {estimated ? 'Khoảng cách ước tính' : 'Khoảng cách trên bản đồ'}
      <b>{metres.format(scoped.separationM)} m</b>
    </div>}
  </div>;
}

function MapPin({ robot, estimated, point, labelY, width, active, nearby, overlap }) {
  const Icon = robot ? Bot : UserRound;
  const kind = robot ? 'observation' : estimated ? 'estimate' : 'sos';
  const name = robot ? 'Robot' : estimated ? 'Ước tính' : 'Người';
  const labelWidth = estimated ? 86 : robot ? 66 : 71;
  // Prefer the blank margin beside the map. Move the label, never the recorded point.
  const preferLeft = nearby && Math.abs(point.x - nearby.x) > 12 ? point.x < nearby.x : point.x < width / 2;
  const left = preferLeft ? point.x >= labelWidth + 16 : width - point.x < labelWidth + 16;
  const x = left ? point.x - 14 - labelWidth : point.x + 14;
  const end = left ? x + labelWidth : x;
  const radius = overlap ? 10 : 6;
  return <g className={`ec-${kind}-marker${active && !robot ? ' is-active' : ''}`}>
    <title>{robot ? 'Robot lúc phát hiện' : estimated ? 'Vị trí người ước tính, chưa xác minh' : 'Vị trí người té ngã'}</title>
    <path d={`M${point.x} ${point.y} L${end} ${labelY}`} stroke="white" strokeWidth="4" />
    <path d={`M${point.x} ${point.y} L${end} ${labelY}`} stroke="currentColor" strokeWidth="1.5" />
    <g transform={`translate(${x} ${labelY - 11})`}>
      <rect width={labelWidth} height="22" rx="7" fill="currentColor" stroke="white" strokeWidth="1.5" />
      <Icon x={7} y={4} size={14} color="white" strokeWidth={2.3} />
      <text x={25} y={15} fontWeight="650" fontSize="12" fill="white">{name}</text>
    </g>
    <g transform={`translate(${point.x} ${point.y})`} className="ec-pin-anchor">
      {active && !robot && <circle className="ec-sos-pulse" r="10" fill="currentColor" opacity=".2" />}
      <circle r="10" fill="currentColor" fillOpacity=".14" />
      {robot ? <rect x={-radius} y={-radius} width={2 * radius} height={2 * radius} rx="3" fill="currentColor" stroke="white" strokeWidth="2" />
        : <circle r="6" fill={estimated ? 'white' : 'currentColor'} stroke={estimated ? 'currentColor' : 'white'}
          strokeWidth="2.5" strokeDasharray={estimated ? '4 2' : undefined} />}
    </g>
  </g>;
}

// Render labels at screen size so they stay legible in the preview and the dialog.
export function FallMapPins({ person, estimated, observation, active, published, view }) {
  const ref = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const p = incidentPinPosition(person, published, view, size);
  const r = incidentPinPosition(observation, published, view, size);
  const labelY = anchor => Math.max(13, Math.min(size.height - 13, anchor.y));
  let personY = p && labelY(p), robotY = r && labelY(r);
  const close = p && r && Math.abs(personY - robotY) < 28 && Math.abs(p.x - r.x) < 200;
  if (close) {
    const top = Math.max(13, Math.min(size.height - 41, (p.y + r.y) / 2 - 14));
    [personY, robotY] = p.y <= r.y ? [top, top + 28] : [top + 28, top];
  }
  return <svg className="ec-fall-pins" aria-hidden="true" ref={ref}>
    {r && <MapPin robot point={r} labelY={robotY} width={size.width} nearby={close && p}
      overlap={close && Math.hypot(p.x - r.x, p.y - r.y) < 10} />}
    {p && <MapPin point={p} labelY={personY} estimated={estimated} active={active} width={size.width} nearby={close && r} />}
  </svg>;
}
