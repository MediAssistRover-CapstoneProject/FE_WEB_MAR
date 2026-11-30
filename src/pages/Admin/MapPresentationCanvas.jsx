import { useId, useMemo } from 'react';
import MapZonePolygons from '../../components/MapZonePolygons.jsx';
import { featureCenter, svgPoint, worldToLocal, insideMap } from '../../features/facility/mapPresentation.js';
import { isVisibleMapFeature, rotationBounds } from '../../features/facility/mapPresentationView.js';
import { endpointRadius } from '../../features/facility/mapMarkerSize.js';
import { nextRoomColor, roomColorsFor } from '../../features/facility/roomAppearance.js';

export default function MapPresentationCanvas({ source, document, imageUrl, opacity, endpoints = [], endpointSpan, zones = [], selectedId, preview, points = [], drawingTool, drawingAssist = null, drawingPreview = [], onFeatureDown, onVertexDown, svgRef, contentRef, showGrid = false, labelsAboveOverlays = false, children, afterLabels, ...events }) {
  const gridId = useId(), rotation = document.rotationDegrees ?? 0, bounds = rotationBounds(source, rotation);
  const [paperX, paperY, paperWidth, paperHeight] = String(events.viewBox || `0 0 ${source.widthM} ${source.heightM}`).split(/[\s,]+/).map(Number);
  const screen = p => svgPoint(p, source);
  const pointString = values => values.map(p => { const v = screen(p); return `${v.x},${v.y}`; }).join(' ');
  const mapSpan = Math.max(source.widthM, source.heightM), gridSpacing = mapSpan / 20;
  const pinRadius = endpointRadius(Math.min(mapSpan, endpointSpan ?? mapSpan));
  const markerSize = Math.min(mapSpan / 220, Math.max(paperWidth, paperHeight) / 150);
  const matrix = contentRef?.current?.getScreenCTM();
  const pixel = matrix ? 1 / Math.hypot(matrix.a, matrix.b) : Math.max(source.widthM, source.heightM) / 800;
  const hasDrawingPreview = drawingPreview.length > 1 && drawingPreview.some(point => Math.hypot(point.x - drawingPreview[0].x, point.y - drawingPreview[0].y) > 1e-9);
  const snapPoint = drawingAssist?.kind && screen(drawingAssist.point);
  const snapLabels = { vertex: 'Đỉnh', edge: 'Cạnh', alignment: 'Căn hàng', axis: 'Ngang/dọc' };
  const features = useMemo(() => document.features.filter(isVisibleMapFeature), [document.features]);
  const imageOpacity = opacity ?? (features.length ? 0 : 1);
  const roomColors = roomColorsFor(features);
  const pendingArea = ['ROOM', 'polygon'].includes(drawingTool) && points.length >= 3;
  const pendingColor = pendingArea && nextRoomColor(points, features);
  const { featureNodes, foregroundLabels } = useMemo(() => {
    const foregroundLabels = [];
    const featureNodes = features.map(feature => {
      const center = screen(featureCenter(feature)), polygon = feature.type === 'ROOM', single = ['LABEL', 'LANDMARK'].includes(feature.type), selected = selectedId === feature.id && !preview;
      const color = roomColors[feature.id];
      const label = feature.label && <text key={feature.id} x={center.x} y={center.y} transform={`rotate(${-rotation} ${center.x} ${center.y})`}
        textAnchor="middle" dominantBaseline="central" fontSize={feature.fontSizeM} fontWeight="700" fill={single ? feature.color : '#0f172a'}
        stroke="white" strokeWidth={Math.max(.03, feature.fontSizeM * .26)} strokeLinejoin="round" paintOrder="stroke" pointerEvents="none">{feature.label}</text>;
      if (labelsAboveOverlays && label) foregroundLabels.push(label);
      return <g key={feature.id} data-feature-id={feature.id} onPointerDown={event => onFeatureDown?.(event, feature)} style={{ cursor: onFeatureDown ? 'move' : 'default' }}>
        {!single && (polygon
          ? <polygon points={pointString(feature.points)} fill={color} fillOpacity={selected ? .26 : .16} stroke={color} strokeOpacity={selected ? 1 : .88} strokeWidth={selected ? 2 : 1.4} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          : <polyline points={pointString(feature.points)} fill="none" stroke={feature.color} strokeWidth={feature.lineWidthM} strokeLinecap="round" strokeLinejoin="round" />)}
        {feature.type === 'LANDMARK' && <circle cx={center.x} cy={center.y} r={feature.fontSizeM * .85} fill={feature.color} opacity={.15} />}
        {!labelsAboveOverlays && label}
        {selected && feature.points.map((p, index) => { const v = screen(p); return <circle key={index} cx={v.x} cy={v.y} r={markerSize * .8} fill="white" stroke="#60a5fa" strokeWidth={1} vectorEffect="non-scaling-stroke" onPointerDown={event => onVertexDown?.(event, feature, index)} style={{ cursor: 'crosshair' }}><title>{`Đỉnh ${index + 1}`}</title></circle>; })}
      </g>;
    });
    return { featureNodes, foregroundLabels };
  }, [features, source, rotation, selectedId, preview, onFeatureDown, onVertexDown, labelsAboveOverlays, markerSize]);
  return <svg ref={svgRef} tabIndex={0} className="mp-canvas" viewBox={`0 0 ${source.widthM} ${source.heightM}`} aria-label="Bản đồ đang chỉnh giao diện" {...events}>
    <rect className="mp-map-paper" x={paperX} y={paperY} width={paperWidth} height={paperHeight} fill={document.backgroundColor} pointerEvents="none" />
    <g ref={contentRef} className="mp-map-content" transform={`rotate(${rotation} ${source.widthM / 2} ${source.heightM / 2})`}>
    {imageUrl && imageOpacity > 0 && <image href={imageUrl} width={source.widthM} height={source.heightM} opacity={imageOpacity} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} pointerEvents="none" />}
    {zones.length > 0 && <g className="mp-zone-layer" role="group" aria-label="Vùng vận hành">
      <MapZonePolygons zones={zones} formatPoints={pointString} />
    </g>}
    {featureNodes}
    {endpoints.filter(e => e.active && e.accessible).map(endpoint => {
      const local = worldToLocal(endpoint, source); if (!insideMap(local, source)) return null;
      const p = screen(local);
      return <g key={endpoint.endpointId} data-endpoint-id={endpoint.endpointId} pointerEvents="none"><circle cx={p.x} cy={p.y} r={pinRadius} fill="#2563eb" stroke="white" strokeWidth={1.8} vectorEffect="non-scaling-stroke" /><title>{endpoint.endpointName}</title></g>;
    })}
    {!preview && <g className="mp-drawing-overlays" pointerEvents="none" aria-hidden="true">
      {drawingAssist?.edge && (() => { const a = screen(drawingAssist.edge.a), b = screen(drawingAssist.edge.b); return <line className="mp-snap-edge" x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#0d9488" strokeWidth={4} strokeOpacity={.3} vectorEffect="non-scaling-stroke" />; })()}
      {drawingAssist?.guides?.map((guide, i) => { const a = screen(guide.a), b = screen(guide.b); return <line key={i} className="mp-snap-guide" x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#0d9488" strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />; })}
      {pendingArea ? <polygon className="mp-pending-area" points={pointString(points)} fill={pendingColor} fillOpacity={.1} stroke={pendingColor} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeDasharray="4 4" /> : points.length > 1 && <polyline className="mp-pending-shape" points={pointString(points)} fill="none" stroke="#3b82f6" strokeWidth={1} vectorEffect="non-scaling-stroke" strokeDasharray="4 4" />}
      {hasDrawingPreview && <polyline className="mp-drawing-preview" points={pointString(drawingPreview)} fill="none" stroke="#3b82f6" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeDasharray="5 4" />}
      {points.map((point, i) => { const p = screen(point); return <circle key={i} cx={p.x} cy={p.y} r={3 * pixel} fill="#3b82f6" />; })}
      {snapPoint && <g className="mp-snap-target mp-snap-indicator" data-snap-kind={drawingAssist.kind} transform={`translate(${snapPoint.x} ${snapPoint.y}) rotate(${-rotation})`}>
        <circle r={5 * pixel} fill="white" fillOpacity={.9} stroke="#0d9488" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        <circle r={1.5 * pixel} fill="#0d9488" />
        <text x={9 * pixel} y={-9 * pixel} fontSize={10 * pixel} fontWeight="600" fill="#0f766e" stroke="white" strokeWidth={3 * pixel} paintOrder="stroke" strokeLinejoin="round">{snapLabels[drawingAssist.kind]}</text>
      </g>}
    </g>}
    {children}
    {foregroundLabels}
    {afterLabels}
    </g>
    {showGrid && <g className="mp-alignment-grid" pointerEvents="none"><defs><pattern id={gridId} width={gridSpacing} height={gridSpacing} patternUnits="userSpaceOnUse"><path d={`M ${gridSpacing} 0 H 0 V ${gridSpacing}`} fill="none" stroke="#3b82f6" strokeOpacity=".3" strokeWidth="1" vectorEffect="non-scaling-stroke"/></pattern></defs><rect x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height} fill={`url(#${gridId})`}/></g>}
  </svg>;
}
