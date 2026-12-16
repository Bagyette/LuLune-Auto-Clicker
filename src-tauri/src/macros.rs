//! Macro recording and playback (port of runMacro / pushRecordedStep).
use crate::engine::{self, enigo_key};
use crate::hook;
use crate::platform;
use crate::state::{f, sh};
use enigo::{Button, Direction, Enigo, Keyboard, Mouse, Settings};
use serde_json::{json, Value};
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::Mutex;
use std::thread::sleep;
use std::time::{Duration, Instant};

static RUNNING: AtomicBool = AtomicBool::new(false);
struct Rec {
    steps: Vec<Value>,
    last: Option<Instant>,
}
static REC: Mutex<Rec> = Mutex::new(Rec { steps: vec![], last: None });

fn emit_rec() -> Value {
    let r = REC.lock().unwrap();
    let count = r.steps.iter().filter(|s| s["type"] != "delay").count();
    let v = json!({ "recording": hook::RECORDING.load(SeqCst), "steps": r.steps, "count": count });
    drop(r);
    sh().emit("macro-recording-update", v.clone());
    v
}

pub fn push_step(step: Value) {
    {
        let mut r = REC.lock().unwrap();
        let now = Instant::now();
        if let Some(last) = r.last {
            let ms = now.duration_since(last).as_millis().min(10_000) as u64;
            if ms > 0 {
                r.steps.push(json!({ "type": "delay", "ms": ms }));
            }
        }
        r.steps.push(step);
        r.last = Some(now);
    }
    emit_rec();
}

pub fn ensure_recording(clear: bool) -> Value {
    if sh().clicking.load(SeqCst) {
        engine::stop("Stopped for macro recording");
    }
    hook::RECORDING.store(true, SeqCst);
    hook::invalidate();
    {
        let mut r = REC.lock().unwrap();
        if clear {
            r.steps.clear();
            r.last = Some(Instant::now());
        } else if r.last.is_none() {
            r.last = Some(Instant::now());
        }
    }
    emit_rec()
}

pub fn stop_recording() -> Value {
    hook::RECORDING.store(false, SeqCst);
    hook::invalidate();
    emit_rec()
}

pub fn record_click(btn: &str) {
    if !hook::RECORDING.load(SeqCst) {
        return;
    }
    if let Some((x, y)) = platform::cursor_pos() {
        push_step(json!({ "type": "click", "button": btn, "x": x, "y": y }));
    }
}

pub fn set_steps(steps: Vec<Value>) -> Value {
    {
        let mut r = REC.lock().unwrap();
        r.steps = steps;
        r.last = Some(Instant::now());
    }
    emit_rec()
}
pub fn add_delay(ms: u64) -> Value {
    ensure_recording(false);
    let n = ms.min(30_000);
    if n > 0 {
        let mut r = REC.lock().unwrap();
        r.steps.push(json!({ "type": "delay", "ms": n }));
        r.last = Some(Instant::now());
    }
    emit_rec()
}
pub fn clear() -> Value {
    {
        let mut r = REC.lock().unwrap();
        r.steps.clear();
        r.last = Some(Instant::now());
    }
    emit_rec()
}
pub fn get() -> Value {
    let r = REC.lock().unwrap();
    json!({ "recording": hook::RECORDING.load(SeqCst), "steps": r.steps, "count": r.steps.iter().filter(|s| s["type"] != "delay").count() })
}

fn button(raw: &str) -> Button {
    match raw.to_lowercase().as_str() {
        "right" => Button::Right,
        "middle" => Button::Middle,
        _ => Button::Left,
    }
}

pub fn run(id: &str) {
    let st = sh();
    let id = id.to_string();
    let Some(m) = st.macros.read().unwrap().iter().find(|m| m["id"] == id.as_str()).cloned() else {
        st.emit("macro-ran", json!({ "id": id, "ok": false, "error": "Macro not found" }));
        return;
    };
    if RUNNING.swap(true, SeqCst) {
        st.emit("macro-ran", json!({ "id": id, "ok": false, "error": "A macro is already running" }));
        return;
    }
    if hook::RECORDING.load(SeqCst) {
        stop_recording();
    }
    if st.clicking.load(SeqCst) {
        engine::stop("Stopped for macro");
    }
    std::thread::spawn(move || {
        let res = (|| -> Result<(), String> {
            let mut e = Enigo::new(&Settings::default()).map_err(|e| e.to_string())?;
            let steps = m["steps"].as_array().cloned().unwrap_or_default();
            for (i, step) in steps.iter().enumerate() {
                match step["type"].as_str().unwrap_or("") {
                    "delay" => {
                        let ms = f(step, "ms", 0.).clamp(0., 30_000.) as u64;
                        if i == 0 && ms > 1000 {
                            continue;
                        }
                        sleep(Duration::from_millis(ms));
                    }
                    "moveTo" => platform::move_cursor(&mut e, f(step, "x", 0.) as i32, f(step, "y", 0.) as i32),
                    "click" => {
                        if step["x"].is_number() && step["y"].is_number() {
                            platform::move_cursor(&mut e, f(step, "x", 0.) as i32, f(step, "y", 0.) as i32);
                            sleep(Duration::from_millis(15));
                        }
                        let _ = e.button(button(step["button"].as_str().unwrap_or("left")), Direction::Click);
                    }
                    "sequence" => {
                        for k in step["keys"].as_array().cloned().unwrap_or_default() {
                            if let Some(key) = k.as_str().and_then(enigo_key) {
                                let _ = e.key(key, Direction::Press);
                                sleep(Duration::from_millis(25));
                                let _ = e.key(key, Direction::Release);
                                sleep(Duration::from_millis(40));
                            }
                        }
                    }
                    "key" => {
                        if let Some(key) = step["key"].as_str().and_then(enigo_key) {
                            let _ = e.key(key, Direction::Press);
                            sleep(Duration::from_millis(25));
                            let _ = e.key(key, Direction::Release);
                        }
                    }
                    _ => {}
                }
            }
            Ok(())
        })();
        RUNNING.store(false, SeqCst);
        match res {
            Ok(()) => sh().emit("macro-ran", json!({ "id": id, "ok": true })),
            Err(err) => sh().emit("macro-ran", json!({ "id": id, "ok": false, "error": err })),
        }
    });
}
