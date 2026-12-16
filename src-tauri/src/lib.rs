mod discord;
mod engine;
mod hook;
mod icons;
mod macros;
mod overlay;
mod platform;
mod state;

use serde_json::{json, Value};
use state::{b, f, s, sh, Rect, Session, Shared};
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::{Mutex, OnceLock, RwLock};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, LogicalSize, Manager, PhysicalPosition, Window, WindowEvent, Wry};

const DATA_FILES: [&str; 6] = ["settings.json", "presets.json", "macros.json", "settings-slots.json", "stats.json", "setup.json"];

fn data_dir() -> std::path::PathBuf {
    // same folder as the Electron versions, so settings, presets and stats carry over
    let d = dirs::config_dir().unwrap_or_else(std::env::temp_dir).join("lulune-autoclicker");
    let _ = std::fs::create_dir_all(&d);
    d
}

fn read_json_file(name: &str) -> Value {
    std::fs::read_to_string(data_dir().join(name))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(Value::Null)
}

// ---------------------------------------------------------------- window helpers

fn main_window() -> Option<tauri::WebviewWindow> {
    sh().app.get_webview_window("main")
}

/// Ask WebView2 to trim its memory while the window is hidden in the tray.
#[cfg(windows)]
fn webview_memory(w: &tauri::WebviewWindow, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;
    let _ = w.with_webview(move |wv| unsafe {
        if let Ok(core) = wv.controller().CoreWebView2() {
            if let Ok(c19) = core.cast::<ICoreWebView2_19>() {
                let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
                let _ = c19.SetMemoryUsageTargetLevel(level);
            }
        }
    });
}
#[cfg(not(windows))]
fn webview_memory(_w: &tauri::WebviewWindow, _low: bool) {}

pub fn show_main() {
    let app = sh().app.clone();
    let _ = sh().app.run_on_main_thread(move || {
        if let Some(w) = app.get_webview_window("main") {
            webview_memory(&w, false);
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
            sh().win_visible.store(true, SeqCst);
        }
    });
}

pub fn minimize_main() {
    let app = sh().app.clone();
    let _ = sh().app.run_on_main_thread(move || {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.minimize();
        }
    });
}

pub fn refresh_monitors() {
    let app = sh().app.clone();
    let _ = sh().app.run_on_main_thread(move || {
        let mons: Vec<Rect> = app
            .available_monitors()
            .unwrap_or_default()
            .iter()
            .map(|m| Rect { x: m.position().x, y: m.position().y, w: m.size().width as i32, h: m.size().height as i32 })
            .collect();
        *sh().monitors.lock().unwrap() = mons;
    });
}

fn cache_window_rect(w: &Window) {
    if let (Ok(p), Ok(sz)) = (w.outer_position(), w.outer_size()) {
        *sh().win_rect.lock().unwrap() = Some(Rect { x: p.x, y: p.y, w: sz.width as i32, h: sz.height as i32 });
        let visible = w.is_visible().unwrap_or(true) && !w.is_minimized().unwrap_or(false) && sz.width > 0;
        sh().win_visible.store(visible, SeqCst);
    }
}

static ZOOM: Mutex<f64> = Mutex::new(1.0);
static LAST_SIZE: Mutex<(f64, f64)> = Mutex::new((800.0, 200.0));

fn apply_size(w: f64, h: f64) {
    *LAST_SIZE.lock().unwrap() = (w, h);
    let z = *ZOOM.lock().unwrap();
    if let Some(win) = main_window() {
        let _ = win.set_size(LogicalSize::new(w * z, h * z));
    }
}

// ---------------------------------------------------------------- tray + icons

struct Tray {
    toggle: MenuItem<Wry>,
    show: MenuItem<Wry>,
    quit: MenuItem<Wry>,
}
static TRAY: OnceLock<Tray> = OnceLock::new();

