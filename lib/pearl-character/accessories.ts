import {
  CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute,
  Group, LatheGeometry, Mesh, MeshPhongMaterial, Shape, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector2, Vector3,
} from "three";
import type { Character } from "./config.ts";
import type { PearlShape } from "./shape.ts";

type Point = [number, number, number];
const pi = Math.PI;

// Keep the brim and its shadow on the shell at the same angle.
export const hatTilt = { cap: 0.39, beanie: -0.38, cowboy: -0.09 };

function finish(color: number, shine = 0.14) {
  return new MeshPhongMaterial({
    color, shininess: 32, specular: new Color(shine, shine, shine),
    side: DoubleSide,
  });
}

function oval(parent: Group, material: MeshPhongMaterial, center: Point, radii: Point) {
  const mesh = new Mesh(new SphereGeometry(1, 32, 20), material);
  mesh.position.set(...center);
  mesh.scale.set(...radii);
  parent.add(mesh);
  return mesh;
}

function cord(parent: Group, material: MeshPhongMaterial, radius: number, points: Point[]) {
  const path = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  const mesh = new Mesh(new TubeGeometry(path, points.length * 5, radius, 8), material);
  parent.add(mesh);
  return mesh;
}

function glasses(body: Group, shape: PearlShape) {
  const frame = finish(0x6a351d, 0.48);
  const gold = finish(0xcd9755, 0.72);
  const z = shape.front(0, 0.235) + 0.095;
  for (const side of [-1, 1]) {
    const lens = new Mesh(new TorusGeometry(0.242, 0.014, 10, 52), frame);
    lens.position.set(side * 0.302, 0.23, z);
    lens.rotation.y = side * 0.11;
    body.add(lens);
    oval(body, gold, [side * 0.56, 0.27, z - 0.027], [0.036, 0.027, 0.027]);
    cord(body, frame, 0.014, [
      [side * 0.56, 0.27, z - 0.025],
      [side * 0.61, 0.27, z - 0.07],
      [side * 0.67, 0.24, shape.front(side * 0.67, 0.24) - 0.025],
    ]);
  }
  cord(body, gold, 0.017, [[-0.08, 0.28, z], [0, 0.32, z + 0.04], [0.08, 0.28, z]]);
}

function headphones(body: Group, shape: PearlShape) {
  const silver = finish(0xcac6c2, 0.72);
  const lining = finish(0x887f76, 0.08);
  const cushion = finish(0xe7dfd5, 0.12);
  const band = (lift: number): Point[] => Array.from({ length: 17 }, (_, i) => {
    const a = (i + 0.8) / 17.6 * pi;
    const r = 1.109 + lift + (shape.radius(a) - 1) * 0.28;
    return [r * Math.cos(a), r * Math.sin(a) + 0.045, 0];
  });
  cord(body, silver, 0.038, band(0));
  cord(body, lining, 0.079, band(-0.035).slice(3, -3));
  cord(body, cushion, 0.071, band(0.018).slice(2, -2));
  for (const side of [-1, 1]) {
    const ear = new Group();
    const radius = shape.radius(side < 0 ? pi - 0.085 : 0.085);
    ear.position.set(side * (radius - 0.041), 0.085, 0.15);
    ear.rotation.z = side * 0.12;
    ear.rotation.y = -side * 0.22;
    body.add(ear);
    oval(ear, lining, [0, 0, 0], [0.144, 0.38, 0.353]);
    oval(ear, cushion, [-side * 0.064, 0, 0], [0.124, 0.38, 0.347]);
    oval(ear, silver, [side * 0.077, 0, 0], [0.151, 0.386, 0.349]);
    oval(ear, silver, [side * 0.18, 0, 0], [0.065, 0.299, 0.267]);
  }
}

