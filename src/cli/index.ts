import path from 'path';
import fs from 'fs';
import chokidar from 'chokidar';
import { runPipeline, PipelineOptions } from '../main/pipeline';

const IMAGE_EXT = /\.(png|jpg|jpeg|webp)$/i;
const VALID_SIZES = [512, 1024, 2048, 4096];

function collectImages(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectImages(full));
    else if (IMAGE_EXT.test(entry.name)) results.push(full);
  }
  return results;
}

function printHelp(): void {
  console.log(`
AtlasForge CLI — Sprite Sheet Packer

Usage:
  atlasforge --input <folder> [options]

Options:
  --input,   -i  <path>   Sprites folder (required)
  --output,  -o  <path>   Output folder  (default: same as --input)
  --width        <px>     Atlas width    (default: 2048, options: 512 1024 2048 4096)
  --height       <px>     Atlas height   (default: 2048, options: 512 1024 2048 4096)
  --padding      <px>     Padding between sprites (default: 2)
  --no-trim              Disable transparency trimming
  --godot                Generate .tres files for Godot 4
  --watch,   -w          Repack automatically on file changes
  --multipack            Generate atlas_1, atlas_2... for overflow sprites

Examples:
  atlasforge --input ./sprites --output ./dist
  atlasforge --input ./sprites --width 1024 --height 2048 --godot
  atlasforge --input ./sprites --watch
`);
}

function parseArgs() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printHelp();
    process.exit(0);
  }

  const get = (flag: string, short?: string): string | undefined => {
    for (const f of [flag, short].filter(Boolean) as string[]) {
      const i = args.indexOf(f);
      if (i !== -1) return args[i + 1];
    }
    return undefined;
  };

  const input = get('--input', '-i');
  if (!input) {
    console.error('Error: --input <folder> is required. Use --help to see all options.');
    process.exit(1);
  }

  const rawW = parseInt(get('--width') ?? '2048', 10);
  const rawH = parseInt(get('--height') ?? '2048', 10);

  return {
    input:   path.resolve(input),
    output:  path.resolve(get('--output', '-o') ?? input),
    canvasW: VALID_SIZES.includes(rawW) ? rawW : 2048,
    canvasH: VALID_SIZES.includes(rawH) ? rawH : 2048,
    padding: Math.max(0, parseInt(get('--padding') ?? '2', 10)),
    trim:    !args.includes('--no-trim'),
    godot:   args.includes('--godot'),
    watch:      args.includes('--watch') || args.includes('-w'),
    multipack:  args.includes('--multipack'),
  };
}

type CliOpts = ReturnType<typeof parseArgs>;

async function packBatch(imagePaths: string[], opts: CliOpts, atlasName: string): Promise<void> {
  if (imagePaths.length === 0) return;

  const pipelineOpts: PipelineOptions = {
    imagePaths,
    outputDir:    opts.output,
    canvasW:      opts.canvasW,
    canvasH:      opts.canvasH,
    padding:      opts.padding,
    trim:         opts.trim,
    godot:        opts.godot,
    atlasName,
    allowPartial: opts.multipack,
  };

  try {
    const result = await runPipeline(pipelineOpts);
    const ts = new Date().toLocaleTimeString();
    const rotated = Object.values(result.manifest.sprites).filter(s => s.rotated).length;
    const rotatedNote = rotated > 0 ? ` (${rotated} rotated)` : '';
    console.log(`[${ts}] ${atlasName} — ${result.spriteCount} sprites${rotatedNote} · ${result.elapsedMs}ms → ${opts.output}`);

    if (result.overflowInfo && opts.multipack) {
      const info = result.overflowInfo;
      const overflowIds   = new Set(info.sprites.map(s => s.id));
      const overflowPaths = imagePaths.filter(p => {
        const id = p.replace(/\\/g, '/').split('/').pop()?.replace(/\.[^.]+$/, '') ?? '';
        return overflowIds.has(id);
      });
      const nextIdx  = parseInt(atlasName.replace(/^atlas_?/, '') || '0', 10) + 1;
      const nextName = `atlas_${nextIdx}`;
      console.warn(`[OVERFLOW] ${info.sprites.length} overflow sprites → packing into ${nextName}`);
      await packBatch(overflowPaths, opts, nextName);
    }
  } catch (err) {
    const msg = (err as Error).message ?? '';
    const match = msg.match(/OVERFLOW_JSON\n([\s\S]+)/);
    if (match) {
      try {
        const info = JSON.parse(match[1]) as { sprites: { id: string }[]; suggestion: string };
        console.error(`[OVERFLOW] ${info.sprites.length} sprites don't fit:`);
        console.error(`  ${info.sprites.map((s: { id: string }) => s.id).join(', ')}`);
        console.error(`  ${info.suggestion}`);
        console.error(`  Use --multipack to automatically pack overflow sprites into additional atlases.`);
      } catch {
        console.error('[OVERFLOW]', msg);
      }
    } else {
      console.error('[ERROR]', msg);
    }
  }
}

async function pack(opts: CliOpts): Promise<void> {
  const imagePaths = collectImages(opts.input);
  if (imagePaths.length === 0) {
    console.warn(`Warning: no images found in ${opts.input}`);
    return;
  }
  await packBatch(imagePaths, opts, 'atlas');
}

async function main(): Promise<void> {
  const opts = parseArgs();

  if (!fs.existsSync(opts.input)) {
    console.error(`Error: folder "${opts.input}" does not exist.`);
    process.exit(1);
  }

  await pack(opts);

  if (!opts.watch) return;

  console.log(`\nWatching: ${opts.input}`);
  console.log('Ctrl+C to stop.\n');

  let debounce: ReturnType<typeof setTimeout> | null = null;
  let running = false;

  const watcher = chokidar.watch(opts.input, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 300, pollInterval: 50 },
  });

  const onChange = (filePath: string) => {
    if (!IMAGE_EXT.test(filePath)) return;
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(async () => {
      if (running) return;
      running = true;
      await pack(opts);
      running = false;
    }, 300);
  };

  watcher.on('add', onChange).on('change', onChange).on('unlink', onChange);

  process.on('SIGINT', () => {
    console.log('\nStopping AtlasForge watch mode.');
    watcher.close().then(() => process.exit(0));
  });

  // Mantener proceso vivo
  setInterval(() => {}, 1 << 30);
}

main().catch(err => {
  console.error('[FATAL]', err);
  process.exit(1);
});
