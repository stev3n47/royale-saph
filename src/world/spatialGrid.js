// Uniform grid for broad-phase queries. Static obstacles (buildings, trees) are
// inserted once; dynamic actors move every tick. THREE-free.

export class SpatialGrid {
  /**
   * @param {number} width - world width in units
   * @param {number} height - world height in units
   * @param {number} [cellSize] - cell edge in units
   */
  constructor(width, height, cellSize = 4) {
    this.cellSize = cellSize;
    this.cols = Math.max(1, Math.ceil(width / cellSize));
    this.rows = Math.max(1, Math.ceil(height / cellSize));
    this.staticCells = Array.from({ length: this.cols * this.rows }, () => []);
    this.dynamicCells = Array.from({ length: this.cols * this.rows }, () => []);
    this.dynamic = new Map(); // id -> entry
    this.stamp = 0;
  }

  cellRange(minX, minY, maxX, maxY) {
    const s = this.cellSize;
    return [
      Math.min(this.cols - 1, Math.max(0, Math.floor(minX / s))),
      Math.min(this.rows - 1, Math.max(0, Math.floor(minY / s))),
      Math.min(this.cols - 1, Math.max(0, Math.floor(maxX / s))),
      Math.min(this.rows - 1, Math.max(0, Math.floor(maxY / s))),
    ];
  }

  /** Adds a static item with an axis-aligned box { minX, minY, maxX, maxY }. */
  insertStatic(item) {
    const [c0, r0, c1, r1] = this.cellRange(item.minX, item.minY, item.maxX, item.maxY);
    item._seen = 0;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.staticCells[r * this.cols + c].push(item);
    return item;
  }

  /** Inserts or moves a dynamic circle. */
  updateDynamic(id, x, y, radius, data = null) {
    let entry = this.dynamic.get(id);
    if (!entry) {
      entry = { id, data, x, y, radius, minX: 0, minY: 0, maxX: 0, maxY: 0, cells: [], _seen: 0 };
      this.dynamic.set(id, entry);
    }
    entry.x = x;
    entry.y = y;
    entry.radius = radius;
    if (data !== null) entry.data = data;
    entry.minX = x - radius;
    entry.minY = y - radius;
    entry.maxX = x + radius;
    entry.maxY = y + radius;
    const [c0, r0, c1, r1] = this.cellRange(entry.minX, entry.minY, entry.maxX, entry.maxY);
    const cells = entry.cells;
    const same = cells.length === (c1 - c0 + 1) * (r1 - r0 + 1) && cells[0] === r0 * this.cols + c0 && cells[cells.length - 1] === r1 * this.cols + c1;
    if (same) return entry;
    this.unlink(entry);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cell = r * this.cols + c;
        this.dynamicCells[cell].push(entry);
        cells.push(cell);
      }
    }
    return entry;
  }

  removeDynamic(id) {
    const entry = this.dynamic.get(id);
    if (!entry) return;
    this.unlink(entry);
    this.dynamic.delete(id);
  }

  unlink(entry) {
    for (const cell of entry.cells) {
      const list = this.dynamicCells[cell];
      const at = list.indexOf(entry);
      if (at >= 0) {
        list[at] = list[list.length - 1];
        list.pop();
      }
    }
    entry.cells.length = 0;
  }

  /**
   * Returns every item whose box overlaps the query box, each once.
   * @param {'static'|'dynamic'|'all'} [kind]
   */
  query(minX, minY, maxX, maxY, kind = 'all', out = []) {
    const stamp = ++this.stamp;
    const [c0, r0, c1, r1] = this.cellRange(minX, minY, maxX, maxY);
    const layers = kind === 'static' ? [this.staticCells] : kind === 'dynamic' ? [this.dynamicCells] : [this.staticCells, this.dynamicCells];
    for (const layer of layers) {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          for (const item of layer[r * this.cols + c]) {
            if (item._seen === stamp) continue;
            item._seen = stamp;
            if (item.maxX < minX || item.minX > maxX || item.maxY < minY || item.minY > maxY) continue;
            out.push(item);
          }
        }
      }
    }
    return out;
  }
}