function hat(body: Group, shape: PearlShape, style: "cap" | "beanie") {
  const knit = style === "beanie";
  const hat = new Group();
  const angle = pi / 2 + hatTilt[style];
  const r = shape.radius(angle) - 0.197;
  hat.position.set(r * Math.cos(angle), r * Math.sin(angle), 0.032);
  hat.rotation.z = angle - pi / 2;
  hat.rotation.x = 0.09;
  body.add(hat);
  const fabric = finish(knit ? 0xeee1cd : 0x304734, 0.037);
  const trim = finish(knit ? 0xfff3dd : 0x243929, 0.025);
  const crown = new SphereGeometry(1, 112, 32, 0, 2 * pi, 0, pi / 2);
  const pos = crown.attributes.position;
  // Flute the knit crown directly in the mesh instead of drawing a mesh
  // per rib. The rolled cuff has a tighter stitch and a softer edge.
  if (knit) {
    const yarn: number[] = [];
    fabric.vertexColors = true;
    for (let i = 0; i < pos.count; i++) {
      const raised = i % 113 % 2;
      const bump = 1 + 0.014 * (raised ? 1 : -1);
      const luma = raised ? 1.17 : 0.76;
      yarn.push(luma, luma, luma);
      pos.setXYZ(i, pos.getX(i) * bump, pos.getY(i), pos.getZ(i) * bump);
    }
    crown.setAttribute("color", new Float32BufferAttribute(yarn, 3));
    crown.computeVertexNormals();
  }
  const dome = new Mesh(crown, fabric);
  dome.scale.set(0.602, knit ? 0.478 : 0.441, 0.64);
  hat.add(dome);
  if (knit) {
    const cuff = new TorusGeometry(0.575, 0.085, 16, 144);
    const p = cuff.attributes.position;
    const yarn: number[] = [];
    trim.vertexColors = true;
    for (let i = 0; i < p.count; i++) {
      const raised = i % 145 % 2;
      const bump = 1 + 0.012 * (raised ? 1 : -1);
      const luma = raised ? 1.14 : 0.68;
      yarn.push(luma, luma, luma);
      p.setXYZ(i, p.getX(i) * bump, p.getY(i) * bump, p.getZ(i));
    }
    cuff.setAttribute("color", new Float32BufferAttribute(yarn, 3));
    cuff.computeVertexNormals();
    const band = new Mesh(cuff, trim);
    band.rotation.x = pi / 2;
    band.scale.set(1, 1.075, 1.46);
    band.position.y = 0.034;
    hat.add(band);
  } else {
    const brim = oval(hat, fabric, [-0.18, 0.018, 0.477], [0.662, 0.058, 0.434]);
    brim.rotation.set(0.1, 0.36, 0.065);
    oval(hat, trim, [0, 0.44, 0], [0.062, 0.032, 0.062]);
    for (const a of [-1.27, -0.31, 0.65]) {
      cord(hat, trim, 0.006, Array.from({ length: 9 }, (_, i) => {
        const t = pi * i / 16;
        return [0.602 * Math.sin(a) * Math.cos(t), 0.441 * Math.sin(t), 0.64 * Math.cos(a) * Math.cos(t)];
      }));
    }
  }
}

function cowboyHat(body: Group) {
  const stetson = new Group();
  stetson.position.set(0.06, 0.77, 0.205);
  stetson.rotation.set(0.09, -0.12, hatTilt.cowboy);
  body.add(stetson);
  const felt = finish(0xb9743f, 0.045);
  const leather = finish(0x582a1b, 0.09);

  // Curl the brim up at both sides and dip the front over the forehead.
  const brim = oval(stetson, felt, [0, 0, 0], [1.04, 1, 0.91]);
  const p = brim.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    p.setY(i, p.getY(i) * 0.048 + 0.26 * x ** 4 - 0.035 * p.getZ(i));
  }
  brim.geometry.computeVertexNormals();
  cord(stetson, finish(0x854729, 0.04), 0.014, Array.from({ length: 49 }, (_, i) => {
    const a = i * pi / 24;
    return [1.04 * Math.cos(a), 0.26 * Math.cos(a) ** 4 - 0.035 * Math.sin(a), 0.91 * Math.sin(a)];
  }));

  // A rolled shoulder and a pressed-in centre give the felt its crease.
  const profile = [
    [0.63, 0], [0.57, 0.17], [0.51, 0.42], [0.47, 0.47], [0.4, 0.48],
    [0.34, 0.45], [0.3, 0.39], [0, 0.37],
  ].map(([r, y]) => new Vector2(r, y));
  const dome = new LatheGeometry(profile, 64);
  const vertex = dome.attributes.position;
  for (let i = 0; i < vertex.count; i++) {
    const y = vertex.getY(i);
    vertex.setY(i, y * (1 - vertex.getZ(i) ** 2));
  }
  dome.computeVertexNormals();
  stetson.add(new Mesh(dome, felt));
  const band = new Mesh(new CylinderGeometry(0.583, 0.625, 0.118, 64), leather);
  band.position.y = 0.105;
  stetson.add(band);
  oval(stetson, finish(0xe5aa4b, 0.64), [0, 0.105, 0.61], [0.104, 0.079, 0.032]);
  oval(stetson, finish(0x25998d), [0, 0.105, 0.64], [0.066, 0.049, 0.022]);
}

