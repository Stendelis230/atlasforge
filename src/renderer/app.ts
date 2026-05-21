export {};

declare global {
  interface Window {
    electronAPI: {
      onMenuOpenFolder: (cb: (folderPath: string) => void) => void;
      onMenuExport: (cb: () => void) => void;
      onMenuGuide: (cb: (section?: string) => void) => void;
      runPipeline: (opts: unknown) => Promise<{
        atlasBase64: string;
        spriteCount: number;
        unpackedCount: number;
        elapsedMs: number;
        manifest: { meta: { size: { w: number; h: number } }; sprites: Record<string, { x: number; y: number; w: number; h: number; rotated: boolean }> };
        overflowInfo?: { sprites: { id: string; w: number; h: number }[]; canvasW: number; canvasH: number; suggestion: string };
      }>;
      getPathForFile: (file: File) => string;
      getImagesFromFolder: (folderPath: string) => Promise<{ paths: string[]; error: string | null }>;
      selectOutputFolder: () => Promise<string | null>;
    };
  }
}

interface OverflowInfo {
  sprites: { id: string; w: number; h: number }[];
  canvasW: number;
  canvasH: number;
  suggestion: string;
}

const dropZone            = document.getElementById('drop-zone') as HTMLDivElement;
const dropHint            = document.getElementById('drop-hint') as HTMLParagraphElement;
const canvas              = document.getElementById('preview-canvas') as HTMLCanvasElement;
const btnExport           = document.getElementById('btn-export') as HTMLButtonElement;
const btnOutputFolder     = document.getElementById('btn-output-folder') as HTMLButtonElement;
const btnOutputReset      = document.getElementById('btn-output-reset') as HTMLButtonElement;
const outputFolderDisplay = document.getElementById('output-folder-display') as HTMLDivElement;
const canvasWSelect       = document.getElementById('canvas-w') as HTMLSelectElement;
const canvasHSelect       = document.getElementById('canvas-h') as HTMLSelectElement;
const paddingInput        = document.getElementById('padding') as HTMLInputElement;
const trimCheck           = document.getElementById('trim') as HTMLInputElement;
const godotCheck          = document.getElementById('godot') as HTMLInputElement;
const stats               = document.getElementById('stats') as HTMLDivElement;
const godotRotationHint   = document.getElementById('godot-rotation-hint') as HTMLParagraphElement;

const atlasTabs           = document.getElementById('atlas-tabs') as HTMLDivElement;
const spriteTooltip       = document.getElementById('sprite-tooltip') as HTMLDivElement;

const overflowBanner      = document.getElementById('overflow-banner') as HTMLDivElement;
const overflowBannerMsg   = document.getElementById('overflow-banner-msg') as HTMLSpanElement;
const overflowBannerClose = document.getElementById('overflow-banner-close') as HTMLButtonElement;
const overflowBannerReopen = document.getElementById('overflow-banner-reopen') as HTMLButtonElement;
const overflowModal       = document.getElementById('overflow-modal') as HTMLDivElement;
const modalSuggestion     = document.getElementById('modal-suggestion') as HTMLParagraphElement;
const modalSpriteList     = document.getElementById('modal-sprite-list') as HTMLDivElement;
const modalMultipackList  = document.getElementById('modal-multipack-list') as HTMLDivElement;
const modalExcludePanel   = document.getElementById('modal-exclude-panel') as HTMLDivElement;
const modalResizePanel    = document.getElementById('modal-resize-panel') as HTMLDivElement;
const modalSelectAll      = document.getElementById('modal-select-all') as HTMLButtonElement;
const modalCanvasW        = document.getElementById('modal-canvas-w') as HTMLSelectElement;
const modalCanvasH        = document.getElementById('modal-canvas-h') as HTMLSelectElement;
const modalApply          = document.getElementById('modal-apply') as HTMLButtonElement;
const modalCancel         = document.getElementById('modal-cancel') as HTMLButtonElement;
const modalTooBig         = document.getElementById('modal-too-big') as HTMLDivElement;
const modalTooBigMsg      = document.getElementById('modal-toobig-msg') as HTMLSpanElement;
const modalTooBigList     = document.getElementById('modal-toobig-list') as HTMLDivElement;
const modalTooBigCheckAll = document.getElementById('modal-toobig-checkall') as HTMLButtonElement;
const modalTooBigUncheck  = document.getElementById('modal-toobig-uncheckall') as HTMLButtonElement;
const modalTooBigProceed  = document.getElementById('modal-toobig-proceed') as HTMLButtonElement;