fn tray_texts() -> (String, String, String, String) {
    let st = sh();
    let set = st.settings.read().unwrap();
    let fr = s(&set, "language", "en") == "fr";
    let hk = s(&set, "hotkey", "F6").to_uppercase();
    let clicking = st.clicking.load(SeqCst);
    let paused = st.paused.load(SeqCst);
    let toggle = match (clicking, fr) {
        (true, true) => format!("Arrêter ({hk})"),
        (true, false) => format!("Stop ({hk})"),
        (false, true) => format!("Démarrer ({hk})"),
        (false, false) => format!("Start ({hk})"),
    };
    let state = if clicking { if paused { if fr { "en pause" } else { "paused" } } else { "ON" } } else { "OFF" };
    (
        toggle,
        if fr { "Afficher LuLune" } else { "Show LuLune" }.into(),
        if fr { "Quitter" } else { "Quit" }.into(),
        format!("LuLune AutoClicker — {state} ({hk})"),
    )
}

pub fn on_click_state() {
    let st = sh();
    let (t, sh_txt, q, tip) = tray_texts();
    if let Some(tr) = TRAY.get() {
        let _ = tr.toggle.set_text(t);
        let _ = tr.show.set_text(sh_txt);
        let _ = tr.quit.set_text(q);
    }
    let icon = icons::current_icon(&st.settings.read().unwrap(), st.clicking.load(SeqCst) && !st.paused.load(SeqCst));
    let app = st.app.clone();
    let _ = st.app.run_on_main_thread(move || {
        if let Some(tray) = app.tray_by_id("main") {
            let _ = tray.set_tooltip(Some(tip));
            if let Some(i) = icon.clone() {
                let _ = tray.set_icon(Some(i));
            }
        }
        if let (Some(w), Some(i)) = (app.get_webview_window("main"), icon) {
            let _ = w.set_icon(i);
        }
    });
    overlay::sync();
    discord::sync();
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(app, "toggle", "Start (F6)", true, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "Show LuLune", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&toggle, &show, &sep, &quit])?;
    let icon = icons::current_icon(&sh().settings.read().unwrap(), false).or_else(|| app.default_window_icon().cloned());
    let mut tb = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("LuLune AutoClicker")
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "toggle" => engine::toggle(false),
            "show" => show_main(),
            "quit" => quit_now(app),
            _ => {}
        })
        .on_tray_icon_event(|_t, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                show_main();
            }
        });
    if let Some(i) = icon {
        tb = tb.icon(i);
    }
    tb.build(app)?;
    let _ = TRAY.set(Tray { toggle, show, quit });
    Ok(())
}

fn quit_now(app: &AppHandle) {
    engine::stop("App closed");
    sh().save_stats();
    discord::shutdown();
    app.exit(0);
}

// ---------------------------------------------------------------- startup / admin

fn apply_run_on_startup(on: bool) {
    #[cfg(any(windows, target_os = "macos"))]
    {
        use tauri_plugin_autostart::ManagerExt;
        if cfg!(debug_assertions) {
            return;
        }
        let al = sh().app.autolaunch();
        let _ = if on { al.enable() } else { al.disable() };
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        // XDG autostart entry; points at the AppImage itself when running from one
        let dir = dirs::config_dir().unwrap_or_default().join("autostart");
        let file = dir.join("lulune-autoclicker.desktop");
        if on {
            let exe = std::env::var("APPIMAGE").ok().or_else(|| std::env::current_exe().ok().map(|p| p.to_string_lossy().to_string()));
            if let Some(exe) = exe {
                let _ = std::fs::create_dir_all(&dir);
                let _ = std::fs::write(&file, format!("[Desktop Entry]\nType=Application\nName=LuLune AutoClicker\nExec=\"{exe}\" --hidden\nX-GNOME-Autostart-enabled=true\n"));
            }
        } else {
            let _ = std::fs::remove_file(&file);
        }
    }
}

// ---------------------------------------------------------------- updater

#[derive(Default)]
struct Upd {
    state: Value,
    pending: Option<(tauri_plugin_updater::Update, Vec<u8>)>,
}
static UPD: Mutex<Option<Upd>> = Mutex::new(None);

fn upd_state(v: Value) {
    let mut g = UPD.lock().unwrap();
    g.get_or_insert_with(Upd::default).state = v.clone();
    drop(g);
    sh().emit("update-status", v);
}

