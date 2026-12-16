//! Click engine: port of clickLoop / doClick / checkSafetyStops from the Electron main.js.
use crate::platform;
use crate::state::{b, f, get_path, now_ms, s, sh, today, Rect};
use enigo::{Button, Direction, Enigo, Keyboard, Mouse, Settings as EnigoSettings};
use serde_json::{json, Value};
use std::sync::atomic::Ordering::SeqCst;
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone)]
struct Point {
    x: i32,
    y: i32,
    radius: i32,
    clicks: u32,
}
#[derive(Clone)]
struct Zone {
    r: Rect,
    name: String,
    start: bool,
}

/// Settings the loop needs, parsed once per settings change instead of on every click.
#[derive(Clone)]
struct Cfg {
    cps: f64,
    rate_unit: String,
    interval_mode: bool,
    interval_ms: f64,
    keyboard: bool,
    key: String,
    button: Button,
    double: bool,
    duty: f64,
    rand_on: bool,
    rand_pct: f64,
    lim_on: bool,
    lim_click: bool,
    lim_clicks: u64,
    lim_secs: f64,
    cap: f64,
    ramp: Option<(f64, f64, f64)>,
    burst: Option<(u32, u64)>,
    pixel: Option<(i32, i32, i32, i32)>,
    failsafe: Option<f64>,
    timer_min: Option<f64>,
    goal_session: u64,
    corner: Option<[i32; 4]>,
    edge: Option<[i32; 4]>,
    zones: Vec<Zone>,
    points: Vec<Point>,
    stop_complete: bool,
    proc_on: bool,
    proc_white: bool,
    proc_sel: Vec<String>,
    jitter: Option<i32>,
    admin_notice: bool,
    click_sound: bool,
    click_sound_fast: bool,
}

fn sizes(v: &Value, path: &str, d: i32) -> [i32; 4] {
    let mut out = [d; 4];
    if let Some(a) = get_path(v, path).as_array() {
        for (i, x) in a.iter().take(4).enumerate() {
            out[i] = x.as_f64().unwrap_or(d as f64) as i32;
        }
    }
    out
}

