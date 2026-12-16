//! Global keyboard / mouse hook. A low-level hook still sees F6 & co when another app
//! has registered the same key (RegisterHotKey-style shortcuts fail silently there).
use crate::state::{b, get_path, s, sh};
use crate::{engine, macros};
use rdev::{EventType, Key};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::atomic::Ordering::SeqCst;
use std::sync::Mutex;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
enum Input {
    K(Key),
    Mouse(u8),
}

#[derive(Clone, Debug)]
enum Action {
    Main,
    Pause,
    Panic,
    Macro(String),
    Toggle(&'static str),
    Master,
    RecordClick(&'static str),
    RecordStop,
}

#[derive(Clone, Debug)]
struct Binding {
    input: Input,
    ctrl: bool,
    shift: bool,
    alt: bool,
    meta: bool,
    action: Action,
}

#[derive(Default)]
struct Mods {
    ctrl: bool,
    shift: bool,
    alt: bool,
    meta: bool,
}

struct HookState {
    ver: u64,
    bindings: Vec<Binding>,
    mods: Mods,
    held: HashSet<Input>,
}

static HS: Mutex<Option<HookState>> = Mutex::new(None);
pub static RECORDING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static BINDINGS_VER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

pub fn invalidate() {
    BINDINGS_VER.fetch_add(1, SeqCst);
}

fn key_from_name(name: &str) -> Option<Input> {
    use Key::*;
    let n = name.trim().to_lowercase();
    let n = n.strip_prefix("key").filter(|r| r.len() == 1).map(|r| r.to_string()).unwrap_or(n);
    let n = n.strip_prefix("digit").map(|r| r.to_string()).unwrap_or(n);
    let k = match n.as_str() {
        "f1" => F1, "f2" => F2, "f3" => F3, "f4" => F4, "f5" => F5, "f6" => F6,
        "f7" => F7, "f8" => F8, "f9" => F9, "f10" => F10, "f11" => F11, "f12" => F12,
        "a" => KeyA, "b" => KeyB, "c" => KeyC, "d" => KeyD, "e" => KeyE, "f" => KeyF, "g" => KeyG,
        "h" => KeyH, "i" => KeyI, "j" => KeyJ, "k" => KeyK, "l" => KeyL, "m" => KeyM, "n" => KeyN,
        "o" => KeyO, "p" => KeyP, "q" => KeyQ, "r" => KeyR, "s" => KeyS, "t" => KeyT, "u" => KeyU,
        "v" => KeyV, "w" => KeyW, "x" => KeyX, "y" => KeyY, "z" => KeyZ,
        "0" => Num0, "1" => Num1, "2" => Num2, "3" => Num3, "4" => Num4,
        "5" => Num5, "6" => Num6, "7" => Num7, "8" => Num8, "9" => Num9,
        "numpad0" => Kp0, "numpad1" => Kp1, "numpad2" => Kp2, "numpad3" => Kp3, "numpad4" => Kp4,
        "numpad5" => Kp5, "numpad6" => Kp6, "numpad7" => Kp7, "numpad8" => Kp8, "numpad9" => Kp9,
        "space" => Space, "escape" | "esc" => Escape, "tab" => Tab, "enter" | "return" => Return,
        "insert" => Insert, "delete" | "del" => Delete, "home" => Home, "end" => End,
        "pageup" => PageUp, "pagedown" => PageDown, "capslock" => CapsLock, "backquote" | "`" => BackQuote,
        "up" | "arrowup" => UpArrow, "down" | "arrowdown" => DownArrow,
        "left" | "arrowleft" => LeftArrow, "right" | "arrowright" => RightArrow,
        "minus" => Minus, "equal" => Equal, "comma" => Comma, "period" | "dot" => Dot, "slash" => Slash,
        "semicolon" => SemiColon, "quote" => Quote, "bracketleft" => LeftBracket, "bracketright" => RightBracket,
        "backslash" => BackSlash, "pause" => Pause, "scrolllock" => ScrollLock, "printscreen" => PrintScreen,
        "mouse3" | "middle" => return Some(Input::Mouse(3)),
        "mouse4" => return Some(Input::Mouse(4)),
        "mouse5" => return Some(Input::Mouse(5)),
        other => {
            // F13–F24 have no named rdev key: Windows reports their virtual-key code
            if let Some(num) = other.strip_prefix('f').and_then(|x| x.parse::<u32>().ok()) {
                if (13..=24).contains(&num) && cfg!(windows) {
                    return Some(Input::K(Unknown(0x7C + num - 13)));
                }
            }
            return None;
        }
    };
    Some(Input::K(k))
}

fn parse(hotkey: &str, action: Action) -> Option<Binding> {
    let hk = hotkey.trim();
    if hk.is_empty() {
        return None;
    }
    let lower = hk.to_lowercase();
    let parts: Vec<&str> = lower.split('+').map(|p| p.trim()).filter(|p| !p.is_empty()).collect();
    let mut bnd = Binding { input: Input::Mouse(0), ctrl: false, shift: false, alt: false, meta: false, action };
    let mut key = None;
    for p in parts {
        match p {
            "ctrl" | "control" | "commandorcontrol" => bnd.ctrl = true,
            "shift" => bnd.shift = true,
            "alt" | "option" => bnd.alt = true,
            "cmd" | "command" | "meta" | "super" | "win" => bnd.meta = true,
            other => key = key_from_name(other),
        }
    }
    bnd.input = key?;
    Some(bnd)
}

const TOGGLES: [(&str, &str); 11] = [
    ("clickMode", "hotkeyMode"),
    ("inputType", "clickerType"),
    ("doubleClick", "doubleClick"),
    ("dutyCycle", "dutyCycle"),
    ("speedRandomization", "speedRandomization.enabled"),
    ("limits", "limits.enabled"),
    ("cornerStop", "stopZones.cornerStop.enabled"),
    ("edgeStop", "stopZones.edgeStop.enabled"),
    ("customZones", "stopZones.customZones.enabled"),
    ("clickPoints", "clickPoints.enabled"),
    ("stopWhenComplete", "clickPoints.stopWhenComplete"),
];

fn build() -> Vec<Binding> {
    let st = sh();
    let set = st.settings.read().unwrap();
    let mut out = vec![];
    let hk = |p: &str, d: &str| s(&set, p, d);
    if RECORDING.load(SeqCst) {
        out.extend(parse("F8", Action::RecordClick("left")));
        out.extend(parse("Shift+F8", Action::RecordClick("right")));
        out.extend(parse("F9", Action::RecordStop));
    } else {
        out.extend(parse(&hk("hotkey", "F6"), Action::Main));
        for m in st.macros.read().unwrap().iter() {
            if let (Some(id), Some(h)) = (m["id"].as_str(), m["hotkey"].as_str()) {
                out.extend(parse(h, Action::Macro(id.to_string())));
            }
        }
        for (name, path) in TOGGLES {
            out.extend(parse(&hk(&format!("toggleKeybinds.{name}"), ""), Action::Toggle(path)));
        }
        out.extend(parse(&hk("master.key", ""), Action::Master));
    }
    out.extend(parse(&hk("hotkeys.pause", "F7"), Action::Pause));
    out.extend(parse(&hk("hotkeys.panic", "F12"), Action::Panic));
    out
}

fn run_action(a: Action, down: bool) {
    let st = sh();
    let set = st.settings.read().unwrap().clone();
    match a {
        Action::Main => {
            let master_set = !s(&set, "master.key", "").is_empty();
            if master_set && !st.master_armed.load(SeqCst) {
                return;
            }
            if s(&set, "hotkeyMode", "toggle") == "hold" {
                if down {
                    if !st.clicking.load(SeqCst) {
                        engine::start();
                    }
                } else if st.clicking.load(SeqCst) {
                    engine::stop("Released");
                }
            } else if down {
                engine::toggle(true);
            }
        }
        Action::Master => {
            let hold = s(&set, "master.mode", "toggle") == "hold";
            let armed = if hold { down } else if down { !st.master_armed.load(SeqCst) } else { return };
            st.master_armed.store(armed, SeqCst);
            if !armed && st.clicking.load(SeqCst) {
                engine::stop("Master switch off");
            }
            st.emit("master-state", json!({ "armed": armed }));
        }
        _ if !down => {}
        Action::Pause => engine::toggle_pause(),
        Action::Panic => engine::panic_stop(),
        Action::Macro(id) => macros::run(&id),
        Action::RecordClick(btn) => macros::record_click(btn),
        Action::RecordStop => {
            macros::stop_recording();
        }
        Action::Toggle(path) => {
            let cur = get_path(&set, path).clone();
            let next: Value = match path {
                "hotkeyMode" => json!(if cur == "hold" { "toggle" } else { "hold" }),
                "clickerType" => json!(if cur == "keyboard" { "mouse" } else { "keyboard" }),
                "dutyCycle" => {
                    let now = cur.as_f64().unwrap_or(0.);
                    if now > 0. {
                        st.set_setting("behavior.lastDutyCycle", json!(now));
                        json!(0)
                    } else {
                        json!(get_path(&set, "behavior.lastDutyCycle").as_f64().filter(|d| *d > 0.).unwrap_or(50.))
                    }
                }
                _ => json!(!b(&set, path, false)),
            };
            st.set_setting(path, next);
            invalidate();
        }
    }
}

fn on_input(input: Input, down: bool) {
    let st = sh();
    let mut guard = HS.lock().unwrap();
    let hs = guard.get_or_insert_with(|| HookState { ver: 0, bindings: vec![], mods: Mods::default(), held: HashSet::new() });
    if let Input::K(k) = input {
        match k {
            Key::ControlLeft | Key::ControlRight => hs.mods.ctrl = down,
            Key::ShiftLeft | Key::ShiftRight => hs.mods.shift = down,
            Key::Alt | Key::AltGr => hs.mods.alt = down,
            Key::MetaLeft | Key::MetaRight => hs.mods.meta = down,
            _ => {}
        }
    }
    if st.capture.load(SeqCst) {
        hs.held.clear();
        return;
    }
    let ver = BINDINGS_VER.load(SeqCst) ^ (st.settings_ver.load(SeqCst) << 20);
    if hs.ver != ver {
        hs.ver = ver;
        hs.bindings = build();
    }
    // Stop on Alt+Tab (task switcher)
    if down && input == Input::K(Key::Tab) && hs.mods.alt && st.clicking.load(SeqCst) && st.setting("behavior.stopOnAltTab").as_bool().unwrap_or(true) {
        std::thread::spawn(|| engine::stop("Alt+Tab"));
    }
    if down {
        if !hs.held.insert(input) {
            return; // key auto-repeat
        }
    } else {
        hs.held.remove(&input);
    }
    let strict = st.setting("behavior.strictHotkeyModifiers").as_bool().unwrap_or(false);
    let m = &hs.mods;
    let hits: Vec<Action> = hs
        .bindings
        .iter()
        .filter(|bd| bd.input == input)
        .filter(|bd| {
            if !down {
                return true; // releases always reach hold bindings
            }
            if strict {
                bd.ctrl == m.ctrl && bd.shift == m.shift && bd.alt == m.alt && bd.meta == m.meta
            } else {
                (!bd.ctrl || m.ctrl) && (!bd.shift || m.shift) && (!bd.alt || m.alt) && (!bd.meta || m.meta)
                    // a plain F6 binding must not fire on Shift+F6 when Shift+F6 is bound to something else
                    && !(m.shift && !bd.shift && hs.bindings.iter().any(|o| o.input == input && o.shift))
            }
        })
        .map(|bd| bd.action.clone())
        .collect();
    drop(guard);
    for a in hits {
        std::thread::spawn(move || run_action(a, down));
    }
}

pub fn start() {
    std::thread::Builder::new()
        .name("input-hook".into())
        .spawn(|| {
            sh().hook_ok.store(true, SeqCst);
            let res = rdev::listen(|ev| match ev.event_type {
                EventType::KeyPress(k) => on_input(Input::K(k), true),
                EventType::KeyRelease(k) => on_input(Input::K(k), false),
                EventType::ButtonPress(rdev::Button::Middle) => on_input(Input::Mouse(3), true),
                EventType::ButtonRelease(rdev::Button::Middle) => on_input(Input::Mouse(3), false),
                EventType::ButtonPress(rdev::Button::Unknown(n)) => on_input(Input::Mouse(3 + n), true),
                EventType::ButtonRelease(rdev::Button::Unknown(n)) => on_input(Input::Mouse(3 + n), false),
                _ => {}
            });
            if let Err(e) = res {
                sh().hook_ok.store(false, SeqCst);
                sh().log(format!("input hook failed: {e:?}"));
                sh().emit("hotkey-status", json!({ "failed": ["hook"] }));
            }
        })
        .ok();
}