async fn check_and_download(app: AppHandle) -> Value {
    use tauri_plugin_updater::UpdaterExt;
    let updater = match app.updater() {
        Ok(u) => u,
        Err(e) => return json!({ "state": "error", "error": e.to_string(), "managed": false }),
    };
    let update = match updater.check().await {
        Ok(Some(u)) => u,
        Ok(None) => {
            let v = json!({ "state": "none", "managed": true });
            upd_state(v.clone());
            return v;
        }
        Err(e) => {
            let v = json!({ "state": "error", "error": e.to_string(), "managed": true });
            upd_state(v.clone());
            return v;
        }
    };
    let version = update.version.clone();
    upd_state(json!({ "state": "downloading", "version": version, "percent": 0, "managed": true }));
    let mut got: usize = 0;
    let mut last_pct = 0u64;
    let ver2 = version.clone();
    let bytes = update
        .download(
            move |chunk, total| {
                got += chunk;
                if let Some(t) = total {
                    let pct = (got as f64 / t as f64 * 100.) as u64;
                    if pct >= last_pct + 5 {
                        last_pct = pct;
                        sh().emit("update-status", json!({ "state": "downloading", "version": ver2, "percent": pct, "managed": true }));
                    }
                }
            },
            || {},
        )
        .await;
    match bytes {
        Ok(bytes) => {
            let v = json!({ "state": "ready", "version": version, "managed": true });
            {
                let mut g = UPD.lock().unwrap();
                let u = g.get_or_insert_with(Upd::default);
                u.pending = Some((update, bytes));
            }
            upd_state(v.clone());
            v
        }
        Err(e) => {
            let v = json!({ "state": "error", "error": e.to_string(), "managed": true });
            upd_state(v.clone());
            v
        }
    }
}

// ---------------------------------------------------------------- commands

#[tauri::command]
fn engine_init(settings: Value, macros: Vec<Value>) -> Value {
    let st = sh();
    *st.macros.write().unwrap() = macros;
    let zoom = f(&settings, "appearance.scale", 100.) / 100.;
    *st.settings.write().unwrap() = settings;
    st.settings_ver.fetch_add(1, SeqCst);
    *ZOOM.lock().unwrap() = zoom.clamp(0.5, 2.0);
    hook::invalidate();
    on_click_state();
    json!({
        "platform": platform::platform_name(),
        "platformWarning": platform::platform_warning(st.hook_ok.load(SeqCst)),
        "version": st.app.package_info().version.to_string(),
        "stats": engine::stats_payload(),
        "isAdmin": st.is_admin,
        "nutAvailable": true,
        "dataDir": st.data_dir.to_string_lossy(),
    })
}

#[tauri::command]
fn app_ready(hidden: Option<bool>) {
    let launched_hidden = std::env::args().any(|a| a == "--hidden");
    if !(launched_hidden || hidden.unwrap_or(false)) {
        show_main();
    }
}

#[tauri::command]
fn engine_set_settings(settings: Value) {
    let st = sh();
    let (old_top, old_run, old_scale) = {
        let o = st.settings.read().unwrap();
        (b(&o, "behavior.alwaysOnTop", false), b(&o, "startup.runOnStartup", false), f(&o, "appearance.scale", 100.))
    };
    let top = b(&settings, "behavior.alwaysOnTop", false);
    let run = b(&settings, "startup.runOnStartup", false);
    let scale = f(&settings, "appearance.scale", 100.);
    *st.settings.write().unwrap() = settings;
    st.settings_ver.fetch_add(1, SeqCst);
    hook::invalidate();
    if old_top != top {
        if let Some(w) = main_window() {
            let _ = w.set_always_on_top(top);
        }
    }
    if old_run != run {
        apply_run_on_startup(run);
    }
    if (old_scale - scale).abs() > 0.1 {
        set_zoom(scale / 100.);
    }
    on_click_state();
}

#[tauri::command]
fn engine_set_macros(macros: Vec<Value>) {
    *sh().macros.write().unwrap() = macros;
    hook::invalidate();
}

fn click_state() -> Value {
    json!({ "clicking": sh().clicking.load(SeqCst), "paused": sh().paused.load(SeqCst) })
}

static START_TIMER: AtomicU64 = AtomicU64::new(0);

