import path from 'path';
import sharp from 'sharp';
import fs from 'fs';
import { execFile } from 'child_process';

export interface PipelineOptions {
  imagePaths: string[];
  outputDir: string;
  canvasW: number;
  canvasH: number;
  padding: number;
  trim: boolean;
  godot: boolean;
  atlasName?: string;
  allowPartial?: boolean;
}

export interface SpriteData {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  originalW: number;
  originalH: number;
  trimOffsetX: number;
  trimOffsetY: number;
  rotated: boolean;
}

export interface AtlasManifest {
  meta: { size: { w: number; h: number }; generatedAt: string };
  sprites: Record<string, SpriteData>;
}

export interface PipelineResult {
  manifest: AtlasManifest;
  atlasBase64: string;
  spriteCount: number;
  unpackedCount: number;
  elapsedMs: number;
  overflowInfo?: OverflowInfo;
}

export interface OverflowInfo {
  sprites: { id: string; w: number; h: number }[];
  canvasW: number;
  canvasH: number;
  suggestion: string;
}

interface RustInput {
  sprites: { id: string; w: number; h: number }[];
  canvas_w: number;
  canvas_h: number;
  padding: number;
  allow_rotation: boolean;
}

interface RustOutput {
  packed: { id: string; x: number; y: number; w: number; h: number; rotated: boolean }[];
  unpacked: string[];
}

function getCoreBinaryPath(): string {
  const releasePath = path.join(__dirname, '..', '..', 'native', 'target', 'release', 'atlasforge-core.exe');
  const debugPath   = path.join(__dirname, '..', '..', 'native', 'target', 'debug',   'atlasforge-core.exe');
  const resources   = process.env['ATLASFORGE_RESOURCES'] ?? (process.resourcesPath ?? '');
  const packedPath  = path.join(resources, 'atlasforge-core.exe');
  if (fs.existsSync(releasePath)) return releasePath;
  if (fs.existsSync(debugPath))   return debugPath;
  if (fs.existsSync(packedPath))  return packedPath;
  throw new Error(`atlasforge-core.exe not found. Searched in:\n  ${releasePath}\n  ${debugPath}\n  ${packedPath}`);
}

function callRustCore(input: RustInput): Promise<RustOutput> {
  return new Promise((resolve, reject) => {
    let bin: string;
    try { bin = getCoreBinaryPath(); } catch (e) { return reject(e); }

    const proc = execFile(bin, [], (err, stdout, stderr) => {
      if (err) return reject(new Error(`Rust core failed: ${stderr || err.message}`));
      try {
        resolve(JSON.parse(stdout) as RustOutput);
      } catch {
        reject(new Error(`Rust core bad JSON: ${stdout}`));
      }
    });

    if (!proc.stdin) return reject(new Error('Failed to open stdin for Rust process'));
    proc.stdin.write(JSON.stringify(input), 'utf8');
    proc.stdin.end();
  });
}

interface TrimmedSprite {
  id: string;
  buffer: Buffer;
  trimmedW: number;
  trimmedH: number;
  originalW: number;
  originalH: number;
  trimOffsetX: number;
  trimOffsetY: number;
}

