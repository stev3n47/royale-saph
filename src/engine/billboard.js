// Cylindrical (Y-axis) sprite billboards. Each actor owns a cloned texture, so
// its UV frame is independent; the shadow-pass depth material shares that same
// texture, so shadows animate in lockstep and keep the sprite's silhouette.
import {
  BufferAttribute,
  Color,
  DoubleSide,
  FrontSide,
  Mesh,
  MeshDepthMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  RGBADepthPacking,
} from 'three';
import { frameOffset, frameSize } from './spriteAnim.js';

const geometryCache = new Map();

/** A quad anchored at its bottom centre, with normals tipped up so sprites take light from above. */
function quadGeometry(width, height) {
  const key = `${width}x${height}`;
  let geometry = geometryCache.get(key);
  if (!geometry) {
    geometry = new PlaneGeometry(width, height);
    geometry.translate(0, height / 2, 0);
    const normals = new Float32Array(geometry.attributes.normal.count * 3);
    for (let i = 0; i < normals.length; i += 3) {
      normals[i + 1] = Math.SQRT1_2;
      normals[i + 2] = Math.SQRT1_2;
    }
    geometry.setAttribute('normal', new BufferAttribute(normals, 3));
    geometryCache.set(key, geometry);
  }
  return geometry;
}

/**
 * @param {object} sheet - { texture, cols, rows, frameWidth, frameHeight, tint? }
 *   tint is an HSL object ({ h, s, l } in 0..1) multiplied into the sprite colour.
 */
export function createBillboard(sheet) {
  const { cols, rows } = sheet;
  const texture = sheet.texture.clone();
  const image = texture.image;
  // Sample a hair inside each frame so nearest filtering never picks up a neighbour's edge.
  const insetU = image?.width ? 0.01 / image.width : 0;
  const insetV = image?.height ? 0.01 / image.height : 0;
  texture.repeat.set(1 / cols - insetU * 2, 1 / rows - insetV * 2);

  const material = new MeshLambertMaterial({
    map: texture,
    alphaTest: 0.5,
    transparent: false,
    depthWrite: true,
    side: FrontSide,
  });
  material.shadowSide = DoubleSide; // a FrontSide quad facing the light would otherwise cast nothing
  if (sheet.tint) material.color = new Color().setHSL(sheet.tint.h, sheet.tint.s, sheet.tint.l);

  const { width, height } = frameSize(sheet.frameWidth, sheet.frameHeight);
  const mesh = new Mesh(quadGeometry(width, height), material);
  mesh.customDepthMaterial = new MeshDepthMaterial({
    depthPacking: RGBADepthPacking,
    map: texture,
    alphaTest: 0.5,
    side: DoubleSide,
  });
  mesh.castShadow = true;
  mesh.receiveShadow = false;

  let lastColumn = -1;
  let lastRow = -1;
  const billboard = {
    mesh,
    texture,
    width,
    height,
    /** Shows a frame; row 0 is the top row of the sheet. */
    setFrame(column, row) {
      if (column === lastColumn && row === lastRow) return;
      lastColumn = column;
      lastRow = row;
      const offset = frameOffset(column, row, cols, rows);
      texture.offset.set(offset.x + insetU, offset.y + insetV);
    },
    /** Turns the quad about Y to match the camera's yaw. */
    faceYaw(yaw) {
      mesh.rotation.y = yaw;
    },
    dispose() {
      texture.dispose();
      material.dispose();
      mesh.customDepthMaterial.dispose();
    },
  };
  billboard.setFrame(0, 0);
  return billboard;
}