impl Cfg {
    fn parse(v: &Value) -> Cfg {
        let btn = match s(v, "mouseButton", "left").to_lowercase().as_str() {
            "right" => Button::Right,
            "middle" => Button::Middle,
            _ => Button::Left,
        };
        let zones = get_path(v, "stopZones.customZones.zones")
            .as_array()
            .map(|a| {
                a.iter()
                    .map(|z| Zone {
                        r: Rect { x: f(z, "x", 0.) as i32, y: f(z, "y", 0.) as i32, w: f(z, "w", 0.) as i32, h: f(z, "h", 0.) as i32 },
                        name: s(z, "name", "Custom zone"),
                        start: s(z, "action", "stop") == "start",
                    })
                    .collect()
            })
            .unwrap_or_default();
        let points = get_path(v, "clickPoints.points")
            .as_array()
            .map(|a| {
                a.iter()
                    .map(|p| Point {
                        x: f(p, "x", 0.) as i32,
                        y: f(p, "y", 0.) as i32,
                        radius: f(p, "radius", 0.) as i32,
                        clicks: f(p, "clicks", 1.).max(1.) as u32,
                    })
                    .collect()
            })
            .unwrap_or_default();
        let ext = b(v, "behavior.extendedClickSpeedLimit", false);
        Cfg {
            cps: f(v, "cps", 60.),
            rate_unit: s(v, "rateUnit", "second"),
            interval_mode: s(v, "rateMode", "rate") == "interval",
            interval_ms: f(v, "intervalMs", 17.),
            keyboard: s(v, "clickerType", "mouse") == "keyboard",
            key: s(v, "keyboardKey", "space"),
            button: btn,
            double: b(v, "doubleClick", false),
            duty: f(v, "dutyCycle", 0.).clamp(0., 95.),
            rand_on: b(v, "speedRandomization.enabled", false),
            rand_pct: f(v, "speedRandomization.percent", 0.),
            lim_on: b(v, "limits.enabled", false),
            lim_click: s(v, "limits.mode", "click") == "click",
            lim_clicks: f(v, "limits.clicks", 1000.) as u64,
            lim_secs: f(v, "limits.timeSeconds", 60.),
            cap: if ext { 1000. } else { 500. },
            ramp: b(v, "cpsProfile.enabled", false).then(|| {
                (f(v, "cpsProfile.fromCps", 10.), f(v, "cpsProfile.toCps", 60.), f(v, "cpsProfile.rampSeconds", 30.).max(0.1))
            }),
            burst: b(v, "burst.enabled", false)
                .then(|| (f(v, "burst.clicks", 5.).clamp(1., 500.) as u32, f(v, "burst.pauseMs", 200.).max(0.) as u64)),
            pixel: b(v, "pixelClick.enabled", false).then(|| {
                (f(v, "pixelClick.r", 255.) as i32, f(v, "pixelClick.g", 255.) as i32, f(v, "pixelClick.b", 255.) as i32, f(v, "pixelClick.tolerance", 30.) as i32)
            }),
            failsafe: b(v, "failsafe.enabled", false).then(|| f(v, "failsafe.idleSeconds", 10.).max(1.)),
            timer_min: b(v, "sessionTimer.enabled", false).then(|| f(v, "sessionTimer.minutes", 30.).max(0.01)),
            goal_session: if b(v, "goals.enabled", false) { f(v, "goals.sessionClicks", 0.) as u64 } else { 0 },
            corner: b(v, "stopZones.cornerStop.enabled", true).then(|| sizes(v, "stopZones.cornerStop.sizes", 50)),
            edge: b(v, "stopZones.edgeStop.enabled", false).then(|| sizes(v, "stopZones.edgeStop.sizes", 40)),
            zones: if b(v, "stopZones.customZones.enabled", false) { zones } else { vec![] },
            points: if b(v, "clickPoints.enabled", false) { points } else { vec![] },
            stop_complete: b(v, "clickPoints.stopWhenComplete", false),
            proc_on: b(v, "processList.enabled", false),
            proc_white: s(v, "processList.mode", "whitelist") != "blacklist",
            proc_sel: get_path(v, "processList.selected")
                .as_array()
                .map(|a| a.iter().filter_map(|x| x.as_str()).map(|x| x.trim().to_lowercase().trim_end_matches(".exe").to_string()).filter(|x| !x.is_empty()).collect())
                .unwrap_or_default(),
            jitter: b(v, "antiDetect.enabled", false).then(|| f(v, "antiDetect.jitterPx", 2.) as i32),
            admin_notice: b(v, "notices.adminWindow", true),
            click_sound: !b(v, "sounds.muted", false) && b(v, "sounds.click.enabled", false),
            click_sound_fast: b(v, "sounds.click.allowFast", false),
        }
    }

    fn effective_cps(&self, elapsed: f64) -> f64 {
        let mut per = self.cps;
        if let Some((from, to, secs)) = self.ramp {
            let t = (elapsed / secs).clamp(0., 1.);
            per = from + (to - from) * t;
        }
        per = match self.rate_unit.as_str() {
            "minute" => per / 60.,
            "hour" => per / 3600.,
            "day" => per / 86400.,
            _ => per,
        };
        per.clamp(0.001, self.cap)
    }
    fn interval_ms(&self, elapsed: f64) -> f64 {
        if self.interval_mode && self.interval_ms >= 1. {
            return self.interval_ms;
        }
        1000. / self.effective_cps(elapsed)
    }
}

fn randomized(c: &Cfg, base: f64) -> f64 {
    let mut r = base;
    if c.rand_on {
        let pct = c.rand_pct / 100.;
        r = (base + base * pct * (fastrand::f64() * 2. - 1.)).max(1.);
    }
    if c.jitter.is_some() {
        r = (r + fastrand::f64() * 8. - 2.).max(1.);
    }
    r
}

