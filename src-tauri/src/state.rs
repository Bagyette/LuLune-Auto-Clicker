//! Shared app state, reachable from the hook thread, the click thread and commands.
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock, RwLock};
use std::time::Instant;
use tauri::{AppHandle, Emitter};

pub struct Session {
    pub start: Option<Instant>,
    pub start_epoch_ms: u64,
    pub point_index: usize,
    pub timestamps: VecDeque<Instant>,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}
impl Rect {
    pub fn contains(&self, px: i32, py: i32) -> bool {
        px >= self.x && py >= self.y && px < self.x + self.w && py < self.y + self.h
    }
}

pub struct Shared {
    pub app: AppHandle,
    pub data_dir: PathBuf,
    pub settings: RwLock<Value>,
    pub settings_ver: AtomicU64,
    pub macros: RwLock<Vec<Value>>,
    pub clicking: AtomicBool,
    pub paused: AtomicBool,
    pub capture: AtomicBool,
    pub master_armed: AtomicBool,
    pub generation: AtomicU64,
    pub session_clicks: AtomicU64,
    pub session: Mutex<Session>,
    pub stats: Mutex<Value>,
    pub win_rect: Mutex<Option<Rect>>,
    pub win_visible: AtomicBool,
    pub view: Mutex<String>,
    pub monitors: Mutex<Vec<Rect>>,
    pub log: Mutex<Vec<String>>,
    pub hook_ok: AtomicBool,
    pub is_admin: bool,
}

static SHARED: OnceLock<Shared> = OnceLock::new();

pub fn init(s: Shared) {
    let _ = SHARED.set(s);
}
pub fn sh() -> &'static Shared {
    SHARED.get().expect("state not initialised")
}
pub fn ready() -> bool {
    SHARED.get().is_some()
}

impl Shared {
    pub fn emit(&self, ev: &str, payload: Value) {
        let _ = self.app.emit(ev, payload);
    }
    pub fn running(&self, gen: u64) -> bool {
        self.clicking.load(Ordering::SeqCst) && self.generation.load(Ordering::SeqCst) == gen
    }
    pub fn log(&self, msg: impl Into<String>) {
        let line = format!("[{}] {}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"), msg.into());
        let mut l = self.log.lock().unwrap();
        l.push(line);
        if l.len() > 400 {
            let cut = l.len() - 400;
            l.drain(0..cut);
        }
        let _ = std::fs::write(self.data_dir.join("engine.log"), l.join("\n"));
    }
    pub fn setting(&self, path: &str) -> Value {
        get_path(&self.settings.read().unwrap(), path).clone()
    }
    pub fn save_json(&self, name: &str, v: &Value) {
        let p = self.data_dir.join(name);
        let tmp = p.with_extension("json.tmp");
        if let Ok(s) = serde_json::to_string_pretty(v) {
            if std::fs::write(&tmp, s).is_ok() {
                let _ = std::fs::rename(&tmp, &p);
            }
        }
    }
    pub fn save_stats(&self) {
        let st = self.stats.lock().unwrap().clone();
        self.save_json("stats.json", &st);
    }
    /// Change one settings value from the native side (toggle keybinds) and tell the UI.
    pub fn set_setting(&self, path: &str, val: Value) {
        {
            let mut s = self.settings.write().unwrap();
            set_path(&mut s, path, val);
        }
        self.settings_ver.fetch_add(1, Ordering::SeqCst);
        let snap = self.settings.read().unwrap().clone();
        self.save_json("settings.json", &snap);
        self.emit("settings-changed", snap);
    }
}

static NULL: Value = Value::Null;
pub fn get_path<'a>(v: &'a Value, path: &str) -> &'a Value {
    let mut cur = v;
    for part in path.split('.') {
        match cur.get(part) {
            Some(n) => cur = n,
            None => return &NULL,
        }
    }
    cur
}
pub fn set_path(v: &mut Value, path: &str, val: Value) {
    let parts: Vec<&str> = path.split('.').collect();
    let mut cur = v;
    for (i, part) in parts.iter().enumerate() {
        if !cur.is_object() {
            *cur = json!({});
        }
        let obj = cur.as_object_mut().unwrap();
        if i == parts.len() - 1 {
            obj.insert(part.to_string(), val);
            return;
        }
        cur = obj.entry(part.to_string()).or_insert_with(|| json!({}));
    }
}

pub fn f(v: &Value, path: &str, d: f64) -> f64 {
    match get_path(v, path) {
        Value::Number(n) => n.as_f64().unwrap_or(d),
        Value::String(s) => s.parse().unwrap_or(d),
        _ => d,
    }
}
pub fn b(v: &Value, path: &str, d: bool) -> bool {
    get_path(v, path).as_bool().unwrap_or(d)
}
pub fn s<'a>(v: &'a Value, path: &str, d: &'a str) -> String {
    get_path(v, path).as_str().unwrap_or(d).to_string()
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
pub fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}
