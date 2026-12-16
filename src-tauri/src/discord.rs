//! Optional Discord Rich Presence (needs a Discord application id in the settings).
use crate::state::{b, s, sh};
use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use std::sync::atomic::Ordering::SeqCst;
use std::sync::Mutex;

struct Rpc {
    id: String,
    client: DiscordIpcClient,
}
static RPC: Mutex<Option<Rpc>> = Mutex::new(None);

pub fn sync() {
    std::thread::spawn(|| {
        let st = sh();
        let set = st.settings.read().unwrap().clone();
        let id = s(&set, "discordRpc.clientId", "").trim().to_string();
        let mut g = RPC.lock().unwrap();
        if !b(&set, "discordRpc.enabled", false) || id.is_empty() {
            if let Some(mut r) = g.take() {
                let _ = r.client.close();
            }
            return;
        }
        if g.as_ref().map(|r| r.id != id).unwrap_or(true) {
            if let Some(mut r) = g.take() {
                let _ = r.client.close();
            }
            let mut client = DiscordIpcClient::new(&id);
            if client.connect().is_err() {
                return;
            }
            *g = Some(Rpc { id, client });
        }
        let Some(r) = g.as_mut() else { return };
        let clicking = st.clicking.load(SeqCst);
        let paused = st.paused.load(SeqCst);
        let details = match (clicking, paused) {
            (true, false) => format!("Clicking · {} CPS", set["cps"]),
            (true, true) => "Paused".to_string(),
            _ => "Idle".to_string(),
        };
        let key = s(&set, "discordRpc.largeImageKey", "logo");
        let start = st.session.lock().unwrap().start_epoch_ms as i64 / 1000;
        let mut act = activity::Activity::new()
            .details(&details)
            .state("LuLune AutoClicker")
            .assets(activity::Assets::new().large_image(&key).large_text("LuLune AutoClicker"));
        if clicking && start > 0 {
            act = act.timestamps(activity::Timestamps::new().start(start));
        }
        if r.client.set_activity(act).is_err() {
            *g = None;
        }
    });
}

pub fn shutdown() {
    if let Some(mut r) = RPC.lock().unwrap().take() {
        let _ = r.client.close();
    }
}