fn safety_stop(c: &Cfg, x: i32, y: i32, b: Rect) -> Option<String> {
    if let Some([tl, tr, bl, br]) = c.corner {
        if x <= b.x + tl && y <= b.y + tl {
            return Some("Top-left corner".into());
        }
        if x >= b.x + b.w - tr && y <= b.y + tr {
            return Some("Top-right corner".into());
        }
        if x <= b.x + bl && y >= b.y + b.h - bl {
            return Some("Bottom-left corner".into());
        }
        if x >= b.x + b.w - br && y >= b.y + b.h - br {
            return Some("Bottom-right corner".into());
        }
    }
    if let Some([top, right, bottom, left]) = c.edge {
        if y <= b.y + top {
            return Some("Top edge".into());
        }
        if x >= b.x + b.w - right {
            return Some("Right edge".into());
        }
        if y >= b.y + b.h - bottom {
            return Some("Bottom edge".into());
        }
        if x <= b.x + left {
            return Some("Left edge".into());
        }
    }
    for z in &c.zones {
        if x >= z.r.x && y >= z.r.y && x <= z.r.x + z.r.w && y <= z.r.y + z.r.h {
            return if z.start { None } else { Some(z.name.clone()) };
        }
    }
    None
}

fn monitor_for(x: i32, y: i32) -> Rect {
    let mons = sh().monitors.lock().unwrap();
    mons.iter().find(|m| m.contains(x, y)).or(mons.first()).copied().unwrap_or(Rect { x: 0, y: 0, w: 1920, h: 1080 })
}

fn proc_allows(c: &Cfg, name: &str) -> bool {
    if c.proc_white {
        if c.proc_sel.is_empty() {
            return false;
        }
        c.proc_sel.iter().any(|s| name.contains(s.as_str()) || (!name.is_empty() && s.contains(name)))
    } else {
        c.proc_sel.is_empty() || !c.proc_sel.iter().any(|s| name.contains(s.as_str()) || (!name.is_empty() && s.contains(name)))
    }
}

pub fn enigo_key(raw: &str) -> Option<enigo::Key> {
    use enigo::Key as K;
    let l = raw.trim().to_lowercase();
    Some(match l.as_str() {
        "" => return None,
        " " | "space" | "spacebar" => K::Space,
        "enter" | "return" => K::Return,
        "escape" | "esc" => K::Escape,
        "tab" => K::Tab,
        "backspace" => K::Backspace,
        "delete" | "del" => K::Delete,
        "up" | "arrowup" => K::UpArrow,
        "down" | "arrowdown" => K::DownArrow,
        "left" | "arrowleft" => K::LeftArrow,
        "right" | "arrowright" => K::RightArrow,
        "control" | "ctrl" => K::Control,
        "alt" => K::Alt,
        "shift" => K::Shift,
        "meta" | "cmd" | "command" | "super" => K::Meta,
        "home" => K::Home,
        "end" => K::End,
        "pageup" => K::PageUp,
        "pagedown" => K::PageDown,
        "capslock" => K::CapsLock,
        #[cfg(not(target_os = "macos"))]
        "insert" => K::Insert,
        "f1" => K::F1, "f2" => K::F2, "f3" => K::F3, "f4" => K::F4, "f5" => K::F5, "f6" => K::F6,
        "f7" => K::F7, "f8" => K::F8, "f9" => K::F9, "f10" => K::F10, "f11" => K::F11, "f12" => K::F12,
        _ => {
            let mut ch = l.chars();
            match (ch.next(), ch.next()) {
                (Some(c), None) => K::Unicode(c),
                _ => return None,
            }
        }
    })
}

fn press(enigo: &mut Enigo, c: &Cfg, interval: f64) {
    let hold = if c.duty > 0. { (interval * c.duty / 100.).min(2000.) } else { 0. };
    let times = if c.double { 2 } else { 1 };
    for _ in 0..times {
        if hold >= 1. {
            let _ = enigo.button(c.button, Direction::Press);
            thread::sleep(Duration::from_secs_f64(if c.double { hold / 2. } else { hold } / 1000.));
            let _ = enigo.button(c.button, Direction::Release);
        } else {
            let _ = enigo.button(c.button, Direction::Click);
        }
    }
}

