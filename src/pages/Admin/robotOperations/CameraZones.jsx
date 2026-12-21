import { useEffect, useId, useMemo, useState } from 'react';
import { zoneColors, zoneFillOpacity } from '../../../features/facility/mapZones.js';
import { defaultCalibration, frameWidth, parseCalibration, projectCameraZones } from '../../../features/media/cameraZones.js';
import './cameraZones.css';

function readCalibration(robotId) {
  try { return parseCalibration(JSON.parse(localStorage.getItem('mar.cameraZones.v1.' + robotId))) || defaultCalibration; }
  catch { return defaultCalibration; }
}

export default function CameraZones({ robotId, source, video }) {
  const hatch = useId();
  const [calibration] = useState(() => readCalibration(robotId));
  const [frameHeight, setFrameHeight] = useState(0);

  useEffect(() => {
    const element = video.current;
    const measure = () => setFrameHeight(element.videoWidth ? frameWidth * element.videoHeight / element.videoWidth : 0);
    measure();
    element.addEventListener('resize', measure);
    return () => element.removeEventListener('resize', measure);
  }, [video]);

  const zones = useMemo(() => projectCameraZones(
    source.zones.filter(zone => Object.hasOwn(zoneColors, zone.type)), source.pose, calibration, frameHeight,
  ), [source.zones, source.pose, calibration, frameHeight]);
  if (!zones.length) return null;

  // The SVG and video both centre and contain their intrinsic frame, including in fullscreen.
  return <svg className="rc-zone-overlay" aria-hidden="true" viewBox={`0 0 ${frameWidth} ${frameHeight}`} preserveAspectRatio="xMidYMid meet">
    <defs>
      <pattern id={hatch} width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(40)">
        <rect width="24" height="24" fill={zoneColors.KEEP_OUT} opacity=".24" />
        <rect width="5" height="24" fill="#ff405a" opacity=".65" />
      </pattern>
    </defs>
    {zones.map(({ id, type, color, points }) => <polygon key={id} data-zone-type={type}
      points={points.map(p => p.x + ',' + p.y).join(' ')}
      fill={type === 'KEEP_OUT' ? `url(#${hatch})` : color} fillOpacity={type === 'KEEP_OUT' ? 1 : zoneFillOpacity}
      stroke={color} strokeWidth="2" strokeDasharray="7 4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
  </svg>;
}
