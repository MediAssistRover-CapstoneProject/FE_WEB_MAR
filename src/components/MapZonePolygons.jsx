import { ZONE_CATEGORIES } from '../features/facility/facilityContract.js';

const svgPoints = points => points.map(p => `${p.x},${p.y}`).join(' ');

export default function MapZonePolygons({ zones, formatPoints = svgPoints }) {
  return zones.map(zone => <polygon key={zone.id} data-zone-id={zone.id} points={formatPoints(zone.points)}
    fill={zone.color} fillOpacity={.2} stroke={zone.color} strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke">
    <title>{[zone.name, ZONE_CATEGORIES[zone.type]].filter(Boolean).join(' · ') || 'Vùng'}</title>
  </polygon>);
}
