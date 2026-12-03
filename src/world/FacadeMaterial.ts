import * as THREE from 'three/webgpu';
import { abs, attribute, color, float, floor, fract, fwidth, mix, sin, smoothstep, step, vec3, type uniform } from 'three/tsl';

export type FacadeUniform = ReturnType<typeof uniform<'float'>>;
type Scalar = ReturnType<typeof attribute<'vec4'>>['x'];

export const FACADE_ROLE = { residential: 0, retail: 1, office: 2, industrial: 3, civic: 4 } as const;
export const FACADE_FINISH = { plaster: 0, brick: 1, stone: 2, concrete: 3, metal: 4, wood: 5 } as const;
export const UPPER_OPENING = [0.24, 0.27, 0.11, 0.23, 0.25] as const;

// Packed per-vertex data. On a wall: bay coordinate, storey coordinate, height
// above grade in metres, total bays. The roof uses metric coordinates and role -1.
export function makeFacadeMaterial(night: FacadeUniform, wet: FacadeUniform): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial();
  const base = attribute('color', 'vec3');
  const panel = attribute('facade', 'vec4');
  const style = attribute('architecture', 'vec4'); // role, finish, stable seed, primary elevation
  const role = style.x;
  const finish = style.y;
  // A nominally constant varying can differ by an ulp across a triangle. Snap
  // the seed and bay count before hashes/floor to avoid speckled glass or doors.
  const seed = floor(style.z.mul(4095).add(0.5)).div(4095);
  const bayCount = floor(panel.w.add(0.5));
  const front = style.w;
  const roof = float(1).sub(step(0, role));
  const retail = float(1).sub(step(0.1, abs(role.sub(FACADE_ROLE.retail))));
  const office = float(1).sub(step(0.1, abs(role.sub(FACADE_ROLE.office))));
  const industry = float(1).sub(step(0.1, abs(role.sub(FACADE_ROLE.industrial))));
  const civic = step(3.5, role);
  const masonry = step(0.5, finish).mul(float(1).sub(step(2.5, finish)));
  const sheet = step(3.5, finish);
  const u = fract(panel.x);
  const v = fract(panel.y);
  const g = panel.z;
  const ground = float(1).sub(step(0, panel.y));
  const aau = fwidth(panel.x).clamp(0.001, 0.18);
  const aav = fwidth(panel.y).clamp(0.001, 0.18);
  const aag = fwidth(g).clamp(0.003, 0.28);
  const lo = (limit: Scalar, value: Scalar, aa: Scalar) =>
    smoothstep(limit.sub(aa), limit.add(aa), value);
  const hi = (limit: Scalar, value: Scalar, aa: Scalar) =>
    float(1).sub(lo(limit, value, aa));
  const interval = (min: Scalar, max: Scalar, value: Scalar, aa: Scalar) =>
    lo(min, value, aa).mul(hi(max, value, aa));
  const cellHash = fract(sin(floor(panel.x).mul(13.31).add(floor(panel.y).mul(37.79)).add(seed.mul(63.53))).mul(15473.21));
  const rowHash = fract(sin(floor(panel.y).mul(21.9).add(seed.mul(32.13))).mul(7331.36));
  const groundShop = retail.mul(mix(float(0.22), float(1), front));
  const jamb = float(UPPER_OPENING[0]).add(retail.mul(0.03)).sub(office.mul(0.13)).sub(industry.mul(0.01)).add(civic.mul(0.01));
  const sill = float(0.20).sub(office.mul(0.04)).add(industry.mul(0.28));
  const lintel = float(0.78).add(office.mul(0.11)).sub(industry.mul(0.025));
  const upperOpening = interval(jamb, float(1).sub(jamb), u, aau).mul(interval(sill, lintel, v, aav));
  const upperGlass = interval(jamb.add(0.025), float(0.975).sub(jamb), u, aau)
    .mul(interval(sill.add(0.045), lintel.sub(0.036), v, aav));

  const portalBay = float(1).sub(step(0.1, abs(floor(panel.x).sub(floor(bayCount.mul(0.5)))))).mul(front);
  const gJamb = mix(float(0.27), float(0.085), groundShop.max(office.mul(0.7)));
  const gBottom = mix(float(0.85), float(0.24), groundShop).add(industry.mul(0.42));
  const gTop = float(2.48).add(groundShop.mul(0.3)).add(office.mul(0.45));
  const doorJamb = mix(float(0.31), float(0.115), industry);
  const doorMask = interval(doorJamb, float(1).sub(doorJamb), u, aau).mul(interval(float(0.035), float(2.42), g, aag));
  const doorGlass = interval(doorJamb.add(0.035), float(0.965).sub(doorJamb), u, aau)
    .mul(interval(float(0.23), float(2.34), g, aag)).mul(float(1).sub(industry));
  const displayMask = interval(gJamb, float(1).sub(gJamb), u, aau).mul(interval(gBottom, gTop, g, aag));
  const displayGlass = interval(gJamb.add(0.02), float(0.98).sub(gJamb), u, aau)
    .mul(interval(gBottom.add(0.085), gTop.sub(0.075), g, aag));
  const opening = mix(upperOpening, mix(displayMask, doorMask, portalBay), ground).mul(float(1).sub(roof));
  const glass = mix(upperGlass, mix(displayGlass, doorGlass, portalBay), ground).mul(float(1).sub(roof));
  const mullion = hi(float(0.012), abs(u.sub(0.5)), aau).mul(mix(float(1).sub(industry), groundShop.max(office), ground));
  const transom = mix(hi(float(0.016), abs(v.sub(0.62)), aav).mul(float(1).sub(office).mul(float(1).sub(industry))),
    hi(float(0.024), abs(g.sub(2.05)), aag).mul(groundShop.max(office)), ground);
  const glazing = glass.mul(float(1).sub(mullion.max(transom)));

  const panelFoot = hi(float(0.06), v, aav).mul(float(1).sub(ground));
  const stringcourse = interval(float(0.025), float(0.06), v, aav).mul(float(1).sub(ground));
  const corner = hi(float(0.085), panel.x.min(panel.w.sub(panel.x)), aau).mul(float(1).sub(office.mul(0.55)));
  const plinth = hi(float(0.47), g, aag).mul(ground);
  const shopBand = interval(float(2.87), float(3.24), g, aag).mul(groundShop).mul(ground);
  const bayJoint = hi(float(0.012), u.min(float(1).sub(u)), aau);
  const reveal = interval(jamb.sub(0.04), float(1.04).sub(jamb), u, aau)
    .mul(interval(sill.sub(0.043), sill.sub(0.009), v, aav)).mul(float(1).sub(ground)).mul(float(1).sub(office));
  const shutter = interval(float(0.125), float(0.222), u.min(float(1).sub(u)), aau)
    .mul(interval(float(0.23), float(0.77), v, aav)).mul(float(1).sub(ground))
    .mul(float(1).sub(step(0.5, role))).mul(step(0.67, seed));
  const louver = hi(float(0.16), fract(v.mul(19)), fwidth(panel.y).mul(19).clamp(0.002, 0.34));

  // Coarse mortar remains visible farther away. Derivative fades keep the fine
  // joints, seams and panes from strobing when subpixel.
  const brickRows = panel.y.mul(mix(float(13), float(7), step(1.5, finish)));
  const rowAA = fwidth(brickRows).clamp(0.002, 0.3);
  const rowFrac = fract(brickRows);
  const brickX = panel.x.mul(mix(float(8), float(4), step(1.5, finish))).add(fract(floor(brickRows).mul(0.5)));
  const brickAA = fwidth(panel.x).mul(8).clamp(0.002, 0.3);
  const mortar = hi(float(0.033), rowFrac.min(float(1).sub(rowFrac)), rowAA)
    .max(hi(float(0.027), fract(brickX).min(float(1).sub(fract(brickX))), brickAA).mul(0.64))
    .mul(masonry).mul(hi(float(0.32), fwidth(brickRows), float(0.17)));
  const rib = fract(panel.x.mul(mix(float(8), float(4), step(4.5, finish))));
  const ribbing = hi(float(0.075), rib, brickAA).mul(sheet).mul(hi(float(0.09), aau, float(0.055)));
  const grain = sin(panel.x.mul(87.7).add(panel.y.mul(29.9))).mul(sin(panel.x.mul(58.2).sub(panel.y.mul(73.4))))
    .mul(0.014).mul(hi(float(0.035), aau.max(aav), float(0.024)));
  const wallTone = float(1).add(rowHash.sub(0.5).mul(0.047)).add(grain)
    .sub(panelFoot.mul(0.15)).add(stringcourse.mul(0.17)).sub(bayJoint.mul(0.12))
    .sub(ribbing.mul(0.12)).sub(mortar.mul(0.18)).sub(plinth.mul(0.32)).add(corner.mul(0.13)).add(reveal.mul(0.25));
  const storefront = mix(base.mul(wallTone), base.mul(0.30).add(color(0x263032).mul(0.65)), shopBand);
  const shutterTone = base.mul(0.35).add(color(0x35423d).mul(0.42)).mul(float(1).sub(louver.mul(0.22)));
  const panelColor = mix(storefront, shutterTone, shutter);
  const trim = base.mul(0.71).add(color(0x2a2825).mul(0.46));
  const paneColor = mix(color(0x2c3b44), color(0x657e86), cellHash.mul(0.7).add(office.mul(0.2)))
    .mul(mix(float(0.68), float(1.13), mix(v, g.mul(0.32).min(1), ground)))
    .add(color(0x080d12).mul(groundShop));
  const windowColor = mix(panelColor, trim, opening);
  const roofCoord = panel.x.mul(mix(float(1.55), float(0.52), step(1.5, finish)));
  const roofSeam = hi(float(0.05), fract(roofCoord), fwidth(roofCoord).clamp(0.003, 0.22));
  const roofTone = float(0.96).sub(roofSeam.mul(0.12)).add(sin(panel.x.mul(0.85).add(panel.y.mul(1.2))).mul(0.035));

  material.colorNode = mix(mix(windowColor, paneColor, glazing), base.mul(roofTone), roof)
    .mul(float(1).sub(wet.mul(mix(float(0.075), float(0.18), plinth.max(roof)))));
  material.roughnessNode = mix(mix(float(0.86), float(0.66), wet), mix(float(0.37), float(0.23), wet), glazing);
  material.metalnessNode = mix(float(0.03).add(sheet.mul(0.15)), float(0.19), glazing);
  const warm = mix(color(0xffb971), color(0xe0e5c7), step(0.79, cellHash));
  const occupied = step(mix(float(0.66), float(0.27), groundShop.max(office.mul(0.40))), cellHash);
  material.emissiveNode = mix(vec3(0), warm, glazing.mul(occupied).mul(night).mul(float(0.38).add(cellHash.mul(0.55))));
  return material;
}