function crown(body: Group) {
  const tiara = new Group();
  tiara.position.set(-0.17, 0.9, 0.19);
  tiara.rotation.set(0.1, 0.14, 0.18);
  body.add(tiara);
  const gold = finish(0xf5b639, 0.68);
  const band = new CylinderGeometry(0.405, 0.34, 0.35, 60, 1, true);
  const p = band.attributes.position;
  // The top ring has six points, ten segments apart, plus a seam vertex.
  for (let i = 0; i < p.count; i++) {
    p.setY(i, p.getY(i) < 0 ? 0 : 0.15 + Math.abs(i % 10 - 5) * 0.04);
    if (i < 60 && i % 10 === 0) {
      oval(tiara, gold, [p.getX(i), 0.35, p.getZ(i)], [0.042, 0.042, 0.042]);
    }
  }
  band.computeVertexNormals();
  tiara.add(new Mesh(band, gold));
  const rim = new Mesh(new TorusGeometry(0.345, 0.033, 10, 48), gold);
  rim.rotation.x = pi / 2;
  tiara.add(rim);
  oval(tiara, finish(0xc72c58, 0.6), [0, 0.125, 0.369], [0.062, 0.081, 0.033]);
}

function catEars(body: Group) {
  const fur = finish(0x41394a, 0.055);
  const pink = finish(0xf19ba6, 0.04);
  const path = new Shape();
  path.moveTo(-0.3, 0);
  path.quadraticCurveTo(-0.16, 0.32, 0.11, 0.48);
  path.quadraticCurveTo(0.22, 0.55, 0.25, 0.42);
  path.quadraticCurveTo(0.3, 0.13, 0.24, -0.09);
  path.closePath();
  const ear = new ExtrudeGeometry(path, {
    depth: 0.17, bevelSegments: 5, bevelThickness: 0.085, bevelSize: 0.044,
  });
  for (const side of [-1, 1]) {
    const outer = new Mesh(ear, fur);
    outer.position.set(side * 0.57, 0.62, -0.075);
    outer.scale.x = side;
    outer.rotation.y = side * 0.2;
    body.add(outer);
    const inner = new Mesh(ear, pink);
    inner.position.set(0.044, 0.065, 0.232);
    inner.scale.set(0.68, 0.68, 0.13);
    outer.add(inner);
  }
}

function sprout(body: Group) {
  const stem = finish(0x447935, 0.045);
  cord(body, stem, 0.026, [[0, 0.94, 0.08], [0.01, 1.045, 0.08], [-0.025, 1.13, 0.065]]);
  for (const side of [-1, 1]) {
    const leaf = oval(body, finish(side < 0 ? 0x64a847 : 0x94c845, 0.08),
      [side * 0.18 - 0.02, 1.165, 0.07], [0.227, 0.092, 0.07]);
    leaf.rotation.z = side < 0 ? -0.27 : 0.42;
    const p = leaf.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      p.setY(i, p.getY(i) * Math.sqrt(1 - x * x) - 0.45 * x * x);
    }
    leaf.geometry.computeVertexNormals();
  }
}

export function dressPearl(body: Group, shape: PearlShape, character: Character) {
  if (character.glasses) glasses(body, shape);
  switch (character.headwear) {
    case "none": return;
    case "headphones": return headphones(body, shape);
    case "cap":
    case "beanie": return hat(body, shape, character.headwear);
    case "cowboy": return cowboyHat(body);
    case "crown": return crown(body);
    case "cat-ears": return catEars(body);
    case "sprout": return sprout(body);
  }
}
