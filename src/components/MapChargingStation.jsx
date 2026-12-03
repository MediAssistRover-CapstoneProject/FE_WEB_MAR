export function ChargingStationGlyph({ color = '#047857' }) {
  return <>
    <path d="M-10 7V-9a3 3 0 0 1 3-3H7a3 3 0 0 1 3 3V7l3 2v3h-26V9z" fill={color} stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
    <path d="M1.8-9-4.4.8h4L-1 6.5 5.1-3h-4z" fill="white" />
    <path d="M-7 8.6H7" stroke="white" strokeOpacity=".7" strokeWidth="1.3" strokeLinecap="round" />
  </>;
}

export default function MapChargingStation({ point, rotation = 0, radius, label, color, fontSize = radius, selected }) {
  return <g data-charging-station="true" role="img" aria-label={label || 'Trạm sạc'} transform={`translate(${point.x} ${point.y}) rotate(${-rotation})`}>
    <title>{label || 'Trạm sạc'}</title>
    <g transform={`scale(${radius / 10})`}>
      {selected && <rect x="-16" y="-17" width="32" height="34" rx="6" fill="none" stroke="#2563eb" strokeWidth="1.5" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />}
      <ChargingStationGlyph color={color} />
    </g>
    {label && <text y={radius * 1.55 + fontSize * .85} textAnchor="middle" fontSize={fontSize} fontWeight="700" fill="#0f172a" stroke="white" strokeWidth={fontSize * .28} paintOrder="stroke" strokeLinejoin="round" pointerEvents="none">{label}</text>}
  </g>;
}