interface AtlasTab {
  name: string;
  base64: string;
  sprites: Record<string, { x: number; y: number; w: number; h: number; rotated: boolean }>;
  canvasW: number;
  canvasH: number;
}

let droppedPaths: string[] = [];
let customOutputDir: string | null = null;
let nextAtlasIndex = 1;
let atlasCollection: AtlasTab[] = [];
let activeTabIndex = 0;

// ── Guide panel ───────────────────────────────────────────────────────────────
const guidePanel = document.getElementById('guide-panel') as HTMLDivElement;
const btnGuide   = document.getElementById('btn-guide')   as HTMLButtonElement;
const guideClose = document.getElementById('guide-close') as HTMLButtonElement;

function openGuide(sectionId?: string): void {
  guidePanel.style.display = 'grid';
  if (sectionId) activateGuideSection(sectionId);
}

function activateGuideSection(id: string): void {
  document.querySelectorAll<HTMLElement>('.guide-sec').forEach(s => s.classList.remove('active'));
  document.querySelectorAll<HTMLElement>('.guide-nav-item').forEach(b => b.classList.remove('active'));
  const sec = document.getElementById(`gs-${id}`);
  if (sec) sec.classList.add('active');
  const btn = document.querySelector<HTMLElement>(`.guide-nav-item[data-sec="${id}"]`);
  if (btn) btn.classList.add('active');
  document.querySelector('.guide-body')?.scrollTo(0, 0);
}

btnGuide.addEventListener('click', () => openGuide('overview'));
guideClose.addEventListener('click', () => { guidePanel.style.display = 'none'; });

document.querySelectorAll<HTMLButtonElement>('.guide-nav-item').forEach(btn => {
  btn.addEventListener('click', () => activateGuideSection(btn.dataset['sec'] ?? 'overview'));
});

window.electronAPI.onMenuGuide((section?: string) => openGuide(section));

// ── Global tooltip (position:fixed — bypasses overflow clipping) ──────────────
const globalTip = document.getElementById('global-tip') as HTMLDivElement;
document.addEventListener('mouseover', (e) => {
  const tip = (e.target as HTMLElement).closest<HTMLElement>('.tip');
  if (!tip) return;
  const text = tip.getAttribute('data-tip');
  if (!text) return;
  globalTip.textContent = text;
  globalTip.style.display = 'block';
});
document.addEventListener('mousemove', (e) => {
  if (globalTip.style.display === 'none') return;
  const tip = (e.target as HTMLElement).closest<HTMLElement>('.tip');
  if (!tip) { globalTip.style.display = 'none'; return; }
  const r = tip.getBoundingClientRect();
  const tipW = 218;
  const left = Math.max(8, Math.min(r.right - tipW, window.innerWidth - tipW - 8));
  globalTip.style.left = `${left}px`;
  globalTip.style.top  = `${r.bottom + 7}px`;
});
document.addEventListener('mouseout', (e) => {
  const tip = (e.target as HTMLElement).closest<HTMLElement>('.tip');
  if (tip) globalTip.style.display = 'none';
});

btnOutputFolder.addEventListener('click', async () => {
  const selected = await window.electronAPI.selectOutputFolder();
  if (selected) {
    customOutputDir = selected;
    outputFolderDisplay.textContent = selected;
    outputFolderDisplay.title = selected;
    btnOutputReset.style.display = 'inline-block';
  }
});

godotCheck.addEventListener('change', () => {
  godotRotationHint.style.display = godotCheck.checked ? 'block' : 'none';
});

btnOutputReset.addEventListener('click', () => {
  customOutputDir = null;
  outputFolderDisplay.textContent = '(same folder as sprites)';
  outputFolderDisplay.title = '';
  btnOutputReset.style.display = 'none';
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));

