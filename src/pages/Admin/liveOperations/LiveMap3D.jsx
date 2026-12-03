import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { maskExteriorUnknown } from '../../../features/facility/mapDisplayImage.js';
import { imageAlignment } from '../../../features/facility/mapDisplayAlignment.js';
import { featureCenter, insideMap, presentationFeatureKind, roomLabelPosition } from '../../../features/facility/mapPresentation.js';
import { isVisibleMapFeature } from '../../../features/facility/mapPresentationView.js';
import { roomColorsFor } from '../../../features/facility/roomAppearance.js';
import { zoneFillOpacity } from '../../../features/facility/mapZones.js';
import { localPoint3D, mapRotation3D, visibleFloorBounds } from '../../../features/operations/liveMap3dView.js';
import LiveMapLabels from './LiveMapLabels.jsx';

const OCCUPIED_SHADE = 89;

function visibleDrawingFeatures(presentation) {
  if (!presentation) return [];
  return presentation.document.features.filter(feature =>
    Array.isArray(feature?.points) && feature.points.length && isVisibleMapFeature(feature)
    && feature.points.every(point => point && insideMap(point, presentation.source)));
}

function disposeLayer(group) {
  group.traverse(object => {
    object.geometry?.dispose();
    object.material?.map?.dispose();
    object.material?.dispose();
  });
  group.clear();
}

function solidFloorTexture(scan) {
  const canvas = document.createElement('canvas');
  canvas.width = scan.width;
  canvas.height = scan.height;
  const context = canvas.getContext('2d');
  context.drawImage(scan, 0, 0);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function drawPresentation(layer, presentation, wallHeight) {
  if (!presentation) return false;
  const { source, document: drawing } = presentation;
  const features = visibleDrawingFeatures(presentation);
  const roomColors = roomColorsFor(features);
  let hasGeometry = false;

  for (const feature of features) {
    const points = feature.points.map(point => localPoint3D(point, source));
    const kind = presentationFeatureKind(feature);
    if (kind === 'ROOM' && points.length >= 3) {
      const shape = new THREE.Shape(points.map(({ x, z }) => new THREE.Vector2(x, -z)));
      const geometry = new THREE.ShapeGeometry(shape);
      if (geometry.index?.count) {
        const color = roomColors[feature.id];
        const fill = new THREE.Color(drawing.backgroundColor || '#fff').lerp(new THREE.Color(color), .24);
        const room = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: fill, side: THREE.DoubleSide }));
        room.rotation.x = -Math.PI / 2;
        room.position.y = .002;
        const edge = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(points.map(({ x, z }) => new THREE.Vector3(x, .005, z))),
          new THREE.LineBasicMaterial({ color }),
        );
        layer.add(room, edge);
        hasGeometry = true;
      } else geometry.dispose();
    }
    if (kind === 'WALL') {
      const thickness = Number.isFinite(feature.lineWidthM) && feature.lineWidthM > 0 ? feature.lineWidthM : .05;
      for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1], b = points[index];
        const dx = b.x - a.x, dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        if (length <= 1e-8) continue;
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(length + thickness, wallHeight, thickness),
          new THREE.MeshStandardMaterial({ color: feature.color, roughness: .9 }),
        );
        wall.position.set((a.x + b.x) / 2, wallHeight / 2, (a.z + b.z) / 2);
        wall.rotation.y = -Math.atan2(dz, dx);
        layer.add(wall);
        hasGeometry = true;
      }
    }
  }
  return hasGeometry;
}

