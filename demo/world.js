// world.js - the 3D scene: flat grass, one runway, a few boxy buildings, sky and a camera that follows the plane.
// A made-up airport; no real map data.
import * as THREE from 'three';

export function makeWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8fc1ea);              // sky blue
  scene.fog = new THREE.Fog(0x8fc1ea, 800, 6000);             // far things fade into the sky
  scene.add(new THREE.HemisphereLight(0xdcebff, 0x55663a, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(300, 600, 200);
  scene.add(sun);

  // grass: one big flat square
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(20000, 20000), new THREE.MeshLambertMaterial({ color: 0x5f8a3c }));
  grass.rotation.x = -Math.PI / 2;
  scene.add(grass);

  // runway 36 (pointing north): 900 m long, 30 m wide, centre line dashes
  const runway = new THREE.Mesh(new THREE.PlaneGeometry(30, 900), new THREE.MeshLambertMaterial({ color: 0x3a3d40 }));
  runway.rotation.x = -Math.PI / 2;
  runway.position.set(0, 0.05, -250);
  scene.add(runway);
  const dash = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (let z = 180; z > -680; z -= 40) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 18), dash);
    d.rotation.x = -Math.PI / 2;
    d.position.set(0, 0.1, z);
    scene.add(d);
  }

  // a few hangars and a tower so you can see yourself moving
  const boxes = [[-60, 12, 20, 30, 0xb8bcc2], [-60, 60, 20, 30, 0xb8bcc2], [-50, -120, 8, 24, 0xe0dccf], [70, -400, 40, 12, 0x9a7b5b]];
  for (const [x, z, w, h, color] of boxes) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), new THREE.MeshLambertMaterial({ color }));
    b.position.set(x, h / 2, z);
    scene.add(b);
  }
  // scattered "trees" (green boxes) out in the fields, placed with a fixed pattern so every visit looks the same
  const treeMat = new THREE.MeshLambertMaterial({ color: 0x2f5a2a });
  for (let i = 0; i < 300; i++) {
    const x = ((i * 7919) % 4000) - 2000, z = ((i * 104729) % 4000) - 2000;
    if (Math.abs(x) < 80 && z < 300 && z > -800) continue;   // keep the runway clear
    const t = new THREE.Mesh(new THREE.BoxGeometry(8, 14, 8), treeMat);
    t.position.set(x, 7, z);
    scene.add(t);
  }

  const camera = new THREE.PerspectiveCamera(60, 1, 0.5, 20000);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  }

  // chase camera: behind and a little above the plane, looking at it
  function follow(model) {
    const behind = new THREE.Vector3(0, 5, 22).applyQuaternion(model.quaternion);
    behind.y = Math.max(behind.y, 3);
    camera.position.copy(model.position).add(behind);
    camera.lookAt(model.position.x, model.position.y + 2, model.position.z);
  }

  return { renderer, scene, camera, resize, follow };
}
