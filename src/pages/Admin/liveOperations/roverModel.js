import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// The pose is at the midpoint of the axles, with the camera facing local +X.
export function createRoverModel(displayLength) {
  const chassis = new THREE.Group();
  const finishes = {
    frame: ['#252a32', .52, .42], rubber: ['#171a1e', .86, .03],
    lid: ['#383d47', .45, .25], red: ['#fc3041', .42, .04],
    alloy: ['#dce2e6', .36, .48], hub: ['#eaedec', .55, .09], blue: ['#1756de', .42, .16],
    board: ['#187058', .66, .1], glass: ['#101d2b', .15, .32],
  };
  const batches = new Map();
  function part(finish, geometry, x, y, z) {
    geometry.translate(x, y, z);
    if (!batches.has(finish)) batches.set(finish, []);
    batches.get(finish).push(geometry);
  }
  function box(finish, x, y, z, length, height, width, bevel = .012) {
    part(finish, new RoundedBoxGeometry(length, height, width, 1, bevel), x, y, z);
  }
  function cylinder(finish, x, y, z, radius, height, axis = 'y') {
    const geometry = new THREE.CylinderGeometry(radius, radius, height, 24);
    if (axis === 'z') geometry.rotateX(Math.PI / 2);
    if (axis === 'x') geometry.rotateZ(-Math.PI / 2);
    part(finish, geometry, x, y, z);
  }
  function cable(finish, radius, points) {
    const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    part(finish, new THREE.TubeGeometry(path, 12, radius, 6, false), 0, 0, 0);
  }

  // The red rear container projects past the chassis. Its black inset lid sits
  // inside an overhanging red lip, visible even from a steep map camera angle.
  box('red', -.755, .354, 0, .595, .61, .638, .037);
  box('red', -.755, .664, 0, .65, .075, .68, .025);
  box('lid', -.755, .702, 0, .584, .028, .604, .022);

  box('frame', .028, .211, 0, 1.18, .083, .69, .021);
  box('frame', .02, .303, 0, 1.12, .034, .64);
  box('frame', .058, .491, 0, .67, .035, .62, .026);
  for (const x of [-.24, .35]) {
    for (const z of [-.266, .266]) {
      cylinder('alloy', x, .396, z, .018, .159);
      cylinder('alloy', x, .512, z, .023, .009);
    }
  }
  box('board', .015, .343, 0, .59, .02, .472);
  box('board', .05, .395, 0, .45, .016, .378);
  box('frame', .06, .416, .02, .18, .036, .15);
  for (const x of [-.12, .01]) {
    box('alloy', x, .413, .178, .084, .031, .057, .004);
    box('rubber', x, .414, .208, .061, .012, .004, .002);
  }
  cable('rubber', .011, [[-.24,.35,.21],[-.12,.31,.28],[.23,.31,.27],[.47,.42,.17]]);
  cable('red', .008, [[-.27,.347,.215],[-.13,.32,.29],[.02,.33,.262],[.12,.385,.17]]);
  cable('rubber', .014, [[.52,.451,.18],[.51,.415,.25],[.27,.32,.29],[-.08,.318,.27],[-.18,.387,.14]]);

  // Fan enclosure and the raised circular LiDAR turret.
  box('frame', -.144, .56, 0, .218, .108, .248);
  cylinder('rubber', -.144, .615, 0, .069, .006);
  for (let i = -2; i <= 2; i++) box('lid', -.144, .619, i * .024, .127 - Math.abs(i) * .02, .005, .009, .002);
  box('frame', .155, .555, 0, .242, .09, .26);
  cylinder('rubber', .155, .609, 0, .105, .04);
  cylinder('glass', .155, .669, 0, .124, .1);
  cylinder('frame', .155, .631, 0, .125, .009);
  cylinder('lid', .155, .725, 0, .126, .018);

  // Forward silver camera bar and side-facing ultrasonic transducers.
  box('frame', .497, .362, 0, .079, .16, .19);
  box('alloy', .514, .453, 0, .118, .142, .418, .023);
  for (let i = -3; i <= 3; i++) box('lid', .508, .525, i * .024, .071, .004, .009, .002);
  box('frame', .576, .451, 0, .014, .087, .369, .006);
  for (const z of [-.122, 0, .122]) cylinder('glass', .588, .451, z, .032, .014, 'x');
  box('blue', .027, .293, .333, .265, .15, .039, .018);
  for (const x of [-.036, .09]) {
    cylinder('alloy', x, .311, .366, .045, .052, 'z');
    cylinder('rubber', x, .311, .394, .031, .006, 'z');
  }

  // Each wheel has a light spoked hub and handed, diagonal Mecanum rollers.
  const wheelRadius = .162;
  for (const x of [-.377, .444]) {
    for (const side of [-1, 1]) {
      const z = side * .345;
      cylinder('frame', x, wheelRadius, z, .108, .108, 'z');
      const outerZ = z + side * .064;
      const rim = new THREE.TorusGeometry(.092, .016, 8, 32);
      part('hub', rim, x, wheelRadius, outerZ);
      const sweep = Math.sign(x);
      const fork = new THREE.Shape();
      fork.moveTo(.075, -.025 * sweep);
      fork.bezierCurveTo(.105, -.031 * sweep, .125, -.008 * sweep, .14, .026 * sweep);
      fork.quadraticCurveTo(.154, .056 * sweep, .13, .061 * sweep);
      fork.quadraticCurveTo(.118, .063 * sweep, .108, .045 * sweep);
      fork.quadraticCurveTo(.096, .022 * sweep, .075, .021 * sweep);
      fork.closePath();
      const holder = new THREE.ExtrudeGeometry(fork, {
        depth: .015, bevelThickness: .005, bevelSize: .004, bevelSegments: 2, curveSegments: 5,
      });
      for (let index = 0; index < 8; index++) {
        const angle = index * Math.PI / 4;
        const dx = Math.cos(angle), dy = Math.sin(angle);
        const spoke = new THREE.BoxGeometry(.069, .024, .018).rotateZ(angle);
        part('hub', spoke, x + dx * .064, wheelRadius + dy * .064, outerZ);
        const direction = new THREE.Vector3(-dy, dx, Math.sign(x) * side * .95).normalize();
        const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
        const roller = new THREE.SphereGeometry(1, 12, 8);
        roller.scale(.039, .095, .04).applyQuaternion(tilt);
        const center = new THREE.Vector3(x + dx * .123, wheelRadius + dy * .123, z);
        part('rubber', roller, center.x, center.y, center.z);
        part('hub', holder.clone().rotateZ(angle), x, wheelRadius, outerZ - .008);
      }
      holder.dispose();
      cylinder('alloy', x, wheelRadius, outerZ, .043, .02, 'z');
      cylinder('frame', x, wheelRadius, outerZ + side * .013, .016, .008, 'z');
    }
  }

  // Bake the stationary pieces into one draw call per finish, including all
  // four wheels. Telemetry only moves the group or changes its palette.
  const paints = [];
  for (const [finish, geometries] of batches) {
    const [color, roughness, metalness] = finishes[finish];
    const triangles = geometries.map(g => g.index ? g.toNonIndexed() : g);
    const mesh = new THREE.Mesh(mergeGeometries(triangles), new THREE.MeshStandardMaterial({ color, roughness, metalness }));
    chassis.add(mesh);
    const normal = mesh.material.color.clone();
    const stale = normal.clone().lerp(new THREE.Color('#8391a0'), .74);
    paints.push({ material: mesh.material, normal, stale });
    for (const geometry of new Set([...geometries, ...triangles])) geometry.dispose();
  }
  const bounds = new THREE.Box3().setFromObject(chassis);
  chassis.scale.setScalar(displayLength / (bounds.max.x - bounds.min.x));
  chassis.updateMatrix();
  const shadowGeometry = new THREE.CircleGeometry(1, 32);
  const vertexCount = shadowGeometry.getAttribute('position').count;
  const shadowColors = new Float32Array(vertexCount * 4).fill(1);
  for (let i = 0; i < vertexCount; i++) shadowColors[i * 4 + 3] = i === 0 ? .27 : 0;
  shadowGeometry.setAttribute('color', new THREE.BufferAttribute(shadowColors, 4));
  const shadow = new THREE.Mesh(shadowGeometry, new THREE.MeshBasicMaterial({
    color: '#263447', transparent: true, vertexColors: true, depthWrite: false,
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.set(.95, .47, 1);
  shadow.position.x = -.19;
  chassis.add(shadow);
  return {
    chassis,
    labelBounds: bounds.getBoundingSphere(new THREE.Sphere()).applyMatrix4(chassis.matrix),
    setLive(live) {
      for (const { material, normal, stale } of paints) material.color.copy(live ? normal : stale);
    },
  };
}
