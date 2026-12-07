import { useLayoutEffect, useMemo, useRef } from 'react';
import { Matrix4, Vector3 } from 'three';
import { ChargingStationGlyph } from '../../../features/maps/components/MapChargingStation.jsx';
import { layoutMapLabels } from '../../../features/operations/mapLabelLayout.js';

const stationRadius = 13;

export default function LiveMapLabels({ sceneRef, labels, showLabels }) {
  const overlay = useRef(null);
  const stations = useMemo(() => labels.filter(label => label.kind === 'charger'), [labels]);
  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const { mapRoot, camera, rover, goal } = scene;
    const element = overlay.current;
    const [stationLayer, labelLayer] = element.children;
    const stationRows = stations.map((label, i) => ({ label, node: stationLayer.children[i] }));
    const rows = showLabels ? labels.map((label, i) => ({ label, node: labelLayer.children[i], width: 0, height: 0 })) : [];
    const transform = new Matrix4(), point = new Vector3();
    let measuredWidth = 0;

    const update = () => {
      const w = element.clientWidth, h = element.clientHeight;
      if (!w || !h) return;
      if (w !== measuredWidth) {
        for (const row of rows) row.node.hidden = false;
        for (const row of rows) {
          row.width = row.node.offsetWidth;
          row.height = row.node.offsetHeight;
        }
        measuredWidth = w;
      }
      transform.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mapRoot.matrixWorld);
      const pxPerMetre = w * camera.zoom / (camera.right - camera.left);
      const project = ({ x, y, z }, radius) => {
        point.set(x, y, z).applyMatrix4(transform);
        if (point.z < -1 || point.z > 1) return null;
        return { x: (point.x + 1) * w / 2, y: (1 - point.y) * h / 2, radius: radius * pxPerMetre };
      };
      const reserved = [];
      if (rover.chassis.visible) {
        point.copy(rover.labelBounds.center).applyQuaternion(rover.chassis.quaternion).add(rover.chassis.position);
        reserved.push(project(point, rover.labelBounds.radius));
      }
      if (goal.visible) reserved.push(project(goal.position, goal.scale.x));
      if (scene.chargerRing) reserved.push(project(scene.chargerRing.position, scene.chargerRing.geometry.parameters.outerRadius));
      const stationPins = new Map();
      for (const { label, node } of stationRows) {
        const anchor = project(label, 0);
        node.hidden = !anchor || anchor.x < stationRadius || anchor.x > w - stationRadius
          || anchor.y < stationRadius || anchor.y > h - stationRadius;
        if (node.hidden) continue;
        node.style.transform = `translate(${Math.round(anchor.x - stationRadius)}px, ${Math.round(anchor.y - stationRadius)}px)`;
        stationPins.set(label.id, { ...anchor, radius: stationRadius });
      }
      const candidates = [];
      for (const { label, width, height } of rows) {
        const anchor = label.kind === 'charger' ? stationPins.get(label.id) : project(label, label.radius);
        if (!anchor) continue;
        if (!label.text) reserved.push(anchor);
        else candidates.push({ ...label, ...anchor, width, height });
      }
      const positions = layoutMapLabels(candidates, w, h, reserved.filter(Boolean));
      for (const { label, node } of rows) {
        const position = positions.get(label.id);
        node.hidden = !position;
        if (position) node.style.transform = `translate(${Math.round(position.left)}px, ${Math.round(position.top)}px)`;
      }
    };
    scene.layoutLabels = update;
    update();
    const measureText = () => { measuredWidth = 0; update(); };
    document.fonts?.addEventListener('loadingdone', measureText);
    return () => {
      delete scene.layoutLabels;
      document.fonts?.removeEventListener('loadingdone', measureText);
    };
  }, [labels, sceneRef, showLabels, stations]);

  return <div className="rm-3d-labels" ref={overlay} role="group" aria-label="Nhãn trên bản đồ 3D">
    <div>
      {stations.map(({ id, text, color }) => <span key={id} className="rm-3d-charger-icon" data-charging-station="true"
        style={{ width: stationRadius * 2, height: stationRadius * 2 }} role="img" aria-label={text}>
        <svg aria-hidden="true" viewBox="-14 -14 28 28"><ChargingStationGlyph color={color} /></svg>
      </span>)}
    </div>
    <div>{showLabels && labels.map(label => <span className="rm-3d-label" key={label.id} data-kind={label.kind}>{label.text}</span>)}</div>
  </div>;
}
