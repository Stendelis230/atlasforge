// MaxRects 2D Bin Packing — BSSF con rotacion 90° opcional

#[derive(Clone, Debug)]
pub struct RectInput {
    pub id: String,
    pub w: u32,
    pub h: u32,
}

#[derive(Clone, Debug)]
pub struct PackedRect {
    pub id: String,
    pub x: u32,
    pub y: u32,
    pub w: u32,   // dimensiones en el atlas (ya rotadas si aplica)
    pub h: u32,
    pub rotated: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct FreeRect {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
}

impl FreeRect {
    fn contains(&self, other: &FreeRect) -> bool {
        other.x >= self.x
            && other.y >= self.y
            && other.x + other.w <= self.x + self.w
            && other.y + other.h <= self.y + self.h
    }
}

pub fn pack(mut sprites: Vec<RectInput>, canvas_w: u32, canvas_h: u32, padding: u32, allow_rotation: bool) -> Vec<PackedRect> {
    sprites.sort_by(|a, b| (b.w * b.h).cmp(&(a.w * a.h)));

    let mut free_rects = vec![FreeRect { x: 0, y: 0, w: canvas_w, h: canvas_h }];
    let mut result = Vec::with_capacity(sprites.len());

    for sprite in &sprites {
        let pw = sprite.w + padding;
        let ph = sprite.h + padding;

        let Some((best_idx, rotated)) = find_best_fit(&free_rects, pw, ph, allow_rotation) else {
            result.push(PackedRect {
                id: sprite.id.clone(),
                x: u32::MAX, y: u32::MAX,
                w: sprite.w, h: sprite.h,
                rotated: false,
            });
            continue;
        };

        let placed = free_rects[best_idx];

        let (atlas_w, atlas_h, foot_w, foot_h) = if rotated {
            (sprite.h, sprite.w, ph, pw)
        } else {
            (sprite.w, sprite.h, pw, ph)
        };

        result.push(PackedRect {
            id: sprite.id.clone(),
            x: placed.x, y: placed.y,
            w: atlas_w, h: atlas_h,
            rotated,
        });

        let placed_rect = FreeRect { x: placed.x, y: placed.y, w: foot_w, h: foot_h };
        let mut new_free: Vec<FreeRect> = Vec::new();
        let mut i = 0;
        while i < free_rects.len() {
            if intersects(&free_rects[i], &placed_rect) {
                let splits = split_free_rect(free_rects[i], placed_rect);
                free_rects.remove(i);
                new_free.extend(splits);
            } else {
                i += 1;
            }
        }
        free_rects.extend(new_free);
        prune_free_rects(&mut free_rects);
    }

    result
}

fn intersects(a: &FreeRect, b: &FreeRect) -> bool {
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}

fn find_best_fit(free_rects: &[FreeRect], pw: u32, ph: u32, allow_rotation: bool) -> Option<(usize, bool)> {
    let mut best: Option<(usize, u32, bool)> = None;

    for (i, r) in free_rects.iter().enumerate() {
        if r.w >= pw && r.h >= ph {
            let score = (r.w - pw).min(r.h - ph);
            if best.map_or(true, |(_, s, _)| score < s) {
                best = Some((i, score, false));
            }
        }
        if allow_rotation && pw != ph && r.w >= ph && r.h >= pw {
            let score = (r.w - ph).min(r.h - pw);
            if best.map_or(true, |(_, s, _)| score < s) {
                best = Some((i, score, true));
            }
        }
    }

    best.map(|(i, _, rotated)| (i, rotated))
}

fn split_free_rect(free: FreeRect, placed: FreeRect) -> Vec<FreeRect> {
    let mut out = Vec::with_capacity(4);
    if placed.x > free.x {
        out.push(FreeRect { x: free.x, y: free.y, w: placed.x - free.x, h: free.h });
    }
    if placed.x + placed.w < free.x + free.w {
        out.push(FreeRect {
            x: placed.x + placed.w,
            y: free.y,
            w: free.x + free.w - (placed.x + placed.w),
            h: free.h,
        });
    }
    if placed.y > free.y {
        out.push(FreeRect { x: free.x, y: free.y, w: free.w, h: placed.y - free.y });
    }
    if placed.y + placed.h < free.y + free.h {
        out.push(FreeRect {
            x: free.x,
            y: placed.y + placed.h,
            w: free.w,
            h: free.y + free.h - (placed.y + placed.h),
        });
    }
    out
}

fn prune_free_rects(free_rects: &mut Vec<FreeRect>) {
    let mut to_remove = vec![false; free_rects.len()];
    for i in 0..free_rects.len() {
        for j in 0..free_rects.len() {
            if i != j && !to_remove[j] && free_rects[j].contains(&free_rects[i]) {
                to_remove[i] = true;
                break;
            }
        }
    }
    let mut idx = 0;
    free_rects.retain(|_| { let keep = !to_remove[idx]; idx += 1; keep });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn no_overlap(packed: &[PackedRect]) -> bool {
        for i in 0..packed.len() {
            for j in (i + 1)..packed.len() {
                let a = &packed[i];
                let b = &packed[j];
                if a.x == u32::MAX || b.x == u32::MAX { continue; }
                if a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y {
                    return false;
                }
            }
        }
        true
    }

    #[test]
    fn test_no_collisions_100_sprites() {
        let sprites: Vec<RectInput> = (0..100)
            .map(|i| RectInput { id: format!("s_{}", i), w: 32 + (i * 7) % 96, h: 32 + (i * 11) % 96 })
            .collect();
        let result = pack(sprites, 2048, 2048, 2, true);
        assert!(no_overlap(&result), "Colision detectada entre sprites");
    }

    #[test]
    fn test_waste_under_15_percent() {
        let sprites: Vec<RectInput> = (0..100)
            .map(|i| RectInput { id: format!("s_{}", i), w: 64 + (i * 5) % 64, h: 64 + (i * 7) % 64 })
            .collect();
        let canvas_area = 1024u64 * 1024;
        let result = pack(sprites, 1024, 1024, 0, true);
        let placed_area: u64 = result.iter().filter(|r| r.x != u32::MAX).map(|r| (r.w * r.h) as u64).sum();
        let waste = 1.0 - (placed_area as f64 / canvas_area as f64);
        assert!(waste < 0.15, "Desperdicio alto: {:.1}%", waste * 100.0);
    }

    #[test]
    fn test_extreme_sizes() {
        let sprites = vec![
            RectInput { id: "tiny".into(), w: 1, h: 1 },
            RectInput { id: "large".into(), w: 1024, h: 1024 },
            RectInput { id: "wide".into(), w: 2000, h: 8 },
            RectInput { id: "tall".into(), w: 8, h: 2000 },
        ];
        assert!(no_overlap(&pack(sprites, 4096, 4096, 0, true)));
    }

    #[test]
    fn test_performance_under_5ms() {
        use std::time::Instant;
        let limit_ms: u128 = if cfg!(debug_assertions) { 50 } else { 5 };
        let sprites: Vec<RectInput> = (0..100)
            .map(|i| RectInput { id: format!("s_{}", i), w: 16 + (i * 13) % 112, h: 16 + (i * 17) % 112 })
            .collect();
        let start = Instant::now();
        let _ = pack(sprites, 2048, 2048, 2, true);
        let elapsed = start.elapsed();
        assert!(elapsed.as_millis() < limit_ms, "Tardo {}ms (limite: {}ms)", elapsed.as_millis(), limit_ms);
    }

    #[test]
    fn test_rotation_improves_packing() {
        // Sprites muy anchos que solo caben rotados en un canvas alto y estrecho
        let sprites = vec![
            RectInput { id: "wide1".into(), w: 200, h: 20 },
            RectInput { id: "wide2".into(), w: 200, h: 20 },
            RectInput { id: "wide3".into(), w: 200, h: 20 },
        ];
        // Canvas 30×700: cada sprite cabe rotado (20×200) pero no en normal (200×20 > ancho 30)
        let result = pack(sprites, 30, 700, 0, true);
        let packed_count = result.iter().filter(|r| r.x != u32::MAX).count();
        assert_eq!(packed_count, 3, "Deberian caber los 3 sprites rotados");
        let rotated_count = result.iter().filter(|r| r.rotated).count();
        assert!(rotated_count > 0, "Al menos un sprite debe estar rotado");
        assert!(no_overlap(&result));
    }
}