#[tauri::command]
fn toggle_clicking() -> Value {
    engine::toggle(false);
    click_state()
}
#[tauri::command]
fn start_clicking(delay_ms: Option<u64>) -> Value {
    let d = delay_ms.unwrap_or(0).min(10_000);
    if d > 0 {
        let id = START_TIMER.fetch_add(1, SeqCst) + 1;
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(d));
            if START_TIMER.load(SeqCst) == id {
                engine::start();
            }
        });
        return json!({ "clicking": false, "paused": false, "countdownMs": d });
    }
    engine::start();
    click_state()
}
#[tauri::command]
fn cancel_start() -> Value {
    START_TIMER.fetch_add(1, SeqCst);
    click_state()
}
#[tauri::command]
fn stop_clicking(reason: Option<String>) -> Value {
    engine::stop(reason.as_deref().unwrap_or("Stopped manually"));
    click_state()
}
#[tauri::command]
fn toggle_pause() -> Value {
    engine::toggle_pause();
    click_state()
}
#[tauri::command]
fn panic_stop() -> Value {
    engine::panic_stop();
    click_state()
}
#[tauri::command]
fn set_view(view: String) {
    *sh().view.lock().unwrap() = view;
}
#[tauri::command]
fn sample_pixel_color() -> Value {
    platform::cursor_pos()
        .and_then(|(x, y)| platform::pixel_at(x, y))
        .map(|(r, g, b)| json!({ "r": r, "g": g, "b": b }))
        .unwrap_or(Value::Null)
}
#[tauri::command]
fn get_cursor_pos() -> Value {
    platform::cursor_pos().map(|(x, y)| json!({ "x": x, "y": y })).unwrap_or(json!({ "x": 0, "y": 0 }))
}
#[tauri::command]
fn set_hotkey_capture(active: bool) -> Value {
    sh().capture.store(active, SeqCst);
    json!({ "ok": true, "capturing": active })
}
#[tauri::command]
fn run_macro(id: String) -> bool {
    macros::run(&id);
    true
}
#[tauri::command]
fn macro_start_recording() -> Value {
    macros::ensure_recording(true)
}
#[tauri::command]
fn macro_stop_recording() -> Value {
    macros::stop_recording()
}
#[tauri::command]
fn macro_set_steps(steps: Vec<Value>) -> Value {
    macros::set_steps(steps)
}
#[tauri::command]
fn macro_add_click(button: Option<String>) -> Value {
    macros::ensure_recording(false);
    let btn = match button.as_deref() {
        Some("right") => "right",
        Some("middle") => "middle",
        _ => "left",
    };
    macros::record_click(btn);
    macros::get()
}
#[tauri::command]
fn macro_add_key(key: String) -> Value {
    macros::ensure_recording(false);
    let k = key.trim().to_lowercase();
    if !k.is_empty() {
        macros::push_step(json!({ "type": "key", "key": k }));
    }
    macros::get()
}
#[tauri::command]
fn macro_add_sequence(seq: String) -> Value {
    macros::ensure_recording(false);
    let keys: Vec<String> = seq.split(|c: char| c.is_whitespace() || c == ',').map(|k| k.trim().to_lowercase()).filter(|k| !k.is_empty()).collect();
    if keys.len() == 1 {
        macros::push_step(json!({ "type": "key", "key": keys[0] }));
    } else if keys.len() > 1 {
        macros::push_step(json!({ "type": "sequence", "keys": keys }));
    }
    macros::get()
}
#[tauri::command]
fn macro_add_delay(ms: u64) -> Value {
    macros::add_delay(ms)
}
#[tauri::command]
fn macro_clear_steps() -> Value {
    macros::clear()
}
#[tauri::command]
fn macro_get_recording() -> Value {
    macros::get()
}
#[tauri::command]
async fn draw_zone() -> Value {
    let r = tauri::async_runtime::spawn_blocking(overlay::draw_zone).await.ok().flatten();
    r.map(|r| json!({ "x": r.x, "y": r.y, "w": r.w, "h": r.h })).unwrap_or(Value::Null)
}
#[tauri::command]
fn read_data(name: String) -> Value {
    if !DATA_FILES.contains(&name.as_str()) {
        return Value::Null;
    }
    read_json_file(&name)
}
#[tauri::command]
fn write_data(name: String, value: Value) -> bool {
    if !DATA_FILES.contains(&name.as_str()) || name == "stats.json" {
        return false;
    }
    sh().save_json(&name, &value);
    true
}
#[tauri::command]
fn reset_stats() -> Value {
    let st = sh();
    *st.stats.lock().unwrap() = default_stats();
    st.save_stats();
    engine::stats_payload()
}
#[tauri::command]
fn get_stats() -> Value {
    engine::stats_payload()
}
#[tauri::command]
fn open_data_dir() {
    use tauri_plugin_opener::OpenerExt;
    let _ = sh().app.opener().open_path(sh().data_dir.to_string_lossy(), None::<&str>);
}
#[tauri::command]
fn export_diagnostics(path: String) -> bool {
    let st = sh();
    let report = format!(
        "LuLune AutoClicker {}\nplatform: {} ({})\nadmin: {}\nhook: {}\n\n== settings ==\n{}\n\n== stats ==\n{}\n\n== engine.log ==\n{}\n",
        st.app.package_info().version,
        platform::platform_name(),
        std::env::consts::ARCH,
        st.is_admin,
        st.hook_ok.load(SeqCst),
        serde_json::to_string_pretty(&*st.settings.read().unwrap()).unwrap_or_default(),
        serde_json::to_string_pretty(&*st.stats.lock().unwrap()).unwrap_or_default(),
        st.log.lock().unwrap().join("\n")
    );
    std::fs::write(path, report).is_ok()
}
#[tauri::command]
fn read_text_file(path: String) -> Option<String> {
    let p = std::path::Path::new(&path);
    let ok = p.extension().map(|e| e == "json" || e == "txt").unwrap_or(false);
    if !ok {
        return None;
    }
    std::fs::read_to_string(p).ok()
}
#[tauri::command]
fn write_text_file(path: String, content: String) -> bool {
    let p = std::path::Path::new(&path);
    let ok = p.extension().map(|e| e == "json" || e == "txt").unwrap_or(false);
    ok && std::fs::write(p, content).is_ok()
}
/// Copy a picked background / sound file into the data folder (served by the asset protocol).
#[tauri::command]
fn import_media(path: String, slot: String) -> Option<String> {
    let src = std::path::Path::new(&path);
    let ext = src.extension()?.to_string_lossy().to_lowercase();
    let allowed = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "mp4", "webm", "mov", "wav", "mp3", "ogg", "flac", "m4a"];
    if !allowed.contains(&ext.as_str()) {
        return None;
    }
    let meta = std::fs::metadata(src).ok()?;
    if meta.len() > 200 * 1024 * 1024 {
        return None;
    }
    let slot: String = slot.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
    let dir = sh().data_dir.join("media");
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            if e.path().file_stem().map(|s| s.to_string_lossy() == slot).unwrap_or(false) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let dst = dir.join(format!("{slot}.{ext}"));
    std::fs::copy(src, &dst).ok()?;
    Some(dst.to_string_lossy().to_string())
}
#[tauri::command]
fn list_windows() -> Vec<Value> {
    platform::list_windows()
}
#[tauri::command]
fn list_fonts() -> Vec<String> {
    platform::list_fonts()
}
#[tauri::command]
fn relaunch_as_admin(app: AppHandle) -> bool {
    if platform::relaunch_as_admin("--elevated-restart") {
        engine::stop("Restarting as administrator");
        sh().save_stats();
        app.exit(0);
        true
    } else {
        false
    }
}
#[tauri::command]
fn set_window_mode(mode: String, view: Option<String>, height: Option<f64>) -> Value {
    if let Some(v) = view {
        *sh().view.lock().unwrap() = v;
    }
    let (w, h) = match mode.as_str() {
        "mini" => (800.0, height.unwrap_or(200.0).clamp(120.0, 400.0)),
        "setup" => (860.0, 600.0),
        "compact" => (800.0, 620.0),
        _ => (920.0, 760.0),
    };
    apply_size(w, h);
    json!({ "ok": true, "mode": mode, "width": w, "height": h })
}
#[tauri::command]
fn set_zoom(factor: f64) {
    let z = factor.clamp(0.5, 2.0);
    *ZOOM.lock().unwrap() = z;
    if let Some(w) = main_window() {
        let _ = w.set_zoom(z);
    }
    let (w, h) = *LAST_SIZE.lock().unwrap();
    apply_size(w, h);
}
#[tauri::command]
async fn check_update(app: AppHandle) -> Value {
    check_and_download(app).await
}
#[tauri::command]
fn get_update_status() -> Value {
    UPD.lock().unwrap().as_ref().map(|u| u.state.clone()).filter(|v| !v.is_null()).unwrap_or(json!({ "state": "idle", "managed": true }))
}
#[tauri::command]
fn install_update(app: AppHandle) -> bool {
    let pending = UPD.lock().unwrap().as_mut().and_then(|u| u.pending.take());
    let Some((update, bytes)) = pending else { return false };
    engine::stop("Updating");
    sh().save_stats();
    if update.install(bytes).is_ok() {
        app.restart();
    }
    false
}
#[tauri::command]
fn quit_app(app: AppHandle) {
    quit_now(&app);
}
#[tauri::command]
fn win_hide_to_tray() {
    if let Some(w) = main_window() {
        let _ = w.hide();
        webview_memory(&w, true);
        sh().win_visible.store(false, SeqCst);
    }
}

