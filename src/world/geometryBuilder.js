// Collects quads and triangles into one indexed BufferGeometry, for the island's merged meshes.
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/** Collects quads and triangles into one indexed BufferGeometry. */
export class GeometryBuilder {
  constructor(withColour = false) {
    this.position = [];
    this.normal = [];
    this.uv = [];
    this.colour = withColour ? [] : null;
    this.index = [];
  }

  /** Corners go top-left, bottom-left, bottom-right, top-right as seen from the front. */
  quad(corners, uvs, normal = null, colour = [1, 1, 1]) {
    this.polygon(corners, uvs, normal, colour, [0, 1, 2, 0, 2, 3]);
  }

  triangle(corners, uvs, normal = null, colour = [1, 1, 1]) {
    this.polygon(corners, uvs, normal, colour, [0, 1, 2]);
  }

  /** `colour` is one [r, g, b] for the whole polygon, or one per corner. */
  polygon(corners, uvs, normal, colour, order) {
    const base = this.position.length / 3;
    const n = normal ?? faceNormal(corners);
    const perCorner = Array.isArray(colour[0]);
    corners.forEach((p, i) => {
      this.position.push(p[0], p[1], p[2]);
      this.normal.push(n[0], n[1], n[2]);
      this.uv.push(uvs[i][0], uvs[i][1]);
      const c = perCorner ? colour[i] : colour;
      if (this.colour) this.colour.push(c[0], c[1], c[2]);
    });
    for (const i of order) this.index.push(base + i);
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    if (this.colour) geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colour), 3));
    const vertexCount = this.position.length / 3;
    geometry.setIndex(new BufferAttribute(vertexCount > 65535 ? new Uint32Array(this.index) : new Uint16Array(this.index), 1));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function faceNormal([a, b, c]) {
  const ab = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const ac = new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  return ab.cross(ac).normalize().toArray();
}