fn cursor_over_own_window() -> bool {
    let st = sh();
    if !st.win_visible.load(SeqCst) || st.view.lock().unwrap().as_str() == "cpstest" {
        return false;
    }
    match (*st.win_rect.lock().unwrap(), platform::cursor_pos()) {
        (Some(r), Some((x, y))) => r.contains(x, y),
        _ => false,
    }
}

/// One click (or key press / click point). Returns Some(reason) to stop.
fn do_click(enigo: &mut Enigo, c: &Cfg, interval: f64, last_sound: &mut Instant) -> Option<String> {
    let st = sh();
    if c.keyboard {
        if let Some(k) = enigo_key(&c.key) {
            let _ = enigo.key(k, Direction::Click);
        }
    } else if !c.points.is_empty() {
        let idx = {
            let mut ses = st.session.lock().unwrap();
            let i = ses.point_index;
            ses.point_index += 1;
            i
        };
        let p = &c.points[idx % c.points.len()];
        let jitter = |r: i32| if r > 0 { fastrand::i32(-r..=r) } else { 0 };
        platform::move_cursor(enigo, p.x + jitter(p.radius), p.y + jitter(p.radius));
        for _ in 0..p.clicks {
            press(enigo, c, interval);
        }
        if c.stop_complete && idx + 1 >= c.points.len() {
            count_click();
            return Some("Click points complete".into());
        }
    } else {
        if cursor_over_own_window() {
            return None;
        }
        if let Some(j) = c.jitter {
            if j > 0 {
                if let Some((x, y)) = platform::cursor_pos() {
                    let (dx, dy) = (fastrand::i32(-j..=j), fastrand::i32(-j..=j));
                    if dx != 0 || dy != 0 {
                        platform::move_cursor(enigo, x + dx, y + dy);
                    }
                }
            }
        }
        press(enigo, c, interval);
    }
    count_click();
    if c.click_sound && (c.click_sound_fast || last_sound.elapsed() >= Duration::from_millis(100)) {
        *last_sound = Instant::now();
        st.emit("click-sound", Value::Null);
    }
    None
}

fn count_click() {
    let st = sh();
    st.session_clicks.fetch_add(1, SeqCst);
    let now = Instant::now();
    {
        let mut ses = st.session.lock().unwrap();
        ses.timestamps.push_back(now);
        while ses.timestamps.front().is_some_and(|t| now.duration_since(*t) > Duration::from_secs(60)) {
            ses.timestamps.pop_front();
        }
    }
    let mut stv = st.stats.lock().unwrap();
    let total = stv["totalClicks"].as_u64().unwrap_or(0) + 1;
    stv["totalClicks"] = json!(total);
    bump_daily(&mut stv);
}

fn bump_daily(stv: &mut Value) {
    let day = today();
    if !stv["dailyClicks"].is_array() {
        stv["dailyClicks"] = json!([]);
    }
    let arr = stv["dailyClicks"].as_array_mut().unwrap();
    let today_clicks = match arr.iter_mut().find(|d| d["day"] == day) {
        Some(e) => {
            let n = e["clicks"].as_u64().unwrap_or(0) + 1;
            e["clicks"] = json!(n);
            n
        }
        None => {
            arr.push(json!({ "day": day, "clicks": 1 }));
            1
        }
    };
    if arr.len() > 60 {
        let cut = arr.len() - 60;
        arr.drain(0..cut);
    }
    // daily goal notification (once a day)
    let st = sh();
    let set = st.settings.read().unwrap();
    let target = if b(&set, "goals.enabled", false) { f(&set, "goals.dailyClicks", 0.) as u64 } else { 0 };
    drop(set);
    if target > 0 && today_clicks >= target && stv["dailyGoalNotifiedDay"] != day {
        stv["dailyGoalNotifiedDay"] = json!(day);
        st.emit("goal-reached", json!({ "type": "daily", "clicks": today_clicks, "target": target }));
    }
}