dropZone.addEventListener('drop', async (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  stats.textContent = 'Reading files...';

  const files = Array.from(e.dataTransfer?.files ?? []);
  const allPaths = files
    .map(f => window.electronAPI.getPathForFile(f))
    .filter(p => p.length > 0);

  const imagePaths: string[] = [];
  for (const p of allPaths) {
    const result = await window.electronAPI.getImagesFromFolder(p);
    if (!result.error) imagePaths.push(...result.paths);
  }

  droppedPaths = imagePaths;
  nextAtlasIndex = 1;
  atlasCollection = [];
  renderTabs();

  if (droppedPaths.length > 0) {
    dropHint.style.display = 'none';
    btnExport.disabled = false;
    stats.textContent = `${droppedPaths.length} image(s) ready — press Export`;
  } else {
    stats.textContent = 'No images found.';
  }
});

function buildOpts(imagePaths: string[]) {
  if (imagePaths.length === 0) throw new Error('No sprites selected to pack.');
  const canvasW = parseInt(canvasWSelect.value, 10) || 2048;
  const canvasH = parseInt(canvasHSelect.value, 10) || 2048;
  const spritesDir = imagePaths[0].replace(/[/\\][^/\\]+$/, '');
  return {
    imagePaths,
    outputDir: customOutputDir ?? spritesDir,
    canvasW,
    canvasH,
    padding: Math.min(64, Math.max(0, parseInt(paddingInput.value, 10) || 0)),
    trim: trimCheck.checked,
    godot: godotCheck.checked,
  };
}

async function runExport(imagePaths: string[], atlasName?: string, allowPartial = false): Promise<void> {
  btnExport.disabled = true;
  btnExport.textContent = 'Processing...';
  stats.textContent = 'Packing sprites...';

  const opts = {
    ...buildOpts(imagePaths),
    ...(atlasName     ? { atlasName }     : {}),
    ...(allowPartial  ? { allowPartial }  : {}),
  };

  try {
    const result = await window.electronAPI.runPipeline(opts);

    const outName = (opts as { atlasName?: string }).atlasName ?? 'atlas';
    const size    = result.manifest.meta.size;

    // If nothing was packed, all sprites are too large — show error, skip result card
    if (result.spriteCount === 0) {
      const n = result.overflowInfo?.sprites.length ?? imagePaths.length;
      const { w, h } = result.manifest.meta.size;
      stats.textContent = `${n} sprite(s) exceed the canvas (${w}×${h}) and cannot be packed. Increase canvas size.`;
      return;
    }

    // Registrar en colección de tabs
    const tab: AtlasTab = {
      name: outName,
      base64: result.atlasBase64,
      sprites: result.manifest.sprites,
      canvasW: size.w,
      canvasH: size.h,
    };
    const existingIdx = atlasCollection.findIndex(t => t.name === outName);
    if (existingIdx >= 0) atlasCollection[existingIdx] = tab;
    else atlasCollection.push(tab);
    activeTabIndex = atlasCollection.findIndex(t => t.name === outName);
    renderTabs();
    showTab(activeTabIndex);

    overflowBanner.style.display = 'none';

    // Chain overflow into next atlas (multipack recursion)
    if (result.overflowInfo && allowPartial) {
      const overflowIds = new Set(result.overflowInfo.sprites.map((s: { id: string }) => s.id));
      const remaining   = imagePaths.filter(p => overflowIds.has(spriteIdFromPath(p)));
      if (remaining.length > 0) {
        await runExport(remaining, `atlas_${nextAtlasIndex++}`, true);
      }
    }

    // Utilization
    const sprites     = result.manifest.sprites;
    const usedPx      = Object.values(sprites).reduce((s, sp) => s + sp.w * sp.h, 0);
    const totalPx     = size.w * size.h;
    const util        = Math.round(usedPx / totalPx * 100);
    const rotated     = Object.values(sprites).filter(sp => sp.rotated).length;
    const wastePx     = totalPx - usedPx;
    const fmtK        = (n: number) => n >= 1_000_000 ? `${(n/1_000_000).toFixed(1)} Mpx` : `${Math.round(n/1_000)} Kpx`;
    const isSecondary = outName !== 'atlas';
    const rotatedNote = rotated > 0 ? ` · ${rotated} rotated` : '';
    const label = isSecondary ? `<b>${outName}</b> — ` : '';
    stats.innerHTML =
      `<div class="result-card">` +
        `<div class="result-header">` +
          `<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="2,7 6,11 12,3"/></svg>` +
          `${label}${result.spriteCount} sprites${rotatedNote}` +
        `</div>` +
        `<div class="result-meta">${size.w}&times;${size.h} &middot; ${result.elapsedMs}ms</div>` +
        `<div class="result-path">&#x2192; ${opts.outputDir}\\${outName}.png</div>` +
        `<div class="util-bar-wrap">` +
          `<div class="util-bar-track"><div class="util-bar-fill" style="width:${util}%"></div></div>` +
          `<div class="util-detail">${util}% used &middot; ${fmtK(usedPx)} packed &middot; ${fmtK(wastePx)} wasted</div>` +
        `</div>` +
      `</div>`;

  } catch (err) {
    const msg = (err as Error).message ?? '';
    const overflowMatch = msg.match(/OVERFLOW_JSON\n([\s\S]+)/);
    if (overflowMatch) {
      try {
        const info: OverflowInfo = JSON.parse(overflowMatch[1]);
        showOverflowModal(info, imagePaths);
      } catch {
        stats.textContent = `Overflow error: ${msg}`;
      }
    } else {
      stats.textContent = `Error: ${msg}`;
    }
  } finally {
    btnExport.textContent = 'Export Atlas';
    btnExport.disabled = droppedPaths.length === 0;
  }
}

