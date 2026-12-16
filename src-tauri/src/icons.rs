//! Tray / taskbar icon: dark or light tile, and an "active" variant while clicking.
//! The logo has three colours (tile, crescent, crosshair); each pixel is split into those
//! three and rebuilt with the new colours, so anti-aliased edges stay smooth.
use crate::state::{b, s};
use serde_json::Value;
use tauri::image::Image;

const BASE: &[u8] = include_bytes!("../icons/tray.png");
const TILE: [f32; 3] = [14., 13., 19.];
const MOON: [f32; 3] = [236., 234., 244.];
const MARK: [f32; 3] = [139., 124., 246.];

fn hex(h: &str) -> Option<[f32; 3]> {
    let h = h.trim().trim_start_matches('#');
    if h.len() != 6 {
        return None;
    }
    let p = |i: usize| u8::from_str_radix(&h[i..i + 2], 16).ok().map(|v| v as f32);
    Some([p(0)?, p(2)?, p(4)?])
}

fn recolor(tile: [f32; 3], moon: [f32; 3], mark: [f32; 3]) -> Option<Image<'static>> {
    let img = Image::from_bytes(BASE).ok()?;
    let (w, h) = (img.width(), img.height());
    let mut px = img.rgba().to_vec();
    // p = TILE + u*(MOON-TILE) + v*(MARK-TILE), solved by least squares
    let a: [f32; 3] = [MOON[0] - TILE[0], MOON[1] - TILE[1], MOON[2] - TILE[2]];
    let c: [f32; 3] = [MARK[0] - TILE[0], MARK[1] - TILE[1], MARK[2] - TILE[2]];
    let dot = |x: [f32; 3], y: [f32; 3]| x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    let (aa, ac, cc) = (dot(a, a), dot(a, c), dot(c, c));
    let det = aa * cc - ac * ac;
    for p in px.chunks_exact_mut(4) {
        if p[3] == 0 {
            continue;
        }
        let d = [p[0] as f32 - TILE[0], p[1] as f32 - TILE[1], p[2] as f32 - TILE[2]];
        let (da, dc) = (dot(d, a), dot(d, c));
        let u = ((cc * da - ac * dc) / det).clamp(0., 1.);
        let v = ((aa * dc - ac * da) / det).clamp(0., 1.);
        for i in 0..3 {
            p[i] = (tile[i] + u * (moon[i] - tile[i]) + v * (mark[i] - tile[i])).round().clamp(0., 255.) as u8;
        }
    }
    Some(Image::new_owned(px, w, h))
}

pub fn current_icon(set: &Value, active: bool) -> Option<Image<'static>> {
    let theme = s(set, "appearance.iconTheme", "auto");
    let light = match theme.as_str() {
        "light" => true,
        "dark" => false,
        _ => s(set, "appearance.theme", "dark") == "light",
    };
    let (tile, moon) = if light { ([244., 243., 248.], [28., 26., 36.]) } else { (TILE, MOON) };
    let mark = if active && b(set, "appearance.activeIcon", true) {
        if s(set, "appearance.iconColor", "theme") == "theme" {
            hex(&s(set, "appearance.customAccent", "#8b7cf6")).unwrap_or([34., 197., 94.])
        } else {
            [34., 197., 94.]
        }
    } else {
        MARK
    };
    if !light && !active {
        return Image::from_bytes(BASE).ok().map(|i| i.to_owned());
    }
    recolor(tile, moon, mark)
}