fn session_limits(c: &Cfg) -> Option<String> {
    let st = sh();
    let elapsed = st.session.lock().unwrap().start.map(|t| t.elapsed().as_secs_f64()).unwrap_or(0.);
    let clicks = st.session_clicks.load(SeqCst);
    if let Some(m) = c.timer_min {
        if elapsed >= m * 60. {
            return Some("Session timer".into());
        }
    }
    if c.lim_on {
        if c.lim_click && clicks >= c.lim_clicks {
            return Some("Click limit reached".into());
        }
        if !c.lim_click && elapsed >= c.lim_secs {
            return Some("Time limit reached".into());
        }
    }
    if c.goal_session > 0 && clicks >= c.goal_session {
        return Some("Session goal reached".into());
    }
    None
}

fn precise_wait(until: Instant, gen: u64) {
    let st = sh();
    loop {
        let now = Instant::now();
        if now >= until || !st.running(gen) || st.paused.load(SeqCst) {
            return;
        }
        let rem = until - now;
        if rem > Duration::from_micros(2500) {
            thread::sleep(rem - Duration::from_micros(1500));
        } else {
            thread::yield_now();
        }
    }
}

fn click_loop(gen: u64) {
    let st = sh();
    platform::timer_period(true);
    let mut enigo = match Enigo::new(&EnigoSettings::default()) {
        Ok(e) => e,
        Err(e) => {
            st.log(format!("click engine unavailable: {e}"));
            stop("Click engine unavailable");
            platform::timer_period(false);
            return;
        }
    };
    let mut ver = u64::MAX;
    let mut c = Cfg::parse(&st.settings.read().unwrap());
    let mut next = Instant::now();
    let mut last_stats = Instant::now() - Duration::from_secs(1);
    let mut last_proc = Instant::now() - Duration::from_secs(1);
    let mut last_sound = Instant::now() - Duration::from_secs(1);
    let mut idle_pos = platform::cursor_pos();
    let mut idle_since = Instant::now();
    let mut admin_warned_pid = 0u32;

    while st.running(gen) {
        let v = st.settings_ver.load(SeqCst);
        if v != ver {
            ver = v;
            c = Cfg::parse(&st.settings.read().unwrap());
        }
        while st.running(gen) && st.paused.load(SeqCst) {
            thread::sleep(Duration::from_millis(40));
            maybe_stats(&mut last_stats, false);
            next = Instant::now();
        }
        if !st.running(gen) {
            break;
        }

        if let Some((x, y)) = platform::cursor_pos() {
            if let Some(r) = safety_stop(&c, x, y, monitor_for(x, y)) {
                stop(&r);
                break;
            }
            if let Some(idle) = c.failsafe {
                if idle_pos != Some((x, y)) {
                    idle_pos = Some((x, y));
                    idle_since = Instant::now();
                } else if idle_since.elapsed().as_secs_f64() >= idle {
                    stop("Failsafe");
                    break;
                }
            }
        }

        if (c.proc_on || (c.admin_notice && !st.is_admin && cfg!(windows))) && last_proc.elapsed() >= Duration::from_millis(400) {
            last_proc = Instant::now();
            let fg = platform::foreground();
            if c.proc_on && !proc_allows(&c, &fg.name) {
                stop(if c.proc_white { "App not in whitelist" } else { "App in blacklist" });
                break;
            }
            if c.admin_notice && !st.is_admin && fg.elevated && fg.pid != 0 && fg.pid != admin_warned_pid {
                admin_warned_pid = fg.pid;
                st.emit("admin-notice", json!({ "app": fg.name }));
            }
        }

        if let Some(r) = session_limits(&c) {
            stop(&r);
            break;
        }

        let elapsed = st.session.lock().unwrap().start.map(|t| t.elapsed().as_secs_f64()).unwrap_or(0.);
        if let Some((n, pause)) = c.burst {
            let interval = c.interval_ms(elapsed);
            let mut reason = None;
            for _ in 0..n {
                if !st.running(gen) || st.paused.load(SeqCst) {
                    break;
                }
                if pixel_ok(&c) {
                    reason = do_click(&mut enigo, &c, interval, &mut last_sound);
                }
                if reason.is_none() {
                    reason = session_limits(&c);
                }
                if reason.is_some() {
                    break;
                }
            }
            if let Some(r) = reason {
                stop(&r);
                break;
            }
            if pause > 0 {
                thread::sleep(Duration::from_millis(pause));
            }
            next = Instant::now();
        } else {
            let interval = randomized(&c, c.interval_ms(elapsed)).max(1.);
            let now = Instant::now();
            if now < next {
                precise_wait(next, gen);
                if !st.running(gen) || st.paused.load(SeqCst) {
                    continue;
                }
            }
            let click_at = Instant::now();
            if pixel_ok(&c) {
                if let Some(r) = do_click(&mut enigo, &c, interval, &mut last_sound) {
                    stop(&r);
                    break;
                }
            }
            if !st.running(gen) {
                break;
            }
            if let Some(r) = session_limits(&c) {
                stop(&r);
                break;
            }
            // schedule from the planned time (not "now") so slow clicks don't drift the rate
            next = click_at.max(next) + Duration::from_secs_f64(interval / 1000.);
            if Instant::now().saturating_duration_since(next) > Duration::from_millis(250) {
                next = Instant::now();
            }
        }
        maybe_stats(&mut last_stats, false);
    }
    platform::timer_period(false);
    maybe_stats(&mut last_stats, true);
}