function spriteIdFromPath(p: string): string {
  return p.replace(/\\/g, '/').split('/').pop()?.replace(/\.[^.]+$/, '') ?? '';
}

function buildSpriteRow(id: string, w: number, h: number, withCheckbox: boolean): HTMLLabelElement {
  const row = document.createElement('label');
  row.className = 'modal-sprite-row';
  if (withCheckbox) {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = id;
    row.appendChild(cb);
  }
  row.appendChild(document.createTextNode(` ${id}  (${w}×${h}px)`));
  return row;
}

function getSelectedAction(): string {
  return (document.querySelector<HTMLInputElement>('input[name="overflow-action"]:checked')?.value) ?? 'multipack';
}

function showOverflowModal(info: OverflowInfo, allPaths: string[]): void {
  modalTooBig.style.display = 'none';
  modalSuggestion.textContent = info.suggestion;

  // Poblar lista readonly (multipack)
  modalMultipackList.innerHTML = '';
  for (const s of info.sprites) modalMultipackList.appendChild(buildSpriteRow(s.id, s.w, s.h, false));

  // Poblar lista con checkboxes (excluir)
  modalSpriteList.innerHTML = '';
  for (const s of info.sprites) {
    const row = buildSpriteRow(s.id, s.w, s.h, true);
    row.querySelector('input')!.addEventListener('change', updateApplyButton);
    modalSpriteList.appendChild(row);
  }

  // Panel activo por defecto: multipack
  const radios = document.querySelectorAll<HTMLInputElement>('input[name="overflow-action"]');
  radios.forEach(r => {
    r.checked = r.value === 'multipack';
    r.onchange = onActionChange;
  });
  onActionChange();
  updateApplyButton();
  overflowModal.style.display = 'flex';

  modalSelectAll.onclick = () => {
    modalSpriteList.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach(cb => { cb.checked = true; });
    updateApplyButton();
  };

  modalCancel.onclick = () => {
    overflowModal.style.display = 'none';
    overflowBannerMsg.textContent = `${info.sprites.length} sprite(s) don't fit — ${info.suggestion}`;
    overflowBanner.style.display = 'flex';
    overflowBannerReopen.onclick = () => { overflowModal.style.display = 'flex'; };
    overflowBannerClose.onclick  = () => { overflowBanner.style.display = 'none'; };
  };

  modalApply.onclick = async () => {
    const action = getSelectedAction();
    overflowModal.style.display = 'none';
    const overflowIds = new Set(info.sprites.map(s => s.id));
    if (action === 'multipack') {
      const canvasW = parseInt(canvasWSelect.value, 10) || 2048;
      const canvasH = parseInt(canvasHSelect.value, 10) || 2048;
      const tooBig = info.sprites.filter(s => s.w > canvasW || s.h > canvasH);
      if (tooBig.length > 0) {
        // Build interactive checklist — checked = skip this sprite
        modalTooBigMsg.textContent =
          `${tooBig.length} sprite(s) exceed the canvas (${canvasW}×${canvasH})`;
        modalTooBigList.innerHTML = '';

        const updateTooBigProceedBtn = () => {
          const checked = modalTooBigList.querySelectorAll<HTMLInputElement>('input:checked').length;
          modalTooBigProceed.textContent =
            checked === tooBig.length ? 'Skip all & pack →'
            : checked === 0           ? 'Pack all (may fail) →'
            : `Skip ${checked} & pack →`;
        };

        const buildTooBigRow = (s: { id: string; w: number; h: number }): HTMLLabelElement => {
          const row = document.createElement('label');
          row.className = 'toobig-row';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.value = s.id;
          cb.checked = true;
          const name = document.createElement('span');
          name.className = 'toobig-name';
          name.textContent = s.id;
          const dims = document.createElement('span');
          dims.className = 'toobig-dims';
          dims.textContent = `${s.w}×${s.h}`;
          const badge = document.createElement('span');
          badge.className = 'toobig-badge';
          badge.textContent = 'too large';
          row.append(cb, name, dims, badge);
          cb.addEventListener('change', updateTooBigProceedBtn);
          return row;
        };

        for (const s of tooBig) modalTooBigList.appendChild(buildTooBigRow(s));
        updateTooBigProceedBtn();

        modalTooBigCheckAll.onclick = () => {
          modalTooBigList.querySelectorAll<HTMLInputElement>('input').forEach(cb => { cb.checked = true; });
          updateTooBigProceedBtn();
        };
        modalTooBigUncheck.onclick = () => {
          modalTooBigList.querySelectorAll<HTMLInputElement>('input').forEach(cb => { cb.checked = false; });
          updateTooBigProceedBtn();
        };

        modalTooBigProceed.onclick = async () => {
          const skipped = new Set(
            Array.from(modalTooBigList.querySelectorAll<HTMLInputElement>('input:checked'))
              .map(cb => cb.value)
          );
          // Always exclude physically-too-large sprites — they can never fit regardless of user choice
          const tooBigIds = new Set(tooBig.map(s => s.id));
          overflowModal.style.display = 'none';
          modalTooBig.style.display = 'none';

          const pathsToExport = allPaths.filter(p => {
            const id = spriteIdFromPath(p);
            return !skipped.has(id) && !tooBigIds.has(id);
          });

          if (pathsToExport.length === 0) {
            stats.textContent = `All sprites exceed the canvas (${canvasW}×${canvasH}). Increase canvas size to pack them.`;
            return;
          }

          atlasCollection = [];
          renderTabs();
          await runExport(pathsToExport, 'atlas', true);
        };

        modalTooBig.style.display = 'block';
        overflowModal.style.display = 'flex';
        return;
      }
      modalTooBig.style.display = 'none';
      await runExport(allPaths, 'atlas', true);

    } else if (action === 'exclude') {
      const excluded = new Set(
        Array.from(modalSpriteList.querySelectorAll<HTMLInputElement>('input[type=checkbox]:checked'))
          .map(cb => cb.value)
      );
      const filteredPaths = allPaths.filter(p => !excluded.has(spriteIdFromPath(p)));
      if (filteredPaths.length === 0) {
        stats.textContent = 'No sprites to pack — uncheck at least one sprite.';
        return;
      }
      await runExport(filteredPaths);

    } else if (action === 'resize') {
      const newW = parseInt(modalCanvasW.value, 10);
      const newH = parseInt(modalCanvasH.value, 10);
      canvasWSelect.value = String(newW);
      canvasHSelect.value = String(newH);
      await runExport(allPaths);
    }
  };
}