fn default_stats() -> Value {
    json!({
        "totalClicks": 0, "totalClickingTimeMs": 0, "clickingSessions": 0, "lastSessionClicks": 0,
        "lastStopReason": "", "dailyClicks": [], "sessions": [], "dailyGoalNotifiedDay": ""
    })
}

// ---------------------------------------------------------------- run

pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--elevated-restart") {
        // the non-elevated copy is exiting; let it release the single-instance lock
        std::thread::sleep(Duration::from_millis(1200));
    }
    let raw_settings = read_json_file("settings.json");
    if cfg!(windows) && b(&raw_settings, "startup.runAsAdmin", false) && !platform::is_admin() && !args.iter().any(|a| a == "--no-elevate") {
        let pass: Vec<String> = args.iter().skip(1).cloned().chain(["--elevated-restart".to_string()]).collect();
        if platform::relaunch_as_admin(&pass.join(" ")) {
            return;
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|_app, _args, _cwd| {
            if state::ready() {
                show_main();
            }
        }))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(move |app| {
            let mut stats = read_json_file("stats.json");
            if !stats.is_object() {
                stats = default_stats();
            }
            state::init(Shared {
                app: app.handle().clone(),
                data_dir: data_dir(),
                settings: RwLock::new(if raw_settings.is_object() { raw_settings.clone() } else { json!({}) }),
                settings_ver: AtomicU64::new(1),
                macros: RwLock::new(read_json_file("macros.json").as_array().cloned().unwrap_or_default()),
                clicking: AtomicBool::new(false),
                paused: AtomicBool::new(false),
                capture: AtomicBool::new(false),
                master_armed: AtomicBool::new(false),
                generation: AtomicU64::new(0),
                session_clicks: AtomicU64::new(0),
                session: Mutex::new(Session { start: None, start_epoch_ms: 0, point_index: 0, timestamps: VecDeque::new() }),
                stats: Mutex::new(stats),
                win_rect: Mutex::new(None),
                win_visible: AtomicBool::new(false),
                view: Mutex::new("simple".into()),
                monitors: Mutex::new(vec![]),
                log: Mutex::new(vec![]),
                hook_ok: AtomicBool::new(false),
                is_admin: platform::is_admin(),
            });
            let st = sh();
            st.log(format!("LuLune {} started ({}), admin={}", app.package_info().version, platform::platform_name(), st.is_admin));
            hook::start();
            refresh_monitors();
            if let Err(e) = setup_tray(app.handle()) {
                st.log(format!("tray unavailable: {e}"));
            }

            let set = st.settings.read().unwrap().clone();
            *ZOOM.lock().unwrap() = (f(&set, "appearance.scale", 100.) / 100.).clamp(0.5, 2.0);
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.set_always_on_top(b(&set, "behavior.alwaysOnTop", false));
                let setup_done = b(&set, "setup.done", false) || set.get("cps").is_some();
                let (lw, lh) = if !setup_done {
                    (860.0, 600.0)
                } else if s(&set, "appearance.uiMode", "compact") == "compact" {
                    (800.0, 200.0)
                } else {
                    (800.0, 620.0)
                };
                apply_size(lw, lh);
                let z = *ZOOM.lock().unwrap();
                if (z - 1.0).abs() > 0.01 {
                    let _ = w.set_zoom(z);
                }
                // restore the saved position only if it is still on a connected screen
                let pos = &set["windowPosition"];
                if b(&set, "startup.rememberWindowPosition", true) && pos["x"].is_number() {
                    let (x, y) = (f(pos, "x", 0.) as i32, f(pos, "y", 0.) as i32);
                    let on_screen = w.available_monitors().unwrap_or_default().iter().any(|m| {
                        let p = m.position();
                        let sz = m.size();
                        x + 60 >= p.x && x + 60 <= p.x + sz.width as i32 && y + 20 >= p.y && y + 20 <= p.y + sz.height as i32
                    });
                    if on_screen {
                        let _ = w.set_position(PhysicalPosition::new(x, y));
                    } else {
                        let _ = w.center();
                    }
                } else {
                    let _ = w.center();
                }
            }
            // fallback: show the window even if the page never says it's ready
            std::thread::spawn(|| {
                std::thread::sleep(Duration::from_secs(4));
                if !std::env::args().any(|a| a == "--hidden") && !sh().win_visible.load(SeqCst) {
                    show_main();
                }
            });
            // check for updates in the background (installed builds only)
            if !cfg!(debug_assertions) {
                let h = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio_sleep(8).await;
                    check_and_download(h).await;
                });
            }
            Ok(())
        })
        .on_window_event(|w, ev| {
            if w.label() != "main" || !state::ready() {
                return;
            }
            match ev {
                WindowEvent::Moved(p) => {
                    cache_window_rect(w);
                    let (x, y) = (p.x, p.y);
                    if x > -10000 && y > -10000 {
                        let st = sh();
                        state::set_path(&mut st.settings.write().unwrap(), "windowPosition", json!({ "x": x, "y": y }));
                        st.emit("window-moved", json!({ "x": x, "y": y }));
                    }
                }
                WindowEvent::Resized(_) | WindowEvent::Focused(_) => cache_window_rect(w),
                WindowEvent::ScaleFactorChanged { .. } => refresh_monitors(),
                WindowEvent::CloseRequested { api, .. } => {
                    if sh().setting("startup.minimizeToTray").as_bool().unwrap_or(false) && TRAY.get().is_some() {
                        api.prevent_close();
                        let _ = w.hide();
                        if let Some(ww) = main_window() {
                            webview_memory(&ww, true);
                        }
                        sh().win_visible.store(false, SeqCst);
                    } else {
                        quit_now(w.app_handle());
                    }
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            engine_init, app_ready, engine_set_settings, engine_set_macros, toggle_clicking, start_clicking, cancel_start,
            stop_clicking, toggle_pause, panic_stop, set_view, sample_pixel_color, get_cursor_pos, set_hotkey_capture,
            run_macro, macro_start_recording, macro_stop_recording, macro_set_steps, macro_add_click, macro_add_key,
            macro_add_sequence, macro_add_delay, macro_clear_steps, macro_get_recording, draw_zone, read_data, write_data,
            reset_stats, get_stats, open_data_dir, export_diagnostics, read_text_file, write_text_file, import_media,
            list_windows, list_fonts, relaunch_as_admin, set_window_mode, set_zoom, check_update, get_update_status,
            install_update, quit_app, win_hide_to_tray
        ])
        .run(tauri::generate_context!())
        .expect("error while running LuLune AutoClicker");
}

async fn tokio_sleep(secs: u64) {
    let (tx, rx) = std::sync::mpsc::channel::<()>();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(secs));
        let _ = tx.send(());
    });
    let _ = tauri::async_runtime::spawn_blocking(move || rx.recv()).await;
}
