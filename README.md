# AtlasForge

**2D Sprite Atlas Packer** for Godot and other game engines.

Drag a folder of sprites → get a packed `atlas.png` + `atlas.json` in seconds.

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/stendelis)

---

## Download

**[→ Latest Release](https://github.com/joaquinstendelis/atlasforge/releases)**

Windows installer (`AtlasForge Setup x.x.x.exe`) — no dependencies required.

---

## Features

- **MaxRects algorithm** — industry-standard 2D bin packing with 90° rotation optimization
- **Alpha trimming** — removes transparent borders before packing, saving atlas space
- **Multipack** — automatically splits overflow sprites into `atlas_1`, `atlas_2`, etc.
- **Godot export** — generates `.tres` (AtlasTexture) and SpriteFrames resources ready to use
- **Animation detection** — sprites named `hero_run_01`, `hero_run_02` → auto-grouped as animation
- **CLI mode** — scriptable from any terminal or CI pipeline
- Supports PNG, JPG, WEBP

---

## How to use (GUI)

1. Launch AtlasForge
2. Drag a folder of sprites onto the drop zone
3. Set canvas size, padding, and options in the sidebar
4. Click **Export Atlas**
5. Find `atlas.png` and `atlas.json` in the same folder as your sprites

---

## Godot workflow

AtlasForge generates files that Godot imports automatically:

1. In AtlasForge, set **Output folder** to a folder inside your Godot project (e.g. `C:\MyGame\assets\atlas`)
2. Enable **Import as Godot resources** in the sidebar
3. Click **Export Atlas**
4. Switch to Godot — the atlas and `.tres` resources appear in the FileSystem automatically

Generated files:
```
assets/atlas/
  atlas.png          ← the packed texture
  atlas.json         ← sprite coordinates manifest
  godot/
    hero_idle.tres   ← AtlasTexture resource per sprite
    hero_run.tres
    ...
```

---

## CLI

```bash
AtlasForge.exe --cli --input ./sprites --output ./out --width 2048 --height 2048 --padding 2
```

| Flag | Default | Description |
|------|---------|-------------|
| `--input` | — | Path to sprites folder (required) |
| `--output` | same as input | Output folder |
| `--width` | 2048 | Atlas width (512, 1024, 2048, 4096) |
| `--height` | 2048 | Atlas height (512, 1024, 2048, 4096) |
| `--padding` | 2 | Pixels between sprites |
| `--no-trim` | — | Disable alpha trimming |
| `--godot` | — | Generate `.tres` resources |

---

## Animation groups (Godot SpriteFrames)

Name your sprites with a `_NNN` suffix to group them as animations:

```
hero_run_01.png
hero_run_02.png
hero_run_03.png   →  SpriteFrames: animation "hero_run" with 3 frames
hero_idle_01.png
hero_idle_02.png  →  SpriteFrames: animation "hero_idle" with 2 frames
```

AtlasForge detects the groups automatically and generates a `SpriteFrames` `.tres` resource.

---

## Tech stack

| Layer | Technology | Role |
|-------|-----------|------|
| Frontend | Electron + TypeScript | GUI, drag-and-drop, canvas preview |
| Processing | Node.js + Sharp (libvips) | Alpha trimming, image compositing |
| Core | Rust | MaxRects algorithm — pure math, hardware speed |

---

## Development

**Prerequisites:** Node.js ≥ 20, Rust stable

```powershell
npm install
npm run build:rust   # compile Rust binary
npm run dev          # launch in dev mode
```

**Build installer:**
```powershell
npm run build
```

---

## License

MIT