function onActionChange(): void {
  const action = getSelectedAction();
  modalMultipackList.style.display  = action === 'multipack' ? 'flex' : 'none';
  modalExcludePanel.style.display   = action === 'exclude'   ? 'block' : 'none';
  modalResizePanel.style.display    = action === 'resize'    ? 'block' : 'none';
  updateApplyButton();
}

function updateApplyButton(): void {
  const action = getSelectedAction();
  if (action === 'exclude') {
    modalApply.disabled = modalSpriteList.querySelector<HTMLInputElement>('input:checked') === null;
  } else {
    modalApply.disabled = false;
  }
}


btnExport.addEventListener('click', async () => {
  if (droppedPaths.length === 0) return;
  atlasCollection = [];
  renderTabs();
  await runExport(droppedPaths);
});

// ── Menu events ───────────────────────────────────────────────────────────────
async function loadFolderPath(folderPath: string): Promise<void> {
  stats.textContent = 'Reading files...';
  const result = await window.electronAPI.getImagesFromFolder(folderPath);
  droppedPaths = result.error ? [] : result.paths;
  nextAtlasIndex = 1;
  atlasCollection = [];
  renderTabs();
  if (droppedPaths.length > 0) {
    dropHint.style.display = 'none';
    btnExport.disabled = false;
    stats.textContent = `${droppedPaths.length} image(s) ready — press Export`;
  } else {
    stats.textContent = result.error ?? 'No images found.';
  }
}