function wallGeometry(data, width, height, scale, wallHeight) {
  const occupied = new Uint8Array(width * height);
  for (let i = 0; i < occupied.length; i += 1) {
    occupied[i] = Number(data[i * 4 + 3] === 255 && data[i * 4] <= OCCUPIED_SHADE);
  }
  const cell = (col, row) => col >= 0 && col < width && row >= 0 && row < height ? occupied[row * width + col] : 0;
  const x = col => (col - width / 2) * scale;
  const z = row => (row - height / 2) * scale;
  const positions = [];
  const indices = [];
  const quad = (a, b, c, d, reverse = false) => {
    const i = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    if (reverse) indices.push(i, i + 2, i + 1, i, i + 3, i + 2);
    else indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  // Merge consecutive exposed edges, omitting all internal wall faces.
  const spans = (length, read, draw) => {
    let start = 0;
    let value = 0;
    for (let i = 0; i <= length; i += 1) {
      const next = i < length ? read(i) : 0;
      if (next !== value) {
        if (value) draw(start, i, value);
        start = i;
        value = next;
      }
    }
  };
  for (let row = 0; row <= height; row += 1) {
    const depth = z(row);
    spans(width, col => cell(col, row) - cell(col, row - 1), (start, end, side) => {
      quad([x(start), 0, depth], [x(start), wallHeight, depth],
        [x(end), wallHeight, depth], [x(end), 0, depth], side < 0);
    });
    if (row < height) spans(width, col => cell(col, row), (start, end) => {
      quad([x(start), wallHeight, depth], [x(start), wallHeight, z(row + 1)],
        [x(end), wallHeight, z(row + 1)], [x(end), wallHeight, depth]);
    });
  }
  for (let col = 0; col <= width; col += 1) {
    const offset = x(col);
    spans(height, row => cell(col, row) - cell(col - 1, row), (start, end, side) => {
      quad([offset, 0, z(start)], [offset, 0, z(end)],
        [offset, wallHeight, z(end)], [offset, wallHeight, z(start)], side < 0);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export default function LiveMap3D({ asset, presentation, position, heading, live, path, destination, endpoints, zones, charger, pointRadiusM, showLabels = true, onViewControls }) {
  const host = useRef(null);
  const sceneRef = useRef(null);
  const [status, setStatus] = useState('loading');
  const [appliedRotation, setAppliedRotation] = useState(0);
  const [mapSource, setMapSource] = useState('original');
  const pinRadius = pointRadiusM * .8;
  const labels = useMemo(() => {
    const anchors = [];
    const linkedStations = new Set();
    for (const feature of visibleDrawingFeatures(presentation)) {
      const kind = presentationFeatureKind(feature);
      const text = feature.label?.trim();
      if (kind !== 'CHARGER' && (!text || (kind === 'WALL' && text === 'Tường'))) continue;
      const { x, z } = localPoint3D(kind === 'ROOM' ? roomLabelPosition(feature) : featureCenter(feature), presentation.source);
      if (kind === 'CHARGER') {
        if (feature.endpointId) linkedStations.add(feature.endpointId);
        anchors.push({ id: 'feature-' + feature.id, kind: 'charger', text: text || 'Trạm sạc', color: feature.color, x, y: .005, z });
      } else {
        anchors.push({ id: 'feature-' + feature.id, endpointId: feature.endpointId, kind: kind === 'ROOM' ? 'room' : 'label',
          text: feature.label, x, y: .005, z, radius: 0 });
      }
    }
    const { width_px, height_px, resolution_m_per_pixel } = asset.metadata;
    const endpointMarkers = charger && !endpoints.some(item => item.id === charger.id) ? [...endpoints, charger] : endpoints;
    for (const { id, name, point, endpointType } of endpointMarkers) {
      if (linkedStations.has(id)) continue;
      const station = endpointType === 'CHARGER' || id === charger?.id;
      anchors.push({ id: 'endpoint-' + id, endpointId: id, kind: station ? 'charger' : 'endpoint', text: name || (station ? 'Trạm sạc' : ''),
        x: (point.x - width_px / 2) * resolution_m_per_pixel, y: station ? .005 : pinRadius,
        z: (point.y - height_px / 2) * resolution_m_per_pixel, radius: station ? 0 : pinRadius });
    }
    return anchors;
  }, [presentation, asset, endpoints, charger, pinRadius]);

  useEffect(() => {
    let disposed = false;
    let renderer, controls, observer, scene, texture, editedTexture;
    setStatus('loading');
    const element = host.current;
    const { width_px: width, height_px: height, resolution_m_per_pixel: scale } = asset.metadata;
    const span = Math.max(width * scale, height * scale);
    const paint = async () => {
      const bitmap = new Image();
      bitmap.src = asset.url;
      await bitmap.decode();
      if (disposed) return;
      if (bitmap.naturalWidth !== width || bitmap.naturalHeight !== height) throw new Error('Invalid map dimensions');
      const raster = document.createElement('canvas');
      raster.width = width;
      raster.height = height;
      const context = raster.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, width, height).data;
      const cleaned = maskExteriorUnknown({ data: pixels, width, height });
      const floorBounds = visibleFloorBounds(cleaned, scale);
      const floorSpan = Math.max(floorBounds.maxX - floorBounds.minX, floorBounds.maxZ - floorBounds.minZ);
      const wallHeight = Math.min(1.2, floorSpan * .05);
      const analysis = document.createElement('canvas');
      const ratio = Math.min(1, 320 / Math.max(width, height));
      analysis.width = Math.round(width * ratio); analysis.height = Math.round(height * ratio);
      const analysisContext = analysis.getContext('2d', { willReadFrequently: true });
      analysisContext.imageSmoothingEnabled = false;
      analysisContext.drawImage(bitmap, 0, 0, analysis.width, analysis.height);
      const detectedRotation = imageAlignment(analysisContext.getImageData(0, 0, analysis.width, analysis.height)) ?? 0;
      context.putImageData(new ImageData(cleaned.data, width, height), 0, 0);

      scene = new THREE.Scene();
      scene.background = new THREE.Color('#eef2f6');
      const camera = new THREE.OrthographicCamera(-span, span, span, -span, Math.max(.005, span / 10000), span * 20 + 20);
      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      element.appendChild(renderer.domElement);
      controls = new OrbitControls(camera, renderer.domElement);
      controls.maxPolarAngle = Math.PI / 2 - .02;
      controls.maxDistance = span * 8 + 5;
      controls.minZoom = .2; controls.maxZoom = 10;
      const zoneBorders = new THREE.Group();
      const draw = () => {
        const pixelsPerMetre = element.clientWidth * camera.zoom / (camera.right - camera.left);
        for (const line of zoneBorders.children) line.material.dashScale = pixelsPerMetre;
        renderer.render(scene, camera);
        sceneRef.current?.layoutLabels?.();
      };
      controls.addEventListener('change', draw);
      scene.add(new THREE.HemisphereLight('#edf5ff', '#5d6d84', 2));
      const sun = new THREE.DirectionalLight('#fff7ea', 2);
      sun.position.set(-span, span + 2, span);
      scene.add(sun);
      const mapRoot = new THREE.Group();
      mapRoot.name = 'aligned-map';
      scene.add(mapRoot);

      texture = new THREE.CanvasTexture(raster);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.magFilter = THREE.NearestFilter;
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(width * scale, height * scale),
        new THREE.MeshBasicMaterial({ map: texture, alphaTest: .5, side: THREE.DoubleSide }),
      );
      floor.rotation.x = -Math.PI / 2;
      mapRoot.add(floor);
      const walls = new THREE.Mesh(
        wallGeometry(pixels, width, height, scale, wallHeight),
        new THREE.MeshStandardMaterial({ color: '#61768d', roughness: .9 }),
      );
      mapRoot.add(walls);
      const edited = new THREE.Group();
      mapRoot.add(edited);
      const applyPresentation = published => {
        disposeLayer(edited);
        const hasGeometry = drawPresentation(edited, published, wallHeight);
        if (hasGeometry) editedTexture ||= solidFloorTexture(raster);
        walls.visible = !hasGeometry;
        floor.material.map = hasGeometry ? editedTexture : texture;
        floor.material.color.set(hasGeometry ? published.document.backgroundColor || '#fff' : '#fff');
        setMapSource(hasGeometry ? 'published' : 'original');
      };

      const markerSize = Math.max(.1, span * .015);
      const marker = new THREE.Mesh(new THREE.ConeGeometry(markerSize, markerSize * 2, 3), new THREE.MeshBasicMaterial({ color: '#2563eb' }));
      marker.geometry.rotateZ(-Math.PI / 2);
      const goal = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial({ color: '#f59e0b' }));
      const route = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#2563eb' }));
      marker.visible = goal.visible = route.visible = false;
      const annotations = new THREE.Group();
      mapRoot.add(marker, goal, route, annotations, zoneBorders);
      const frameCorners = [];
      const resize = () => {
        const w = element.clientWidth;
        const h = element.clientHeight;
        if (!w || !h) return;
        camera.updateMatrixWorld();
        const projected = new THREE.Box3().setFromPoints(frameCorners.map(p => p.clone().applyMatrix4(camera.matrixWorldInverse)));
        const extent = projected.getSize(new THREE.Vector3());
        const padding = Math.min(24, Math.min(w, h) * .055);
        const unitsPerPixel = Math.max(extent.x / (w - 2 * padding), extent.y / (h - 2 * padding));
        camera.left = -w * unitsPerPixel / 2; camera.right = -camera.left;
        camera.top = h * unitsPerPixel / 2; camera.bottom = -camera.top;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        draw();
      };
      const align = published => {
        const angle = mapRotation3D(published?.document.rotationDegrees ?? null, detectedRotation);
        mapRoot.rotation.y = -angle * Math.PI / 180;
        const bounds = angle ? visibleFloorBounds(cleaned, scale, angle) : floorBounds;
        mapRoot.updateMatrixWorld(true);
        const drawingBounds = new THREE.Box3().setFromObject(edited);
        for (const feature of visibleDrawingFeatures(published)) {
          if (presentationFeatureKind(feature) !== 'CHARGER') continue;
          const { x, z } = localPoint3D(featureCenter(feature), published.source);
          drawingBounds.expandByPoint(mapRoot.localToWorld(new THREE.Vector3(x, 0, z)));
        }
        const minX = Math.min(bounds.minX, drawingBounds.min.x), maxX = Math.max(bounds.maxX, drawingBounds.max.x);
        const minZ = Math.min(bounds.minZ, drawingBounds.min.z), maxZ = Math.max(bounds.maxZ, drawingBounds.max.z);
        const maxY = Math.max(wallHeight, drawingBounds.max.y);
        frameCorners.length = 0;
        for (const x of [minX, maxX]) for (const y of [0, maxY]) for (const z of [minZ, maxZ]) {
          frameCorners.push(new THREE.Vector3(x, y, z));
        }
        controls.target.set((minX + maxX) / 2, maxY / 2, (minZ + maxZ) / 2);
        camera.zoom = 1;
        camera.position.copy(controls.target).add(new THREE.Vector3(0, span * 1.4, span * .55));
        camera.lookAt(controls.target);
        controls.update(); resize(); setAppliedRotation(angle);
      };
      const zoomBy = factor => {
        camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, controls.minZoom, controls.maxZoom);
        camera.updateProjectionMatrix();
        draw();
      };
      sceneRef.current = { marker, goal, route, draw, markerSize, annotations, zoneBorders, align, applyPresentation, camera, mapRoot, zoomBy };
      align(presentation);
      observer = new ResizeObserver(resize);
      observer.observe(element);
      controls.update();
      setStatus('ready');
    };
    paint().catch(() => { if (!disposed) setStatus('error'); });
    return () => {
      disposed = true;
      sceneRef.current = null;
      observer?.disconnect();
      controls?.dispose();
      scene?.traverse(object => {
        object.geometry?.dispose();
        object.material?.dispose();
      });
      texture?.dispose();
      editedTexture?.dispose();
      renderer?.dispose();
      renderer?.domElement.remove();
    };
  }, [asset]);

  useEffect(() => {
    if (status === 'ready') sceneRef.current?.applyPresentation(presentation);
  }, [asset, status, presentation]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (status !== 'ready' || !scene) return;
    const fit = () => scene.align(presentation);
    fit();
    onViewControls?.({ fit, zoomBy: scene.zoomBy });
    return () => onViewControls?.(null);
  }, [asset, status, presentation, onViewControls]);

  useEffect(() => {
    const layer = sceneRef.current;
    if (status !== 'ready' || !layer) return;
    const { annotations, zoneBorders, draw } = layer;
    const { width_px: width, height_px: height, resolution_m_per_pixel: scale } = asset.metadata;
    const x = point => (point.x - width / 2) * scale;
    const z = point => (point.y - height / 2) * scale;
    for (const zone of zones) {
      const shape = new THREE.Shape(zone.points.map(point => new THREE.Vector2(x(point), -z(point))));
      const color = zone.color;
      const area = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({
        color, opacity: zoneFillOpacity, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }));
      area.rotation.x = -Math.PI / 2;
      area.position.y = .008;
      const outline = [...zone.points, zone.points[0]].flatMap(point => [x(point), .013, z(point)]);
      const border = new Line2(
        new LineGeometry().setPositions(outline),
        new LineMaterial({ color, linewidth: 1.5, dashed: true, dashSize: 6, gapSize: 3, alphaToCoverage: true }),
      );
      border.computeLineDistances();
      zoneBorders.add(border);
      annotations.add(area);
    }
    for (const { id, point, endpointType } of endpoints) {
      if (endpointType === 'CHARGER' || id === charger?.id) continue;
      const pin = new THREE.Mesh(new THREE.SphereGeometry(pinRadius, 16, 12), new THREE.MeshBasicMaterial({ color: '#2563eb' }));
      pin.position.set(x(point), pinRadius, z(point));
      annotations.add(pin);
    }
    if (charger) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(pointRadiusM, pointRadiusM * 1.5, 32),
        new THREE.MeshBasicMaterial({ color: '#6d28d9', side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x(charger.point), pointRadiusM * .55, z(charger.point));
      annotations.add(ring);
      layer.chargerRing = ring;
    }
    draw();
    return () => { layer.chargerRing = null; disposeLayer(annotations); disposeLayer(zoneBorders); };
  }, [asset, status, endpoints, zones, charger, pointRadiusM, pinRadius]);

  useEffect(() => {
    const layer = sceneRef.current;
    if (status !== 'ready' || !layer) return;
    const { width_px: width, height_px: height, resolution_m_per_pixel: scale } = asset.metadata;
    const at = point => new THREE.Vector3((point.x - width / 2) * scale, layer.markerSize, (point.y - height / 2) * scale);
    const { marker, goal, route, draw } = layer;
    marker.visible = Boolean(position);
    if (position) {
      marker.position.copy(at(position));
      marker.rotation.y = Number.isFinite(heading) ? heading : 0;
      marker.material.color.set(live ? '#2563eb' : '#94a3b8');
    }
    goal.visible = Boolean(destination);
    if (destination) {
      goal.scale.setScalar(pointRadiusM * 1.125);
      goal.position.copy(at(destination));
      goal.position.y = pointRadiusM;
    }
    route.geometry.dispose();
    route.geometry = new THREE.BufferGeometry().setFromPoints(path ? path.map(at) : []);
    route.visible = Boolean(path?.length);
    draw();
  }, [asset, status, position, heading, live, path, destination, pointRadiusM]);

  return <div className="rm-map-3d" data-map-source={mapSource} data-map-rotation={appliedRotation} data-map-projection="orthographic" data-map-background="exterior-unknown-hidden">
    <div className="rm-map-3d-scene" ref={host} aria-label="Mặt bằng 3D và vị trí robot" />
    {status === 'ready' && <LiveMapLabels sceneRef={sceneRef} labels={labels} showLabels={showLabels} />}
    {status === 'loading' && <p role="status">Đang dựng bản đồ 3D…</p>}
    {status === 'error' && <p role="alert">Không mở được bản đồ 3D. Hãy dùng chế độ 2D.</p>}
  </div>;
}
