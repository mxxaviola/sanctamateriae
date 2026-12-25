import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// ---------------------------------------------------------------
// SETTINGS: the easy things to change
// ---------------------------------------------------------------
const HEAD_COLOR = "#9b9b99";  // the grey of the head
const INK_COLOR = "#17171a";   // the tattoo ink
const TURN_SIDEWAYS = 1.05;    // how far it turns left and right (1.57 = full profile)
const TURN_UP_DOWN = 0.32;     // how far it nods up and down
const SPEED = 5;               // higher = follows the pointer faster

// The tattoos. "Right" and "left" are the head's own right and left,
// so her right cheek is on YOUR left when she faces you.
const TATTOOS = [
  { text: "SANCTA",   side: -1, width: 0.69 },
  { text: "MATERIAE", side:  1, width: 0.86 },
];

// ---------------------------------------------------------------
// THE SCENE: a camera, some lights, and a group that holds the head
// ---------------------------------------------------------------
const stage = document.getElementById("stage");

function showError(error) {
  console.error(error);
  document.getElementById("message").hidden = false;
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
} catch (error) {
  showError(error);
  throw error;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(24, 1, 4, 60);

const room = new THREE.PMREMGenerator(renderer);
scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;

const keyLight = new THREE.DirectionalLight("#ffffff", 1.9);
keyLight.position.set(-2.2, 4, 7);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = keyLight.shadow.camera.bottom = -3.5;
keyLight.shadow.camera.right = keyLight.shadow.camera.top = 3.5;
keyLight.shadow.normalBias = 0.03;
keyLight.shadow.radius = 5;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight("#ffffff", 1.6);
rimLight.position.set(5, 2, -4);
scene.add(rimLight);

const head = new THREE.Group();
scene.add(head);

// ---------------------------------------------------------------
// THE TATTOOS: draw a word on a canvas, then project it on a cheek
// ---------------------------------------------------------------
function drawWord(text) {
  const canvas = document.createElement("canvas");
  const pen = canvas.getContext("2d");
  const font = "300px Tattoo, 'Arial Black', sans-serif";
  pen.font = font;
  canvas.width = Math.ceil(pen.measureText(text).width) + 60;
  canvas.height = 300;
  pen.font = font;
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillStyle = "#ffffff";
  pen.fillText(text, canvas.width / 2, 162);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return { texture, ratio: canvas.height / canvas.width };
}

function addTattoo(mesh, { text, side, width }) {
  const { texture, ratio } = drawWord(text);

  // Shoot a ray at the cheek to find the exact spot on the skin
  const direction = new THREE.Vector3(side * 0.58, 0.0, 0.81).normalize();
  const aim = new THREE.Vector3(side * 0.67, -0.66, 1.0);
  const start = aim.clone().addScaledVector(direction, 5);
  const hit = new THREE.Raycaster(start, direction.clone().negate()).intersectObject(mesh)[0];
  if (!hit) return;

  const facing = new THREE.Object3D();
  facing.lookAt(direction);
  facing.rotateZ(side * 0.16); // tilt it to follow the cheekbone

  const size = new THREE.Vector3(width, width * ratio, 0.45);
  const shape = new DecalGeometry(mesh, hit.point, facing.rotation, size);

  // Lift the ink a hair above the skin, so the skin never covers it
  const points = shape.attributes.position;
  const normals = shape.attributes.normal;
  for (let i = 0; i < points.count; i++) {
    points.setXYZ(
      i,
      points.getX(i) + normals.getX(i) * 0.006,
      points.getY(i) + normals.getY(i) * 0.006,
      points.getZ(i) + normals.getZ(i) * 0.006
    );
  }

  const ink = new THREE.MeshStandardMaterial({
    color: INK_COLOR,
    alphaMap: texture,
    transparent: true,
    opacity: 0.93,
    roughness: 0.6,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const tattoo = new THREE.Mesh(shape, ink);
  tattoo.receiveShadow = true;
  head.add(tattoo);
}

// ---------------------------------------------------------------
// LOAD THE HEAD
// ---------------------------------------------------------------
const MODEL = "assets/head.glb";
const FONT = "assets/archivo-black.woff2";

async function loadHead() {
  const [file] = await Promise.all([
    new GLTFLoader().loadAsync(MODEL),
    new FontFace("Tattoo", `url(${FONT})`).load()
      .then((font) => document.fonts.add(font))
      .catch(() => {}), // without the font, a similar one is used
  ]);

  const skin = new THREE.MeshPhysicalMaterial({
    color: HEAD_COLOR, roughness: 0.48, clearcoat: 0.25, clearcoatRoughness: 0.4,
  });
  for (const part of [...file.scene.children]) {
    part.material = skin;
    part.castShadow = part.receiveShadow = true;
    head.add(part);
    if (part.name === "Head") {
      part.updateMatrixWorld();
      TATTOOS.forEach((tattoo) => addTattoo(part, tattoo));
    }
  }
  document.documentElement.dataset.ready = "yes";
}
loadHead().catch(showError);

// ---------------------------------------------------------------
// FOLLOW THE POINTER
// ---------------------------------------------------------------
const target = { x: 0, y: 0 }; // from -1 to 1, 0 is the middle of the screen

window.addEventListener("pointermove", (event) => {
  target.x = (event.clientX / window.innerWidth) * 2 - 1;
  target.y = (event.clientY / window.innerHeight) * 2 - 1;
});

// Face forward again when the pointer leaves the page
document.documentElement.addEventListener("pointerleave", () => {
  target.x = 0;
  target.y = 0;
});

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height);
  camera.aspect = width / height;
  // Step back on narrow screens so the whole head always fits
  camera.position.set(0, -0.30, Math.max(12.2, 9.2 / camera.aspect));
  camera.lookAt(0, -0.30, 0);
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const ease = 1 - Math.exp(-SPEED * Math.min(clock.getDelta(), 0.1));
  head.rotation.y += (target.x * TURN_SIDEWAYS - head.rotation.y) * ease;
  head.rotation.x += (target.y * TURN_UP_DOWN - head.rotation.x) * ease;
  renderer.render(scene, camera);
});
