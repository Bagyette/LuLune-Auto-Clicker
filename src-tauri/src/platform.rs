//! OS-specific helpers. Everything here works in physical pixels.
#[allow(unused_imports)]
use serde_json::{json, Value};

#[cfg(windows)]
mod win {
    pub use windows_sys::Win32::Foundation::*;
    pub use windows_sys::Win32::Graphics::Gdi::*;
    pub use windows_sys::Win32::Media::*;
    pub use windows_sys::Win32::Security::*;
    pub use windows_sys::Win32::System::Threading::*;
    pub use windows_sys::Win32::UI::Shell::*;
    pub use windows_sys::Win32::UI::WindowsAndMessaging::*;
}

pub fn cursor_pos() -> Option<(i32, i32)> {
    #[cfg(windows)]
    unsafe {
        let mut p = win::POINT { x: 0, y: 0 };
        if win::GetCursorPos(&mut p) != 0 {
            return Some((p.x, p.y));
        }
        None
    }
    #[cfg(not(windows))]
    {
        use enigo::{Enigo, Mouse, Settings};
        Enigo::new(&Settings::default()).ok()?.location().ok()
    }
}

/// Move the cursor (physical pixels). Windows uses SetCursorPos, which handles every monitor.
pub fn move_cursor(enigo: &mut enigo::Enigo, x: i32, y: i32) {
    #[cfg(windows)]
    unsafe {
        let _ = enigo;
        win::SetCursorPos(x, y);
    }
    #[cfg(not(windows))]
    {
        use enigo::{Coordinate, Mouse};
        let _ = enigo.move_mouse(x, y, Coordinate::Abs);
    }
}

pub fn pixel_at(x: i32, y: i32) -> Option<(u8, u8, u8)> {
    #[cfg(windows)]
    unsafe {
        let dc = win::GetDC(std::ptr::null_mut());
        if dc.is_null() {
            return None;
        }
        let c = win::GetPixel(dc, x, y);
        win::ReleaseDC(std::ptr::null_mut(), dc);
        if c == 0xFFFF_FFFF {
            return None;
        }
        Some(((c & 0xFF) as u8, ((c >> 8) & 0xFF) as u8, ((c >> 16) & 0xFF) as u8))
    }
    #[cfg(not(windows))]
    {
        let _ = (x, y);
        None
    }
}

/// 1 ms timer resolution while clicking (Windows ticks every 15.6 ms otherwise).
pub fn timer_period(on: bool) {
    #[cfg(windows)]
    unsafe {
        if on {
            win::timeBeginPeriod(1);
        } else {
            win::timeEndPeriod(1);
        }
    }
    #[cfg(not(windows))]
    let _ = on;
}

pub struct Foreground {
    pub name: String,
    pub pid: u32,
    pub elevated: bool,
}

#[cfg(windows)]
fn exe_name_of(pid: u32) -> (String, bool) {
    unsafe {
        let h = win::OpenProcess(win::PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() {
            return (String::new(), false);
        }
        let mut buf = [0u16; 520];
        let mut len = buf.len() as u32;
        let mut name = String::new();
        if win::QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut len) != 0 {
            let path = String::from_utf16_lossy(&buf[..len as usize]);
            name = std::path::Path::new(&path)
                .file_stem()
                .map(|s| s.to_string_lossy().to_lowercase())
                .unwrap_or_default();
        }
        // a medium-integrity process can't read the token of an elevated one
        let mut tok: win::HANDLE = std::ptr::null_mut();
        let elevated = if win::OpenProcessToken(h, win::TOKEN_QUERY, &mut tok) != 0 {
            let mut e = win::TOKEN_ELEVATION { TokenIsElevated: 0 };
            let mut ret = 0u32;
            let ok = win::GetTokenInformation(
                tok,
                win::TokenElevation,
                &mut e as *mut _ as *mut _,
                std::mem::size_of::<win::TOKEN_ELEVATION>() as u32,
                &mut ret,
            );
            win::CloseHandle(tok);
            ok != 0 && e.TokenIsElevated != 0
        } else {
            true
        };
        win::CloseHandle(h);
        (name, elevated)
    }
}

pub fn foreground() -> Foreground {
    #[cfg(windows)]
    unsafe {
        let hwnd = win::GetForegroundWindow();
        let mut pid = 0u32;
        win::GetWindowThreadProcessId(hwnd, &mut pid);
        let (name, elevated) = exe_name_of(pid);
        Foreground { name, pid, elevated }
    }
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("osascript")
            .args(["-e", "tell application \"System Events\" to get name of first application process whose frontmost is true"])
            .output();
        let name = out.map(|o| String::from_utf8_lossy(&o.stdout).trim().to_lowercase()).unwrap_or_default();
        Foreground { name, pid: 0, elevated: false }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let id = std::process::Command::new("xdotool").arg("getactivewindow").output();
        let mut name = String::new();
        let mut pid = 0;
        if let Ok(o) = id {
            let wid = String::from_utf8_lossy(&o.stdout).trim().to_string();
            if let Ok(p) = std::process::Command::new("xdotool").args(["getwindowpid", &wid]).output() {
                pid = String::from_utf8_lossy(&p.stdout).trim().parse().unwrap_or(0);
                if let Ok(c) = std::fs::read_to_string(format!("/proc/{pid}/comm")) {
                    name = c.trim().to_lowercase();
                }
            }
        }
        Foreground { name, pid, elevated: false }
    }
}