fn pixel_ok(c: &Cfg) -> bool {
    let Some((r, g, bl, tol)) = c.pixel else { return true };
    let Some((x, y)) = platform::cursor_pos() else { return true };
    match platform::pixel_at(x, y) {
        Some((pr, pg, pb)) => (pr as i32 - r).abs() <= tol && (pg as i32 - g).abs() <= tol && (pb as i32 - bl).abs() <= tol,
        None => true,
    }
}

fn maybe_stats(last: &mut Instant, force: bool) {
    if force || last.elapsed() >= Duration::from_millis(250) {
        *last = Instant::now();
        let p = stats_payload();
        crate::overlay::indicator_update(&p);
        sh().emit("stats-update", p);
    }
}

pub fn live_cps_windows() -> (u64, Value) {
    let ses = sh().session.lock().unwrap();
    let now = Instant::now();
    let count = |secs: u64| ses.timestamps.iter().rev().take_while(|t| now.duration_since(**t) <= Duration::from_secs(secs)).count() as u64;
    let mut w = serde_json::Map::new();
    for secs in [1u64, 5, 10, 15, 30, 60] {
        w.insert(secs.to_string(), json!(((count(secs) as f64 / secs as f64) * 10.).round() / 10.));
    }
    (count(1), Value::Object(w))
}

pub fn stats_payload() -> Value {
    let st = sh();
    let (live, windows) = live_cps_windows();
    let clicking = st.clicking.load(SeqCst);
    let ses_ms = if clicking { st.session.lock().unwrap().start.map(|t| t.elapsed().as_millis() as u64).unwrap_or(0) } else { 0 };
    let stv = st.stats.lock().unwrap();
    let day = today();
    let today_clicks = stv["dailyClicks"].as_array().and_then(|a| a.iter().find(|d| d["day"] == day)).and_then(|d| d["clicks"].as_u64()).unwrap_or(0);
    let goals = st.setting("goals");
    json!({
        "totalClicks": stv["totalClicks"],
        "totalClickingTimeMs": stv["totalClickingTimeMs"].as_u64().unwrap_or(0) + ses_ms,
        "clickingSessions": stv["clickingSessions"],
        "sessionClicks": st.session_clicks.load(SeqCst),
        "clicking": clicking,
        "paused": st.paused.load(SeqCst),
        "lastStopReason": stv["lastStopReason"],
        "liveCps": live,
        "cpsWindows": windows,
        "dailyClicks": stv["dailyClicks"],
        "sessions": stv["sessions"],
        "todayClicks": today_clicks,
        "goals": goals,
    })
}

