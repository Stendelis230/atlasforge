mod maxrects;

#[cfg(feature = "napi")]
mod bridge {
    #![deny(clippy::all)]
    use napi_derive::napi;
    use crate::maxrects;

    #[napi(object)]
    pub struct JsRectInput {
        pub id: String,
        pub w: u32,
        pub h: u32,
    }

    #[napi(object)]
    pub struct JsPackedRect {
        pub id: String,
        pub x: u32,
        pub y: u32,
        pub w: u32,
        pub h: u32,
    }

    /// Empaqueta sprites en un atlas. canvas_w/canvas_h deben ser potencias de 2.
    #[napi]
    pub fn pack_rects(sprites: Vec<JsRectInput>, canvas_w: u32, canvas_h: u32, padding: u32) -> Vec<JsPackedRect> {
        let inputs = sprites.into_iter()
            .map(|s| maxrects::RectInput { id: s.id, w: s.w, h: s.h })
            .collect();
        maxrects::pack(inputs, canvas_w, canvas_h, padding)
            .into_iter()
            .map(|r| JsPackedRect { id: r.id, x: r.x, y: r.y, w: r.w, h: r.h })
            .collect()
    }
}
