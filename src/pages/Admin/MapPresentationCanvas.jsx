import { useEffect, useId, useMemo, useRef, useState } from 'react';
import MapZonePolygons from '../../components/MapZonePolygons.jsx';
import { featureCenter, roomLabelPosition, svgPoint, worldToLocal, insideMap, presentationFeatureKind } from '../../features/facility/mapPresentation.js';
import { isVisibleMapFeature, rotationBounds } from '../../features/facility/mapPresentationView.js';
import { endpointRadius } from '../../features/facility/mapMarkerSize.js';
import { nextRoomColor, roomColorsFor } from '../../features/facility/roomAppearance.js';

function ChargingStation({ point, rotation, radius, label, color = '#047857', fontSize = radius, selected }) {
  return <g data-charging-station="true" role="img" aria-label={label || 'Trạm sạc'} transform={`translate(${point.x} ${point.y}) rotate(${-rotation})`}>
    <title>{label || 'Trạm sạc'}</title>
    <g transform={`scale(${radius / 10})`}>
      {selected && <rect x="-16" y="-17" width="32" height="34" rx="6" fill="none" stroke="#2563eb" strokeWidth="1.5" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />}
      <path d="M-10 7V-9a3 3 0 0 1 3-3H7a3 3 0 0 1 3 3V7l3 2v3h-26V9z" fill={color} stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M1.8-9-4.4.8h4L-1 6.5 5.1-3h-4z" fill="white" />
      <path d="M-7 8.6H7" stroke="white" strokeOpacity=".7" strokeWidth="1.3" strokeLinecap="round" />
    </g>
    {label && <text y={radius * 1.55 + fontSize * .85} textAnchor="middle" fontSize={fontSize} fontWeight="700" fill="#0f172a" stroke="white" strokeWidth={fontSize * .28} paintOrder="stroke" strokeLinejoin="round" pointerEvents="none">{label}</text>}
  </g>;
}