async function loadAndTrim(imgPath: string, doTrim: boolean): Promise<TrimmedSprite> {
  const id = path.basename(imgPath, path.extname(imgPath));
  const img = sharp(imgPath);
  const meta = await img.metadata();
  const originalW = meta.width ?? 0;
  const originalH = meta.height ?? 0;

  if (!doTrim) {
    const buffer = await img.png().toBuffer();
    return { id, buffer, trimmedW: originalW, trimmedH: originalH, originalW, originalH, trimOffsetX: 0, trimOffsetY: 0 };
  }

  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  let minX = originalW, maxX = 0, minY = originalH, maxY = 0;

  for (let y = 0; y < originalH; y++) {
    for (let x = 0; x < originalW; x++) {
      const alpha = channels === 4 ? data[(y * originalW + x) * 4 + 3] : 255;
      if (alpha > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (minX > maxX || minY > maxY) {
    const buffer = await sharp({ create: { width: 1, height: 1, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    return { id, buffer, trimmedW: 1, trimmedH: 1, originalW, originalH, trimOffsetX: 0, trimOffsetY: 0 };
  }

  const trimmedW = maxX - minX + 1;
  const trimmedH = maxY - minY + 1;
  const buffer = await sharp(imgPath)
    .extract({ left: minX, top: minY, width: trimmedW, height: trimmedH })
    .png()
    .toBuffer();

  return { id, buffer, trimmedW, trimmedH, originalW, originalH, trimOffsetX: minX, trimOffsetY: minY };
}

function buildOverflowSuggestion(
  unpackedSprites: TrimmedSprite[],
  allSprites: TrimmedSprite[],
  canvasW: number,
  canvasH: number,
  padding: number,
): string {
  const SIZES = [512, 1024, 2048, 4096];
  const maxW = Math.max(...unpackedSprites.map(s => s.trimmedW + padding));
  const maxH = Math.max(...unpackedSprites.map(s => s.trimmedH + padding));
  const totalArea = allSprites.reduce((sum, s) => sum + (s.trimmedW + padding) * (s.trimmedH + padding), 0);

  const sugW = SIZES.find(s => s >= maxW && s > canvasW) ?? null;
  const sugH = SIZES.find(s => s >= maxH && s > canvasH) ?? null;

  if (sugW && sugH && sugW === sugH) return `Suggestion: increase canvas to ${sugW}×${sugH}.`;
  if (sugW && sugH) return `Suggestion: increase width to ${sugW}px and height to ${sugH}px.`;
  if (sugW) return `Suggestion: increase canvas width to ${sugW}px.`;
  if (sugH) return `Suggestion: increase canvas height to ${sugH}px.`;

  const minSide = Math.ceil(Math.sqrt(totalArea));
  const sugSquare = SIZES.find(s => s >= minSide) ?? null;
  if (sugSquare) return `Suggestion: total area requires at least ${sugSquare}×${sugSquare}.`;

  return 'Sprites exceed 4096px on at least one axis. Split into multiple atlases.';
}

export async function runPipeline(opts: PipelineOptions): Promise<PipelineResult> {
  const t0 = Date.now();
  const baseName = opts.atlasName ?? 'atlas';
  fs.mkdirSync(opts.outputDir, { recursive: true });

  const trimmed = await Promise.all(opts.imagePaths.map(p => loadAndTrim(p, opts.trim)));

  const rustInput: RustInput = {
    sprites: trimmed.map(s => ({ id: s.id, w: s.trimmedW, h: s.trimmedH })),
    canvas_w: opts.canvasW,
    canvas_h: opts.canvasH,
    padding: opts.padding,
    allow_rotation: !opts.godot,
  };

  const rustOutput = await callRustCore(rustInput);

  let partialOverflow: OverflowInfo | undefined;

  if (rustOutput.unpacked.length > 0) {
    const unpackedSet = new Set(rustOutput.unpacked);
    const unpackedSprites = trimmed.filter(s => unpackedSet.has(s.id));
    const suggestion = buildOverflowSuggestion(unpackedSprites, trimmed, opts.canvasW, opts.canvasH, opts.padding);

    const info: OverflowInfo = {
      sprites: unpackedSprites.map(s => ({ id: s.id, w: s.trimmedW, h: s.trimmedH })),
      canvasW: opts.canvasW,
      canvasH: opts.canvasH,
      suggestion,
    };

    if (!opts.allowPartial) {
      throw new Error(`OVERFLOW_JSON\n${JSON.stringify(info)}`);
    }
    partialOverflow = info;
  }

  if (rustOutput.packed.length === 0 && partialOverflow) {
    // Nothing fits — return early without writing any files
    const manifest: AtlasManifest = {
      meta: { size: { w: opts.canvasW, h: opts.canvasH }, generatedAt: new Date().toISOString() },
      sprites: {},
    };
    return {
      manifest,
      atlasBase64: '',
      spriteCount: 0,
      unpackedCount: rustOutput.unpacked.length,
      elapsedMs: Date.now() - t0,
      overflowInfo: partialOverflow,
    };
  }

  const coordMap = new Map(rustOutput.packed.map(r => [r.id, r]));
  const compositeOps: sharp.OverlayOptions[] = [];

  for (const sprite of trimmed) {
    const coord = coordMap.get(sprite.id);
    if (!coord) continue;
    if (coord.x === 0xFFFFFFFF || coord.y === 0xFFFFFFFF) continue;
    if (coord.x + coord.w > opts.canvasW || coord.y + coord.h > opts.canvasH) continue;
    const inputBuffer = coord.rotated
      ? await sharp(sprite.buffer).rotate(90).toBuffer()
      : sprite.buffer;
    compositeOps.push({ input: inputBuffer, left: coord.x, top: coord.y });
  }

  await sharp({
    create: { width: opts.canvasW, height: opts.canvasH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(compositeOps)
    .png({ compressionLevel: 9 })
    .toFile(path.join(opts.outputDir, `${baseName}.png`));

  const spritesRecord: Record<string, SpriteData> = {};
  for (const sprite of trimmed) {
    const coord = coordMap.get(sprite.id);
    if (!coord) continue;
    spritesRecord[sprite.id] = {
      id: sprite.id,
      x: coord.x, y: coord.y,
      w: sprite.trimmedW, h: sprite.trimmedH,
      originalW: sprite.originalW, originalH: sprite.originalH,
      trimOffsetX: sprite.trimOffsetX, trimOffsetY: sprite.trimOffsetY,
      rotated: coord.rotated,
    };
  }

  const manifest: AtlasManifest = {
    meta: { size: { w: opts.canvasW, h: opts.canvasH }, generatedAt: new Date().toISOString() },
    sprites: spritesRecord,
  };

  const atlasPath = path.join(opts.outputDir, `${baseName}.png`);
  fs.writeFileSync(path.join(opts.outputDir, `${baseName}.json`), JSON.stringify(manifest, null, 2));
  if (opts.godot) generateGodotFiles(opts.outputDir, spritesRecord, baseName);

  const atlasBase64 = fs.readFileSync(atlasPath).toString('base64');

  return {
    manifest,
    atlasBase64,
    spriteCount: Object.keys(spritesRecord).length,
    unpackedCount: rustOutput.unpacked.length,
    elapsedMs: Date.now() - t0,
    ...(partialOverflow ? { overflowInfo: partialOverflow } : {}),
  };
}

function generateGodotFiles(outputDir: string, sprites: Record<string, SpriteData>, baseName = 'atlas'): void {
  const tresDir = path.join(outputDir, 'godot');
  try {
    fs.mkdirSync(tresDir, { recursive: true });
  } catch (e) {
    throw new Error(`Failed to create godot/ folder: ${(e as Error).message}`);
  }
  for (const s of Object.values(sprites)) {
    const content =
`[gd_resource type="AtlasTexture" load_steps=2 format=3]

[ext_resource type="Texture2D" path="res://${baseName}.png" id="1"]

[resource]
atlas = ExtResource("1")
region = Rect2(${s.x}, ${s.y}, ${s.w}, ${s.h})
`;
    fs.writeFileSync(path.join(tresDir, `${s.id}.tres`), content, 'utf8');
  }
}
