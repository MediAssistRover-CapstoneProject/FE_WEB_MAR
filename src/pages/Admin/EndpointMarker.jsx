export default function EndpointMarker({ point, unit, radius, space, draft = false, displayRotation = 0, showLabel = true }) {
  const inactive = point.active === false;
  const color = inactive ? '#64748b' : draft ? '#d97706' : '#15803d';
  const name = point.endpointName || point.endpointCode || 'Điểm mới';
  const label = (name.length > 22 ? name.slice(0, 21) + '…' : name) + (inactive ? ' · Tắt' : '');
  const width = Math.max(60, [...label].length * 6.3 + 22);
  const glyphScale = radius / 12;
  const labelGap = radius + 5;
  let labelX = labelGap, labelY = -25 - radius;
  if (space && Math.min(space.left, space.right, space.top, space.bottom) >= 0) {
    if (space.right < width + labelGap + 3) labelX = Math.max(3 - space.left, space.right >= space.left ? space.right - width - 3 : -width - labelGap);
    if (space.top < -labelY + 3) labelY = Math.min(radius, space.bottom - 28);
  }
  return <g transform={`scale(${unit})`} data-endpoint-state={inactive?'inactive':'active'}>
    <circle r={Math.max(22, 17 * glyphScale)} fill="transparent"/>
    <g transform={`scale(${glyphScale})`}>
      <circle r="17" fill={inactive?'#e2e8f0':draft?'#fef3c7':'#dcfce7'} fillOpacity=".65"/>
      {draft && <circle r="20" fill="none" stroke="#f59e0b" strokeWidth="1" strokeDasharray="3 3"/>}
      <g transform={`rotate(${-Number(point.yawRad||0)*180/Math.PI})`}>
        <path d="M11 -5 L28 0 L11 5 Z" fill={color} stroke="white" strokeWidth="1.5" strokeLinejoin="round"/>
      </g>
      <circle r="12" fill="white" stroke={color} strokeWidth="1.5" style={{filter:'drop-shadow(0 2px 2px #0f172a25)'}}/>
      <circle r="8.5" fill={color}/>
      {point.endpointType==='CHARGER' ? <path transform={`rotate(${-displayRotation})`} d="M1 -6 L-4 1 H0 L-1 6 L5 -1 H1 Z" fill="white"/> : point.endpointType==='PARK' ? <text transform={`rotate(${-displayRotation})`} textAnchor="middle" y="4" fill="white" fontSize="11" fontWeight="700">P</text> : <><circle r="3" fill="white"/><circle r="5.5" fill="none" stroke="white" strokeOpacity=".5" strokeWidth="1"/></>}
    </g>
    <g className={'fgp-endpoint-label'+(showLabel?'':' is-hidden')} transform={`rotate(${-displayRotation}) translate(${labelX} ${labelY})`} pointerEvents="none">
      <rect width={width} height="25" rx="7" fill="white" stroke={inactive?'#cbd5e1':draft?'#fcd34d':'#bbf7d0'} strokeWidth="1" style={{filter:'drop-shadow(0 2px 3px #0f172a18)'}}/>
      <circle cx="9" cy="12.5" r="2.5" fill={color}/>
      <text x="16" y="16.5" fontFamily="Inter,Arial,sans-serif" fontSize="11" fontWeight="600" fill="#1e293b">{label}</text>
    </g>
  </g>;
}