export default function MapPresentationCanvas({ source, document, imageUrl, opacity, endpoints = [], endpointSpan, zones = [], selectedId, preview, points = [], drawingTool, drawingAssist = null, drawingPreview = [], onFeatureDown, onVertexDown, onRoomLabelDown, onRoomLabelKeyDown, onRoomLabelFocus, svgRef, contentRef, showGrid = false, labelsAboveOverlays = false, children, afterLabels, ...events }) {
  const gridId = useId(), rotation = document.rotationDegrees ?? 0, bounds = rotationBounds(source, rotation);
  const [paperX, paperY, paperWidth, paperHeight] = String(events.viewBox || `0 0 ${source.widthM} ${source.heightM}`).split(/[\s,]+/).map(Number);
  const localSvgRef = useRef(null), canvasRef = svgRef ?? localSvgRef;
  const [viewport, setViewport] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setViewport({ width, height });
    });
    observer.observe(canvasRef.current);
    return () => observer.disconnect();
  }, [canvasRef]);
  const screen = p => svgPoint(p, source);
  const pointString = values => values.map(p => { const v = screen(p); return `${v.x},${v.y}`; }).join(' ');
  const mapSpan = Math.max(source.widthM, source.heightM), gridSpacing = mapSpan / 20;
  const pinRadius = endpointRadius(Math.min(mapSpan, endpointSpan ?? mapSpan));
  const markerSize = Math.min(mapSpan / 220, Math.max(paperWidth, paperHeight) / 150);
  const pixel = viewport ? Math.max(paperWidth / viewport.width, paperHeight / viewport.height) : mapSpan / 800;
  const stationRadius = Math.max(pinRadius, 9 * pixel), minStationFont = 11 * pixel;
  const hasDrawingPreview = drawingPreview.length > 1 && drawingPreview.some(point => Math.hypot(point.x - drawingPreview[0].x, point.y - drawingPreview[0].y) > 1e-9);
  const snapPoint = drawingAssist?.kind && screen(drawingAssist.point);
  const snapLabels = { vertex: 'Đỉnh', edge: 'Cạnh', alignment: 'Căn hàng', axis: 'Ngang/dọc' };
  const features = useMemo(() => document.features.filter(isVisibleMapFeature), [document.features]);
  const imageOpacity = opacity ?? (features.length ? 0 : 1);
  const roomColors = roomColorsFor(features);
  const pendingArea = ['ROOM', 'polygon'].includes(drawingTool) && points.length >= 3;
  const pendingColor = pendingArea && nextRoomColor(points, features);
  const { featureNodes, foregroundLabels, stations, linkedChargers } = useMemo(() => {
    const foregroundLabels = [], stations = [], linkedChargers = new Set();
    const featureNodes = features.map(feature => {
      const polygon = feature.type === 'ROOM', single = feature.type === 'LABEL', selected = selectedId === feature.id && !preview;
      const center = screen(polygon ? roomLabelPosition(feature) : featureCenter(feature));
      if (presentationFeatureKind(feature) === 'CHARGER') {
        if (feature.endpointId) linkedChargers.add(feature.endpointId);
        stations.push(<g key={feature.id} data-feature-id={feature.id} pointerEvents={onFeatureDown && !preview ? undefined : 'none'} onPointerDown={event => onFeatureDown?.(event, feature)} style={{ cursor: onFeatureDown && !preview ? 'move' : undefined }}>
          <ChargingStation point={center} rotation={rotation} radius={stationRadius} label={feature.label} color={feature.color} fontSize={Math.max(feature.fontSizeM, minStationFont)} selected={selected} />
        </g>);
        return null;
      }
      const color = roomColors[feature.id];
      const movableLabel = polygon && !preview && drawingTool === 'select' && !!onRoomLabelDown;
      const label = feature.label && <text key={feature.id} x={center.x} y={center.y} transform={`rotate(${-rotation} ${center.x} ${center.y})`}
        textAnchor="middle" dominantBaseline="central" fontSize={feature.fontSizeM} fontWeight="700" fill={single ? feature.color : '#0f172a'}
        stroke="white" strokeWidth={Math.max(.03, feature.fontSizeM * .26)} strokeLinejoin="round" paintOrder="stroke"
        data-room-label-id={polygon ? feature.id : undefined} pointerEvents={movableLabel ? 'bounding-box' : 'none'}
        className={movableLabel ? 'mp-room-label-handle' : undefined} tabIndex={movableLabel ? 0 : undefined}
        aria-label={movableLabel ? 'Di chuyển tên phòng ' + feature.label : undefined}
        aria-keyshortcuts={movableLabel ? 'ArrowLeft ArrowRight ArrowUp ArrowDown' : undefined}
        onFocus={movableLabel ? event => onRoomLabelFocus?.(event, feature) : undefined}
        onPointerDown={movableLabel ? event => onRoomLabelDown(event, feature) : undefined}
        onKeyDown={movableLabel ? event => onRoomLabelKeyDown?.(event, feature) : undefined}>{feature.label}</text>;
      if (labelsAboveOverlays && label) foregroundLabels.push(label);
      return <g key={feature.id} data-feature-id={feature.id} onPointerDown={event => onFeatureDown?.(event, feature)} style={{ cursor: onFeatureDown ? 'move' : 'default' }}>
        {!single && (polygon
          ? <polygon points={pointString(feature.points)} fill={color} fillOpacity={selected ? .26 : .16} stroke={color} strokeOpacity={selected ? 1 : .88} strokeWidth={selected ? 2 : 1.4} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          : <polyline points={pointString(feature.points)} fill="none" stroke={feature.color} strokeWidth={feature.lineWidthM} strokeLinecap="round" strokeLinejoin="round" />)}
        {!labelsAboveOverlays && label}
        {selected && feature.points.map((p, index) => { const v = screen(p); return <circle key={index} cx={v.x} cy={v.y} r={markerSize * .8} fill="white" stroke="#60a5fa" strokeWidth={1} vectorEffect="non-scaling-stroke" onPointerDown={event => onVertexDown?.(event, feature, index)} style={{ cursor: 'crosshair' }}><title>{`Đỉnh ${index + 1}`}</title></circle>; })}
      </g>;
    });
    return { featureNodes, foregroundLabels, stations, linkedChargers };
  }, [features, source, rotation, selectedId, preview, drawingTool, onFeatureDown, onVertexDown, onRoomLabelDown, onRoomLabelKeyDown, onRoomLabelFocus, labelsAboveOverlays, markerSize, stationRadius, minStationFont]);
  const endpointDots = [], chargerEndpoints = [];
  for (const endpoint of endpoints) {
    if (!endpoint.active || !endpoint.accessible) continue;
    const local = worldToLocal(endpoint, source);
    if (!insideMap(local, source)) continue;
    const p = screen(local);
    if (endpoint.endpointType === 'CHARGER' && !linkedChargers.has(endpoint.endpointId)) {
      chargerEndpoints.push(<g key={endpoint.endpointId} data-endpoint-id={endpoint.endpointId} pointerEvents="none"><ChargingStation point={p} rotation={rotation} radius={stationRadius} fontSize={Math.max(stationRadius, minStationFont)} label={endpoint.endpointName || 'Trạm sạc'} /></g>);
    } else {
      endpointDots.push(<g key={endpoint.endpointId} data-endpoint-id={endpoint.endpointId} pointerEvents="none"><circle cx={p.x} cy={p.y} r={pinRadius} fill="#2563eb" stroke="white" strokeWidth={1.8} vectorEffect="non-scaling-stroke" /><title>{endpoint.endpointName}</title></g>);
    }
  }
  return <svg ref={canvasRef} tabIndex={0} className="mp-canvas" viewBox={`0 0 ${source.widthM} ${source.heightM}`} aria-label="Bản đồ đang chỉnh giao diện" {...events}>
    <rect className="mp-map-paper" x={paperX} y={paperY} width={paperWidth} height={paperHeight} fill={document.backgroundColor} pointerEvents="none" />
    <g ref={contentRef} className="mp-map-content" transform={`rotate(${rotation} ${source.widthM / 2} ${source.heightM / 2})`}>
    {imageUrl && imageOpacity > 0 && <image href={imageUrl} width={source.widthM} height={source.heightM} opacity={imageOpacity} preserveAspectRatio="none" style={{ imageRendering: 'pixelated' }} pointerEvents="none" />}
    {zones.length > 0 && <g className="mp-zone-layer" role="group" aria-label="Vùng vận hành">
      <MapZonePolygons zones={zones} formatPoints={pointString} />
    </g>}
    {featureNodes}
    {endpointDots}
    {chargerEndpoints}
    {stations}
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