window.electronAPI.onMenuOpenFolder(loadFolderPath);
window.electronAPI.onMenuExport(() => {
  if (droppedPaths.length > 0) btnExport.click();
});

// ── Tabs ──────────────────────────────────────────────────────────────────────
function renderTabs(): void {
  atlasTabs.innerHTML = '';
  if (atlasCollection.length <= 1) { atlasTabs.classList.remove('visible'); return; }
  atlasTabs.classList.add('visible');
  atlasCollection.forEach((tab, i) => {
    const btn = document.createElement('button');
    btn.className = 'atlas-tab' + (i === activeTabIndex ? ' active' : '');
    btn.textContent = tab.name;
    btn.onclick = () => { activeTabIndex = i; renderTabs(); showTab(i); };
    atlasTabs.appendChild(btn);
  });
}

function showTab(idx: number): void {
  const tab = atlasCollection[idx];
  if (!tab) return;
  const img = new Image();
  img.onload = () => {
    canvas.width  = tab.canvasW;
    canvas.height = tab.canvasH;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, tab.canvasW, tab.canvasH);
    ctx.drawImage(img, 0, 0);
    canvas.classList.add('visible');
  };
  img.src = `data:image/png;base64,${tab.base64}`;
}

// ── Hover tooltip ─────────────────────────────────────────────────────────────
canvas.addEventListener('mousemove', (e) => {
  const tab = atlasCollection[activeTabIndex];
  if (!tab) return;

  const rect   = canvas.getBoundingClientRect();
  const scaleX = tab.canvasW / rect.width;
  const scaleY = tab.canvasH / rect.height;
  const px     = (e.clientX - rect.left)  * scaleX;
  const py     = (e.clientY - rect.top)   * scaleY;

  let found: { id: string; sp: { x: number; y: number; w: number; h: number; rotated: boolean } } | null = null;
  for (const [id, sp] of Object.entries(tab.sprites)) {
    if (px >= sp.x && px < sp.x + sp.w && py >= sp.y && py < sp.y + sp.h) {
      found = { id, sp };
      break;
    }
  }

  if (found) {
    spriteTooltip.innerHTML =
      `<b>${found.id}</b><br>` +
      `${found.sp.w}&times;${found.sp.h}px` +
      (found.sp.rotated ? '<br><span style="color:#e9a03a">rotated 90°</span>' : '');
    spriteTooltip.style.display = 'block';
    spriteTooltip.style.left = `${e.clientX + 14}px`;
    spriteTooltip.style.top  = `${e.clientY - 10}px`;
  } else {
    spriteTooltip.style.display = 'none';
  }
});

canvas.addEventListener('mouseleave', () => {
  spriteTooltip.style.display = 'none';
});
