//! Click indicator (small always-on-top window while clicking) and the stop-zone drawer.
//! Both windows only exist while needed, so they cost no memory the rest of the time.
use crate::platform;
use crate::state::{b, f, s, sh, Rect};
use serde_json::{json, Value};
use std::sync::atomic::Ordering::SeqCst;
use std::sync::mpsc;
use std::time::Duration;
use tauri::{Emitter, Listener, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

const IND: &str = "indicator";

fn monitor_at_cursor() -> (Rect, f64) {
    let app = &sh().app;
    let (cx, cy) = platform::cursor_pos().unwrap_or((0, 0));
    let mons = app.available_monitors().unwrap_or_default();
    let m = mons
        .iter()
        .find(|m| {
            let p = m.position();
            let sz = m.size();
            cx >= p.x && cy >= p.y && cx < p.x + sz.width as i32 && cy < p.y + sz.height as i32
        })
        .or(mons.first());
    match m {
        Some(m) => (
            Rect { x: m.position().x, y: m.position().y, w: m.size().width as i32, h: m.size().height as i32 },
            m.scale_factor(),
        ),
        None => (Rect { x: 0, y: 0, w: 1920, h: 1080 }, 1.0),
    }
}

/// WebView2 needs every webview of the app to share the main window's browser arguments.
fn browser_args(app: &tauri::AppHandle) -> Option<String> {
    app.config().app.windows.first().and_then(|w| w.additional_browser_args.clone())
}

fn indicator_geometry(set: &Value) -> (PhysicalPosition<i32>, PhysicalSize<u32>) {
    let (mon, scale) = monitor_at_cursor();
    let size = f(set, "indicator.size", 32.).clamp(12., 160.);
    let show_cps = b(set, "indicator.showCps", true);
    let countdown = b(set, "indicator.countdown", false);
    let w = ((size + 20. + if show_cps { 74. } else { 0. }) * scale) as i32;
    let h = ((size + 20. + if countdown { 16. } else { 0. }) * scale) as i32;
    let dx = (f(set, "indicator.offsetX", 24.) * scale) as i32;
    let dy = (f(set, "indicator.offsetY", 24.) * scale) as i32;
    let pos = s(set, "indicator.position", "top-right");
    let x = if pos.ends_with("left") { mon.x + dx } else { mon.x + mon.w - w - dx };
    let y = if pos.starts_with("bottom") { mon.y + mon.h - h - dy } else { mon.y + dy };
    (PhysicalPosition::new(x, y), PhysicalSize::new(w as u32, h as u32))
}

/// Show/hide the indicator to match the current clicking state.
pub fn sync() {
    let st = sh();
    let set = st.settings.read().unwrap().clone();
    let want = b(&set, "indicator.enabled", true)
        && st.clicking.load(SeqCst)
        && !(st.paused.load(SeqCst) && b(&set, "behavior.hideOverlayWhenPaused", true));
    let app = st.app.clone();
    let _ = st.app.run_on_main_thread(move || {
        let existing = app.get_webview_window(IND);
        if !want {
            if let Some(w) = existing {
                let _ = w.destroy();
            }
            return;
        }
        let (pos, size) = indicator_geometry(&set);
        if let Some(w) = existing {
            let _ = w.set_position(pos);
            let _ = w.set_size(size);
            return;
        }
        let mut builder = WebviewWindowBuilder::new(&app, IND, WebviewUrl::App("indicator.html".into()));
        if let Some(a) = browser_args(&app) {
            builder = builder.additional_browser_args(&a);
        }
        let built = builder
            .title("LuLune indicator")
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .build();
        if let Ok(w) = built {
            let _ = w.set_position(pos);
            let _ = w.set_size(size);
            let _ = w.set_ignore_cursor_events(true);
            let _ = w.show();
        }
    });
}

pub fn indicator_hide() {
    let app = sh().app.clone();
    let _ = sh().app.run_on_main_thread(move || {
        if let Some(w) = app.get_webview_window(IND) {
            let _ = w.destroy();
        }
    });
}

pub fn indicator_update(stats: &Value) {
    let st = sh();
    if st.app.get_webview_window(IND).is_none() {
        return;
    }
    let ind = st.setting("indicator");
    let accent = st.setting("appearance.customAccent");
    let theme = st.setting("appearance.theme");
    let cps = st.setting("cps");
    let _ = st.app.emit_to(
        IND,
        "indicator-update",
        json!({ "stats": stats, "indicator": ind, "accent": accent, "theme": theme, "cps": cps }),
    );
}

/// Fullscreen overlay on the monitor under the cursor; returns the drawn rect in physical px.
pub fn draw_zone() -> Option<Rect> {
    let st = sh();
    let app = st.app.clone();
    let (mon, scale) = monitor_at_cursor();
    let (tx, rx) = mpsc::channel::<Option<Value>>();
    let tx2 = tx.clone();
    let id = app.once("zone-draw-result", move |ev| {
        let v: Option<Value> = serde_json::from_str(ev.payload()).ok();
        let _ = tx2.send(v.filter(|v| !v.is_null()));
    });
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        let mut builder = WebviewWindowBuilder::new(&app2, "zonedraw", WebviewUrl::App("zone-draw.html".into()));
        if let Some(a) = browser_args(&app2) {
            builder = builder.additional_browser_args(&a);
        }
        let built = builder
            .title("Draw a stop zone")
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .build();
        match built {
            Ok(w) => {
                let _ = w.set_position(PhysicalPosition::new(mon.x, mon.y));
                let _ = w.set_size(PhysicalSize::new(mon.w as u32, mon.h as u32));
                let _ = w.show();
                let _ = w.set_focus();
            }
            Err(_) => {
                let _ = tx.send(None);
            }
        }
    });
    let res = rx.recv_timeout(Duration::from_secs(600)).ok().flatten();
    app.unlisten(id);
    let app3 = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(w) = app3.get_webview_window("zonedraw") {
            let _ = w.destroy();
        }
    });
    let v = res?;
    let r = Rect {
        x: mon.x + (f(&v, "x", 0.) * scale) as i32,
        y: mon.y + (f(&v, "y", 0.) * scale) as i32,
        w: (f(&v, "w", 0.) * scale) as i32,
        h: (f(&v, "h", 0.) * scale) as i32,
    };
    (r.w >= 8 && r.h >= 8).then_some(r)
}