pub fn start() {
    let st = sh();
    if st.clicking.swap(true, SeqCst) {
        return;
    }
    st.paused.store(false, SeqCst);
    let gen = st.generation.fetch_add(1, SeqCst) + 1;
    st.session_clicks.store(0, SeqCst);
    {
        let mut ses = st.session.lock().unwrap();
        ses.start = Some(Instant::now());
        ses.start_epoch_ms = now_ms();
        ses.point_index = 0;
        ses.timestamps.clear();
    }
    {
        let mut stv = st.stats.lock().unwrap();
        stv["clickingSessions"] = json!(stv["clickingSessions"].as_u64().unwrap_or(0) + 1);
    }
    crate::refresh_monitors();
    let set = st.settings.read().unwrap().clone();
    st.log(format!(
        "start: cps={} unit={} mode={} btn={} type={}",
        f(&set, "cps", 60.),
        s(&set, "rateUnit", "second"),
        s(&set, "rateMode", "rate"),
        s(&set, "mouseButton", "left"),
        s(&set, "clickerType", "mouse")
    ));
    st.emit("click-state", json!({ "clicking": true, "paused": false }));
    crate::on_click_state();
    if b(&set, "appearance.autoHideOnClick", false) {
        crate::minimize_main();
    }
    thread::Builder::new().name("click-loop".into()).spawn(move || click_loop(gen)).ok();
}

pub fn stop(reason: &str) {
    let st = sh();
    let was_clicking = st.clicking.swap(false, SeqCst);
    let was_paused = st.paused.swap(false, SeqCst);
    if !was_clicking && !was_paused {
        return;
    }
    let clicks = st.session_clicks.load(SeqCst);
    st.log(format!("stop: {reason} ({clicks} clicks)"));
    let (dur, start_ms) = {
        let mut ses = st.session.lock().unwrap();
        ses.timestamps.clear();
        (ses.start.take().map(|t| t.elapsed().as_millis() as u64).unwrap_or(0), ses.start_epoch_ms)
    };
    {
        let mut stv = st.stats.lock().unwrap();
        stv["totalClickingTimeMs"] = json!(stv["totalClickingTimeMs"].as_u64().unwrap_or(0) + dur);
        stv["lastSessionClicks"] = json!(clicks);
        stv["lastStopReason"] = json!(reason);
        if !stv["sessions"].is_array() {
            stv["sessions"] = json!([]);
        }
        let arr = stv["sessions"].as_array_mut().unwrap();
        arr.push(json!({ "start": start_ms, "ms": dur, "clicks": clicks }));
        if arr.len() > 500 {
            let cut = arr.len() - 500;
            arr.drain(0..cut);
        }
    }
    st.save_stats();
    st.emit("click-state", json!({ "clicking": false, "paused": false, "reason": reason, "sessionClicks": clicks }));
    crate::on_click_state();
    st.emit("stats-update", stats_payload());
}

pub fn toggle(from_hotkey: bool) {
    let st = sh();
    if st.capture.load(SeqCst) {
        return;
    }
    if st.clicking.load(SeqCst) {
        stop(if from_hotkey { "Stopped from hotkey" } else { "Stopped manually" });
    } else {
        start();
    }
}

pub fn toggle_pause() {
    let st = sh();
    if st.capture.load(SeqCst) || !st.clicking.load(SeqCst) {
        return;
    }
    let p = !st.paused.load(SeqCst);
    st.paused.store(p, SeqCst);
    st.emit("click-state", json!({ "clicking": true, "paused": p, "reason": if p { "Paused" } else { "Resumed" } }));
    crate::on_click_state();
    st.emit("stats-update", stats_payload());
}

pub fn panic_stop() {
    let st = sh();
    if st.clicking.load(SeqCst) || st.paused.load(SeqCst) {
        stop("Panic");
    } else {
        st.emit("click-state", json!({ "clicking": false, "paused": false, "reason": "Panic" }));
        crate::overlay::indicator_hide();
    }
}
