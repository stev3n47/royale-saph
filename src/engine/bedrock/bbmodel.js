// Blockbench projects (.bbmodel, Bedrock format) as Bedrock files: 1.12 geometry and 1.8 animations, converted
// the way Blockbench's own Bedrock export does it, so the rest of the pipeline only ever reads Bedrock JSON.
// Cobblemon ships some models, such as its trainers, only as projects. THREE-free.

const round = (v) => Math.round(v * 1e4) / 1e4;
const neg = (v) => (v ? -v : 0); // never -0
const isCube = (element) => (element.type ?? 'cube') === 'cube' && element.export !== false;
const nonZero = (v) => Array.isArray(v) && v.some((x) => x !== 0);

function convertCube(element, boneMirror, projectBoxUv) {
  const from = element.from ?? [0, 0, 0];
  const to = element.to ?? from;
  const size = to.map((v, i) => round(v - from[i]));
  const cube = { origin: [neg(round(from[0] + size[0])), from[1], from[2]], size };
  if (element.name) cube.name = element.name; // not Bedrock, but harmless; skin painters read it
  if (element.inflate) cube.inflate = element.inflate;
  if (nonZero(element.rotation)) {
    const pivot = element.origin ?? [0, 0, 0];
    cube.pivot = [neg(pivot[0]), pivot[1], pivot[2]];
    cube.rotation = [neg(element.rotation[0]), neg(element.rotation[1]), element.rotation[2]];
  }
  if (element.box_uv ?? projectBoxUv) {
    cube.uv = element.uv_offset ?? [0, 0];
    if (!!element.mirror_uv !== boneMirror) cube.mirror = !!element.mirror_uv;
    return cube;
  }
  cube.uv = {};
  for (const [name, face] of Object.entries(element.faces ?? {})) {
    if (face == null || face.texture === null || !face.uv) continue;
    const [x1, y1, x2, y2] = face.uv;
    const out = { uv: [x1, y1], uv_size: [round(x2 - x1), round(y2 - y1)] };
    // Bedrock flips up and down faces relative to Blockbench's editor.
    if (name === 'up' || name === 'down') out.uv = [x2, y2], out.uv_size = [round(x1 - x2), round(y1 - y2)];
    if (face.rotation) out.uv_rotation = face.rotation;
    cube.uv[name] = out;
  }
  return cube;
}

/**
 * Geometry JSON ({ format_version, 'minecraft:geometry': [...] }) for a Bedrock-format Blockbench project.
 * Cubes outside any group go into an added root bone, as Blockbench's export does. Throws on other formats.
 */
export function bbmodelGeometry(project, identifier = project?.model_identifier || project?.name || 'model') {
  const format = project?.meta?.model_format;
  if (!Array.isArray(project?.elements) || !Array.isArray(project?.outliner) || (format && format !== 'bedrock' && format !== 'bedrock_old')) {
    throw new Error('not a Bedrock-format Blockbench project');
  }
  const projectBoxUv = project.meta?.box_uv !== false;
  const elements = new Map(project.elements.filter(isCube).map((element) => [element.uuid, element]));
  // Blockbench 4.10+ keeps each group's settings in `groups`; the outliner then holds only uuids and children.
  const groups = new Map((project.groups ?? []).map((group) => [group.uuid, group]));
  const bones = [];
  const loose = [];

  const visit = (nodes, parent) => {
    for (const entry of nodes) {
      if (typeof entry === 'string') {
        if (!parent && elements.has(entry)) loose.push(elements.get(entry));
        continue;
      }
      const node = entry && entry.name === undefined && groups.has(entry.uuid) ? { ...groups.get(entry.uuid), children: entry.children } : entry;
      if (!node || node.export === false) continue;
      const origin = node.origin ?? [0, 0, 0];
      const bone = { name: node.name, pivot: [neg(origin[0]), origin[1], origin[2]] };
      if (parent) bone.parent = parent.name;
      if (nonZero(node.rotation)) bone.rotation = [neg(node.rotation[0]), neg(node.rotation[1]), node.rotation[2]];
      const mirror = !!node.mirror_uv && projectBoxUv;
      if (mirror) bone.mirror = true;
      const cubes = (node.children ?? []).filter((c) => typeof c === 'string' && elements.has(c)).map((id) => convertCube(elements.get(id), mirror, projectBoxUv));
      if (cubes.length) bone.cubes = cubes;
      bones.push(bone);
      visit((node.children ?? []).filter((c) => typeof c !== 'string'), bone);
    }
  };
  visit(project.outliner, null);
  if (loose.length) bones.unshift({ name: 'bb_main', pivot: [0, 0, 0], cubes: loose.map((e) => convertCube(e, false, projectBoxUv)) });

  return {
    format_version: '1.12.0',
    'minecraft:geometry': [
      {
        description: {
          identifier: `geometry.${identifier}`,
          texture_width: project.resolution?.width ?? 16,
          texture_height: project.resolution?.height ?? 16,
        },
        bones,
      },
    ],
  };
}

const LOOP = { loop: true, hold: 'hold_on_last_frame' };
const value = (v) => {
  if (typeof v === 'number') return v;
  const text = String(v ?? '0').trim();
  return text === '' ? 0 : Number.isFinite(Number(text)) ? Number(text) : text;
};
const vec = (point = {}) => [value(point.x), value(point.y), value(point.z)];

function channelKeys(keyframes) {
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const keys = {};
  for (const frame of sorted) {
    const points = frame.data_points ?? [];
    if (!points.length) continue;
    const post = vec(points.at(-1));
    const time = String(round(frame.time ?? 0));
    const lerp = frame.interpolation === 'catmullrom' || frame.interpolation === 'step' ? frame.interpolation : null;
    if (points.length > 1 || lerp) {
      const key = { post };
      if (points.length > 1) key.pre = vec(points[0]);
      if (lerp) key.lerp_mode = lerp;
      keys[time] = key;
    } else {
      keys[time] = post;
    }
  }
  return keys;
}

/** Animation JSON ({ format_version, animations }) from the animations saved inside a project. */
export function bbmodelAnimations(project) {
  const animations = {};
  for (const anim of project?.animations ?? []) {
    const bones = {};
    for (const animator of Object.values(anim.animators ?? {})) {
      if (animator.type && animator.type !== 'bone') continue;
      const channels = {};
      for (const channel of ['rotation', 'position', 'scale']) {
        const frames = (animator.keyframes ?? []).filter((k) => k.channel === channel);
        if (frames.length) channels[channel] = channelKeys(frames);
      }
      if (Object.keys(channels).length) bones[animator.name] = channels;
    }
    const out = { bones };
    if (LOOP[anim.loop]) out.loop = LOOP[anim.loop];
    if (anim.length) out.animation_length = anim.length;
    animations[anim.name] = out;
  }
  return { format_version: '1.8.0', animations };
}