pub fn is_admin() -> bool {
    #[cfg(windows)]
    unsafe {
        win::IsUserAnAdmin() != 0
    }
    #[cfg(not(windows))]
    false
}

/// Restart elevated (UAC prompt). Returns false if the user refused.
pub fn relaunch_as_admin(args: &str) -> bool {
    #[cfg(windows)]
    unsafe {
        let exe = match std::env::current_exe() {
            Ok(p) => p,
            Err(_) => return false,
        };
        let w = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
        let verb = w("runas");
        let file = w(&exe.to_string_lossy());
        let params = w(args);
        let r = win::ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            params.as_ptr(),
            std::ptr::null(),
            win::SW_SHOWNORMAL,
        );
        r as isize > 32
    }
    #[cfg(not(windows))]
    {
        let _ = args;
        false
    }
}

/// Visible top-level windows with their process, for the process list.
pub fn list_windows() -> Vec<Value> {
    #[cfg(windows)]
    unsafe {
        use std::collections::HashSet;
        struct Ctx {
            out: Vec<Value>,
            seen: HashSet<(String, String)>,
        }
        unsafe extern "system" fn cb(hwnd: win::HWND, lp: win::LPARAM) -> windows_sys::core::BOOL {
            let ctx = &mut *(lp as *mut Ctx);
            if win::IsWindowVisible(hwnd) == 0 || !win::GetWindow(hwnd, win::GW_OWNER).is_null() {
                return 1;
            }
            let mut buf = [0u16; 256];
            let n = win::GetWindowTextW(hwnd, buf.as_mut_ptr(), 256);
            if n <= 0 {
                return 1;
            }
            let title = String::from_utf16_lossy(&buf[..n as usize]);
            let mut pid = 0u32;
            win::GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == std::process::id() {
                return 1;
            }
            let (name, _) = exe_name_of(pid);
            if name.is_empty() || name == "explorer" && title == "Program Manager" {
                return 1;
            }
            if ctx.seen.insert((name.clone(), title.clone())) {
                ctx.out.push(serde_json::json!({ "name": name, "title": title, "pid": pid }));
            }
            1
        }
        let mut ctx = Ctx { out: vec![], seen: HashSet::new() };
        win::EnumWindows(Some(cb), &mut ctx as *mut Ctx as win::LPARAM);
        let mut out = ctx.out;
        out.sort_by_key(|v| v["title"].as_str().unwrap_or("").to_lowercase());
        out
    }
    #[cfg(not(windows))]
    {
        // ps gives every user process; keep the ones that look like apps
        let o = std::process::Command::new("ps").args(["-x", "-o", "comm="]).output();
        let mut names: Vec<String> = o
            .map(|o| {
                String::from_utf8_lossy(&o.stdout)
                    .lines()
                    .map(|l| l.rsplit('/').next().unwrap_or(l).trim().to_lowercase())
                    .filter(|n| !n.is_empty())
                    .collect()
            })
            .unwrap_or_default();
        names.sort();
        names.dedup();
        names.into_iter().map(|n| json!({ "name": n, "title": n, "pid": 0 })).collect()
    }
}

/// Font families installed on this machine.
pub fn list_fonts() -> Vec<String> {
    let mut out: Vec<String> = vec![];
    #[cfg(windows)]
    {
        use winreg::enums::*;
        for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
            if let Ok(k) = winreg::RegKey::predef(root).open_subkey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts") {
                for (name, _) in k.enum_values().flatten() {
                    let n = name.split(" (").next().unwrap_or(&name);
                    let n = n.split(" & ").next().unwrap_or(n);
                    let base = n
                        .trim_end_matches(" Bold Italic")
                        .trim_end_matches(" Bold")
                        .trim_end_matches(" Italic")
                        .trim_end_matches(" Light")
                        .trim_end_matches(" Semibold")
                        .trim_end_matches(" SemiBold")
                        .trim_end_matches(" Black")
                        .trim_end_matches(" Regular")
                        .trim();
                    if !base.is_empty() {
                        out.push(base.to_string());
                    }
                }
            }
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    if let Ok(o) = std::process::Command::new("fc-list").args([":", "family"]).output() {
        for l in String::from_utf8_lossy(&o.stdout).lines() {
            if let Some(f) = l.split(',').next() {
                out.push(f.trim().to_string());
            }
        }
    }
    #[cfg(target_os = "macos")]
    for dir in ["/System/Library/Fonts", "/Library/Fonts"] {
        if let Ok(rd) = std::fs::read_dir(dir) {
            for e in rd.flatten() {
                if let Some(stem) = e.path().file_stem() {
                    out.push(stem.to_string_lossy().replace('-', " "));
                }
            }
        }
    }
    out.sort_by_key(|s| s.to_lowercase());
    out.dedup();
    out
}

/// Why clicks or global hotkeys can't work here (shown in the UI), or "".
pub fn platform_warning(hook_ok: bool) -> &'static str {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let wayland = std::env::var("XDG_SESSION_TYPE").map(|v| v.to_lowercase().contains("wayland")).unwrap_or(false);
        if wayland && std::env::var("DISPLAY").is_err() {
            return "wayland";
        }
        if wayland {
            return "xwayland";
        }
    }
    #[cfg(target_os = "macos")]
    if !hook_ok {
        return "mac-accessibility";
    }
    let _ = hook_ok;
    ""
}

pub fn platform_name() -> &'static str {
    if cfg!(windows) {
        "win32"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    }
}
