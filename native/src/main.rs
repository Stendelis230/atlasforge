mod maxrects;

use serde::{Deserialize, Serialize};
use std::io::{self, Read};

#[derive(Deserialize)]
struct Input {
    sprites: Vec<Sprite>,
    canvas_w: u32,
    canvas_h: u32,
    padding: u32,
    #[serde(default = "default_true")]
    allow_rotation: bool,
}

fn default_true() -> bool { true }

#[derive(Deserialize)]
struct Sprite {
    id: String,
    w: u32,
    h: u32,
}

#[derive(Serialize)]
struct Output {
    packed: Vec<PackedSprite>,
    unpacked: Vec<String>,
}

#[derive(Serialize)]
struct PackedSprite {
    id: String,
    x: u32,
    y: u32,
    w: u32,
    h: u32,
    rotated: bool,
}

fn main() {
    let mut buf = String::new();
    if let Err(e) = io::stdin().read_to_string(&mut buf) {
        eprintln!("{}", serde_json::json!({ "error": format!("stdin read failed: {e}") }));
        std::process::exit(1);
    }

    let input: Input = match serde_json::from_str(&buf) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("{}", serde_json::json!({ "error": format!("invalid JSON input: {e}") }));
            std::process::exit(1);
        }
    };

    let rects: Vec<maxrects::RectInput> = input.sprites
        .into_iter()
        .map(|s| maxrects::RectInput { id: s.id, w: s.w, h: s.h })
        .collect();

    let all = maxrects::pack(rects, input.canvas_w, input.canvas_h, input.padding, input.allow_rotation);

    let mut unpacked: Vec<String> = Vec::new();
    let mut packed_sprites: Vec<PackedSprite> = Vec::new();

    for r in all {
        if r.x == u32::MAX {
            unpacked.push(r.id);
        } else {
            packed_sprites.push(PackedSprite { id: r.id, x: r.x, y: r.y, w: r.w, h: r.h, rotated: r.rotated });
        }
    }

    let output = Output { packed: packed_sprites, unpacked };

    match serde_json::to_string(&output) {
        Ok(json) => println!("{}", json),
        Err(e) => {
            eprintln!("{}", serde_json::json!({ "error": format!("serialization failed: {e}") }));
            std::process::exit(1);
        }
    }
}
