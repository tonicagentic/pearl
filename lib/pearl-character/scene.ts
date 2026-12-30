import {
  Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshPhongMaterial, OrthographicCamera, PlaneGeometry,
  Scene, ShaderMaterial, SphereGeometry, Vector3,
} from "three";
import { colors, type Character } from "./config.ts";
import { dressPearl, hatTilt } from "./accessories.ts";
import { pearlShape as shape } from "./shape.ts";

function shellGeometry() {
  const geometry = new SphereGeometry(1, 96, 64);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const angle = Math.atan2(y, x);
    const r = shape.radius(angle, Math.hypot(x, y));
    p.setXYZ(i, r * Math.cos(angle), r * Math.sin(angle), p.getZ(i));
  }
  geometry.computeVertexNormals();
  // SphereGeometry duplicates vertices along the back/front seam and poles.
  // Average those normals to avoid a glint splitting in two as Pearl turns.
  const n = geometry.attributes.normal;
  const normal = new Vector3();
  for (let row = 0; row <= 64; row++) {
    const start = row * 97;
    const stride = row === 0 || row === 64 ? 1 : 96;
    normal.set(0, 0, 0);
    for (let i = start; i <= start + 96; i += stride) {
      normal.add(new Vector3().fromBufferAttribute(n, i));
    }
    normal.normalize();
    for (let i = start; i <= start + 96; i += stride) n.setXYZ(i, normal.x, normal.y, normal.z);
  }
  return geometry;
}

// Analytic studio softboxes and a thin-film tint. No environment textures,
// refraction pass, or device-specific tone mapping required on native GL.
function shellMaterial(character: Character) {
  const hat = character.headwear;
  const tilt = hat === "beanie" || hat === "cap" || hat === "cowboy" ? hatTilt[hat] : 0;
  const angle = Math.PI / 2 + tilt;
  return new ShaderMaterial({
    uniforms: {
      base: { value: new Color(colors[character.color]) },
      hatAxis: { value: new Vector3(Math.cos(angle), Math.sin(angle), 0) },
      hatEdge: { value: tilt ? shape.radius(angle) - (hat === "beanie" ? 0.34 : 0.30) : 2 },
      headphones: { value: Number(character.headwear === "headphones") },
    },
    // The soft highlights vary slowly over the dense shell. Evaluate them
    // per vertex so mobile fill cost stays low even at high pixel ratios.
    vertexShader: `
      uniform vec3 base;
      uniform vec3 hatAxis;
      uniform float hatEdge, headphones;
      varying vec4 tint;
      void main() {
        vec3 n = normalize(normalMatrix * mix(normal, position, .42));
        float fresnel = 1. - max(n.z, 0.);
        float key = dot(n, normalize(vec3(-.48, .72, .54)));
        float wrap = .5 + .5 * key;
        vec3 light = mix(vec3(.67,.68,.77), vec3(1.11,1.09,1.07), wrap);
        vec3 pearl = base * light;
        pearl = mix(pearl, vec3(1.), .135 * (1. - fresnel));
        vec3 nacre = cos(vec3(0.,2.1,4.2) + 8. * fresnel + n.x * 1.8 - n.y * 2.);
        pearl += .009 * nacre;
        pearl -= .095 * smoothstep(.22, 1., fresnel);
        pearl += .055 * pow(fresnel, 2.);
        vec3 h = n - normalize(vec3(-.58, .59, .53));
        float u = (h.x + h.y) * .707;
        float v = (h.x - h.y) * .707;
        float box = 84. * u*u + 8. * v*v + 10. * h.z*h.z;
        float reflection = exp(-box);
        pearl += vec3(1.,.94,.94) * reflection * .245;
        float fill = max(0., dot(n, normalize(vec3(.92, -.09, .35))));
        pearl += vec3(.84,.94,1.) * pow(fill, 52.) * .085;
        float hat = smoothstep(hatEdge - .1, hatEdge + .09, dot(position, hatAxis));
        float cups = smoothstep(.66, .98, abs(position.x)) * (1. - smoothstep(.23,.5,abs(position.y-.08)));
        pearl *= 1. - .24 * hat - .3 * cups * headphones;
        tint = vec4(1.055 * pow(max(pearl,vec3(0.)), vec3(1./2.4)) - .055, 1.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec4 tint;
      void main() {
        gl_FragColor = tint;
      }`,
  });
}

function contactShadow() {
  const shadow = new Mesh(new PlaneGeometry(2.35, 0.28), new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { opacity: { value: 0.33 } },
    vertexShader: `
      varying vec2 point;
      void main() {
        point = 2. * uv - 1.;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float opacity;
      varying vec2 point;
      void main() {
        gl_FragColor = vec4(.25, .23, .35, opacity * exp(-5. * dot(point,point)));
      }`,
  }));
  shadow.position.set(0, -1.095, -1.3);
  shadow.renderOrder = -1;
  return shadow;
}

export function createPearlScene(character: Character) {
  const scene = new Scene();
  // Leave room for the crown at the top of a playful bounce, keeping
  // the same framing when switching hats.
  const camera = new OrthographicCamera(-1.4, 1.4, 1.56, -1.24, 0.1, 10);
  camera.position.z = 5;
  const body = new Group();
  const shadow = contactShadow();
  scene.add(body, shadow);
  body.add(new Mesh(shellGeometry(), shellMaterial(character)));
  const eyes = [-1, 1].map((side) => {
    const eye = new Mesh(new SphereGeometry(1, 24, 16), new MeshPhongMaterial({
      color: 0x171619, emissive: 0x0e0e0f, specular: 0x444345, shininess: 40,
    }));
    eye.position.set(side * 0.19, 0.235, shape.front(side * 0.19, 0.235) + 0.017);
    eye.scale.set(0.091, 0.139, 0.067);
    eye.rotation.set(-0.23, side * 0.18, 0);
    body.add(eye);
    return eye;
  });
  dressPearl(body, shape, character);
  const key = new DirectionalLight(0xfff9f1, 2.1);
  key.position.set(-4, 6, 3);
  const rim = new DirectionalLight(0xe2eaff, 1.1);
  rim.position.set(4, 2, -2);
  scene.add(key, rim, new HemisphereLight(0xfffcfa, 0xc4c6e3, 1.6));

  function dispose() {
    scene.traverse((node) => {
      if (node instanceof Mesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
  }
  return { scene, camera, body, eyes, shadow, dispose };
}
