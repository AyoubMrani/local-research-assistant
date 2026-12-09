//! Desktop shell: opens the glass window and manages the local engine (Python / FastAPI).
//!
//! Development (debug build, or PHD_ASSISTANT_ROOT set): the engine runs from the repository with
//! `uv run --project backend …` (models, data in the repository).
//!
//! Installed app: everything lives in %LOCALAPPDATA%\Research Assistant (PHD_HOME):
//!   runtime\  private Python + packages, installed by the bundled uv.exe on first launch
//!   models\, bin\, data\  downloaded / created by the in-app setup screen
//! The engine source ships with the app as the "engine" resource folder.
//!
//! The UI polls `engine_state` to show what is happening before the engine can answer.

use std::fs::{self, File};
use std::io::{BufRead, BufReader, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, RunEvent, State, WindowEvent};

const API_ADDR: &str = "127.0.0.1:47821";

#[derive(Clone, Serialize, Default)]
struct EngineState {
    /// checking | installing-runtime | starting | running | failed
    phase: String,
    detail: String,
    home: String,
    packaged: bool,
}

#[derive(Default)]
struct Shared {
    state: Arc<Mutex<EngineState>>,
    child: Mutex<Option<Child>>,
}

impl Shared {
    fn state_handle(&self) -> Arc<Mutex<EngineState>> {
        self.state.clone()
    }
}

type SharedState = Arc<Shared>;

fn set(shared: &Shared, phase: &str, detail: impl Into<String>) {
    if let Ok(mut s) = shared.state.lock() {
        s.phase = phase.to_string();
        s.detail = detail.into();
    }
}

fn engine_up() -> bool {
    let addr: SocketAddr = API_ADDR.parse().unwrap();
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

#[cfg(windows)]
fn no_window(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
}
#[cfg(not(windows))]
fn no_window(_: &mut Command) {}

/// Repository root (development only).
fn repo_root() -> PathBuf {
    if let Ok(p) = std::env::var("PHD_ASSISTANT_ROOT") {
        return PathBuf::from(p);
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").canonicalize().unwrap_or_else(|_| PathBuf::from("."))
}

fn app_home() -> PathBuf {
    if let Ok(p) = std::env::var("PHD_HOME") {
        return PathBuf::from(p); // lets you test a clean install in another folder
    }
    let base = std::env::var("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|_| PathBuf::from("."));
    base.join("Research Assistant")
}

struct Packaged {
    engine: PathBuf, // bundled engine source (resource folder)
    home: PathBuf,
}

fn packaged_paths(app: &tauri::AppHandle) -> Option<Packaged> {
    if cfg!(debug_assertions) || std::env::var("PHD_ASSISTANT_ROOT").is_ok() {
        return None;
    }
    let engine = app.path().resource_dir().ok()?.join("engine");
    if !engine.join("pyproject.toml").exists() {
        return None;
    }
    Some(Packaged { engine, home: app_home() })
}

/// Small stable fingerprint of uv.lock, so the runtime is re-synced only when dependencies change.
fn fingerprint(path: &Path) -> String {
    let bytes = fs::read(path).unwrap_or_default();
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

fn tail(path: &Path, lines: usize) -> String {
    let text = fs::read_to_string(path).unwrap_or_default();
    let all: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    all[all.len().saturating_sub(lines)..].join("\n")
}

/// uv's download cache folder (shared with other uv installs on this PC).
fn uv_cache_dir(uv: &Path) -> Option<PathBuf> {
    let mut cmd = Command::new(uv);
    cmd.args(["cache", "dir"]).stdout(Stdio::piped()).stderr(Stdio::null());
    no_window(&mut cmd);
    let out = cmd.output().ok()?;
    let p = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!p.is_empty()).then(|| PathBuf::from(p))
}

fn dir_size(p: &Path) -> u64 {
    let mut total = 0;
    let mut stack = vec![p.to_path_buf()];
    while let Some(d) = stack.pop() {
        if let Ok(entries) = fs::read_dir(&d) {
            for e in entries.flatten() {
                match e.file_type() {
                    Ok(t) if t.is_dir() => stack.push(e.path()),
                    Ok(_) => total += e.metadata().map(|m| m.len()).unwrap_or(0),
                    Err(_) => {}
                }
            }
        }
    }
    total
}

/// Install (or update) the private Python runtime with the bundled uv.exe.
fn install_runtime(shared: &Shared, p: &Packaged) -> Result<PathBuf, String> {
    let runtime = p.home.join("runtime");
    let venv = runtime.join("venv");
    let python = venv.join("Scripts").join("python.exe");
    let marker = runtime.join(".synced");
    let wanted = fingerprint(&p.engine.join("uv.lock"));
    if python.exists() && fs::read_to_string(&marker).map(|m| m.trim() == wanted).unwrap_or(false) {
        return Ok(python);
    }
    set(shared, "installing-runtime", "Preparing the AI runtime (first launch only)…");
    fs::create_dir_all(&runtime).map_err(|e| e.to_string())?;
    let log_path = p.home.join("logs").join("runtime-install.log");
    let _ = fs::create_dir_all(log_path.parent().unwrap());
    let mut log = File::create(&log_path).ok();

    let mut cmd = Command::new(p.engine.join("uv.exe"));
    cmd.args(["sync", "--frozen", "--python", "3.11", "--project"])
        .arg(&p.engine)
        // uv's standard cache and managed-Python folders are shared on purpose: packages already
        // downloaded on this PC (e.g. PyTorch, ~3 GB) are hard-linked instead of downloaded again.
        .env("UV_PROJECT_ENVIRONMENT", &venv)
        .env("UV_PYTHON_PREFERENCE", "only-managed")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    no_window(&mut cmd);

    // Live progress: uv prints little when it isn't attached to a terminal, so a watcher thread measures
    // how much has been downloaded into uv's cache and how long it has been running.
    let cache = uv_cache_dir(&p.engine.join("uv.exe"));
    let baseline = cache.as_deref().map(dir_size).unwrap_or(0);
    let last_line = Arc::new(Mutex::new(String::from("Resolving packages")));
    let done = Arc::new(AtomicBool::new(false));
    let started = Instant::now();
    let watcher = {
        let (last_line, done) = (last_line.clone(), done.clone());
        let shared_state = shared.state_handle();
        std::thread::spawn(move || {
            while !done.load(Ordering::Relaxed) {
                let got = cache.as_deref().map(dir_size).unwrap_or(0).saturating_sub(baseline);
                let secs = started.elapsed().as_secs();
                let line = last_line.lock().map(|l| l.clone()).unwrap_or_default();
                let detail = format!(
                    "{line} · {:.2} GB downloaded · {}:{:02} elapsed",
                    got as f64 / 1e9, secs / 60, secs % 60
                );
                if let Ok(mut s) = shared_state.lock() {
                    if s.phase == "installing-runtime" {
                        s.detail = detail;
                    }
                }
                std::thread::sleep(Duration::from_millis(3000));
            }
        })
    };

    let mut child = cmd.spawn().map_err(|e| format!("Could not start uv: {e}"))?;
    let stderr = child.stderr.take().unwrap();
    for line in BufReader::new(stderr).lines().map_while(Result::ok) {
        if let Some(f) = log.as_mut() {
            let _ = writeln!(f, "{line}");
        }
        let l = line.trim();
        if !l.is_empty() {
            if let Ok(mut ll) = last_line.lock() {
                *ll = l.chars().take(90).collect();
            }
        }
    }
    let ok = child.wait().map(|s| s.success()).unwrap_or(false);
    done.store(true, Ordering::Relaxed);
    let _ = watcher.join();
    if !ok || !python.exists() {
        return Err(format!("Installing the runtime failed.\n{}", tail(&log_path, 6)));
    }
    let _ = fs::write(&marker, wanted);
    Ok(python)
}

fn spawn_engine(shared: &Shared, app: &tauri::AppHandle) -> Result<Option<Child>, String> {
    if engine_up() {
        log::info!("engine already running, reusing it");
        return Ok(None);
    }
    let (mut cmd, log_path, home) = match packaged_paths(app) {
        Some(p) => {
            let python = install_runtime(shared, &p)?;
            set(shared, "starting", "Starting the local engine…");
            let logs = p.home.join("logs");
            let _ = fs::create_dir_all(&logs);
            let mut cmd = Command::new(python);
            cmd.args(["-m", "uvicorn", "app.main:app", "--app-dir"])
                .arg(&p.engine)
                .args(["--host", "127.0.0.1", "--port", "47821"])
                .current_dir(&p.home)
                .env("PHD_HOME", &p.home)
                .env("HF_HOME", p.home.join("hf"))
                .env("PYTHONPYCACHEPREFIX", p.home.join("runtime").join("pycache"))
                .env("PYTHONIOENCODING", "utf-8");
            (cmd, logs.join("engine.log"), p.home)
        }
        None => {
            set(shared, "starting", "Starting the local engine…");
            let root = repo_root();
            let _ = fs::create_dir_all(root.join("data"));
            let mut cmd = Command::new("uv");
            cmd.args(["run", "--project", "backend", "uvicorn", "app.main:app", "--app-dir", "backend",
                      "--host", "127.0.0.1", "--port", "47821"])
                .current_dir(&root)
                .env("PYTHONIOENCODING", "utf-8");
            (cmd, root.join("data").join("server.log"), root)
        }
    };
    if let Ok(mut s) = shared.state.lock() {
        s.home = home.display().to_string();
    }
    if let Ok(log) = File::create(&log_path) {
        if let Ok(err) = log.try_clone() {
            cmd.stdout(log).stderr(err);
        }
    }
    no_window(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| format!("Could not start the engine: {e}"))?;

    // Wait until it answers (loading the AI libraries takes 20–60 s), or until it dies.
    let deadline = Instant::now() + Duration::from_secs(600);
    while Instant::now() < deadline {
        if engine_up() {
            return Ok(Some(child));
        }
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!("The engine stopped ({status}).\n{}", tail(&log_path, 8)));
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    let _ = child.kill();
    Err(format!("The engine did not start in time.\n{}", tail(&log_path, 8)))
}

fn boot(app: tauri::AppHandle, shared: SharedState) {
    std::thread::spawn(move || {
        set(&shared, "checking", "");
        match spawn_engine(&shared, &app) {
            Ok(child) => {
                if let Ok(mut c) = shared.child.lock() {
                    *c = child;
                }
                set(&shared, "running", "");
            }
            Err(e) => {
                log::error!("{e}");
                set(&shared, "failed", e);
            }
        }
    });
}

fn stop_engine(child: Option<Child>) {
    let Some(mut child) = child else { return };
    if let Ok(mut s) = TcpStream::connect(API_ADDR) {
        let _ = s.write_all(b"POST /api/shutdown HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    }
    let deadline = Instant::now() + Duration::from_secs(8);
    while Instant::now() < deadline {
        if let Ok(Some(_)) = child.try_wait() {
            return;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let _ = child.kill();
}

#[tauri::command]
fn engine_state(shared: State<SharedState>) -> EngineState {
    shared.state.lock().map(|s| s.clone()).unwrap_or_default()
}

// --------------------------------------------------------------------- updates
// Checks GitHub Releases (public repo, no key) and installs silently in place. User data lives in
// %LOCALAPPDATA%\Research Assistant, separate from the install folder, so an update never touches it.
const UPDATE_REPO: &str = "AyoubMrani/local-research-assistant";
const UPDATE_UA: &str = "ResearchAssistant-Updater";

#[derive(Clone, Serialize, Default)]
struct UpdateInfo {
    current: String,
    latest: String,
    available: bool,
    url: String,
    notes: String,
    error: String,
}

/// "v0.1.11" / "0.1.11-beta" -> (0, 1, 11) for a simple newer-than comparison.
fn parse_ver(v: &str) -> (u64, u64, u64) {
    let v = v.trim().trim_start_matches(['v', 'V']);
    let mut it = v.split(|c: char| c == '.' || c == '-' || c == '+');
    let num = |x: Option<&str>| x.and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    (num(it.next()), num(it.next()), num(it.next()))
}

#[tauri::command]
async fn check_update() -> UpdateInfo {
    tauri::async_runtime::spawn_blocking(check_update_blocking)
        .await
        .unwrap_or_else(|e| UpdateInfo { error: e.to_string(), ..Default::default() })
}

fn check_update_blocking() -> UpdateInfo {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let mut info = UpdateInfo { current: current.clone(), latest: current.clone(), ..Default::default() };
    let client = match reqwest::blocking::Client::builder()
        .user_agent(UPDATE_UA)
        .timeout(Duration::from_secs(15))
        .build()
    {
        Ok(c) => c,
        Err(e) => {
            info.error = e.to_string();
            return info;
        }
    };
    let url = format!("https://api.github.com/repos/{UPDATE_REPO}/releases/latest");
    let resp = match client.get(&url).header("Accept", "application/vnd.github+json").send() {
        Ok(r) => r,
        Err(e) => {
            info.error = format!("Could not reach the update server: {e}");
            return info;
        }
    };
    if !resp.status().is_success() {
        info.error = format!("Update check failed ({})", resp.status());
        return info;
    }
    let json: serde_json::Value = match resp.json() {
        Ok(j) => j,
        Err(e) => {
            info.error = e.to_string();
            return info;
        }
    };
    let tag = json.get("tag_name").and_then(|v| v.as_str()).unwrap_or("");
    info.latest = tag.trim_start_matches(['v', 'V']).to_string();
    info.notes = json.get("body").and_then(|v| v.as_str()).unwrap_or("").chars().take(4000).collect();
    if let Some(assets) = json.get("assets").and_then(|v| v.as_array()) {
        for a in assets {
            let name = a.get("name").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
            if name.ends_with("-setup.exe") || (name.ends_with(".exe") && name.contains("setup")) {
                info.url = a.get("browser_download_url").and_then(|v| v.as_str()).unwrap_or("").to_string();
                break;
            }
        }
    }
    info.available = !info.url.is_empty() && parse_ver(&info.latest) > parse_ver(&current);
    info
}

#[tauri::command]
async fn install_update(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || download_and_launch(url, exe))
        .await
        .map_err(|e| e.to_string())??;
    app.exit(0);
    Ok(())
}

fn download_and_launch(url: String, exe: PathBuf) -> Result<(), String> {
    if url.is_empty() {
        return Err("No download link for this update.".into());
    }
    let client = reqwest::blocking::Client::builder()
        .user_agent(UPDATE_UA)
        .timeout(Duration::from_secs(900))
        .build()
        .map_err(|e| e.to_string())?;
    let bytes = client
        .get(&url)
        .send()
        .map_err(|e| format!("Download failed: {e}"))?
        .bytes()
        .map_err(|e| format!("Download failed: {e}"))?;
    if bytes.len() < 1_000_000 {
        return Err("The downloaded update looks incomplete. Please try again.".into());
    }
    let installer = std::env::temp_dir().join("research-assistant-update-setup.exe");
    fs::write(&installer, &bytes).map_err(|e| format!("Could not save the update: {e}"))?;

    // A hidden helper waits for THIS app to fully exit (so files unlock and the engine stops), runs
    // the installer silently, then relaunches the freshly installed app.
    let pid = std::process::id();
    let esc = |p: &Path| p.display().to_string().replace('\'', "''");
    let script = format!(
        "try {{ Wait-Process -Id {pid} -Timeout 120 }} catch {{}}; Start-Process -FilePath '{inst}' -ArgumentList '/S' -Wait; Start-Process -FilePath '{exe}'",
        inst = esc(&installer),
        exe = esc(&exe),
    );
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &script]);
    no_window(&mut cmd);
    cmd.spawn().map_err(|e| format!("Could not start the updater: {e}"))?;
    Ok(())
}

#[tauri::command]
fn retry_engine(app: tauri::AppHandle, shared: State<SharedState>) {
    let phase = shared.state.lock().map(|s| s.phase.clone()).unwrap_or_default();
    if phase == "failed" {
        boot(app, shared.inner().clone());
    }
}

/// System-tray icon: left-click shows the window, right-click opens a menu with Open / Exit.
fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Open Research Assistant", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Exit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Research Assistant")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => reveal_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                reveal_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Bring the main window back to the foreground (from the tray or a second launch attempt).
fn reveal_main(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shared: SharedState = Arc::new(Shared::default());
    let app = tauri::Builder::default()
        .manage(shared.clone())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![engine_state, retry_engine, check_update, install_update])
        .setup(move |app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
            }
            let handle = app.handle().clone();
            if let Ok(mut s) = shared.state.lock() {
                s.packaged = packaged_paths(&handle).is_some();
            }
            boot(handle, shared.clone());
            setup_tray(app.handle())?;

            // Closing the window (X or the custom title-bar close) hides it to the tray instead of
            // quitting — the engine keeps running so the next open is instant. Real quit is the
            // tray's "Exit" item (app.exit -> RunEvent::Exit -> stop_engine).
            if let Some(win) = app.get_webview_window("main") {
                let hidden = win.clone();
                win.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = hidden.hide();
                    }
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(shared) = handle.try_state::<SharedState>() {
                let child = shared.child.lock().ok().and_then(|mut c| c.take());
                stop_engine(child);
            }
        }
    });
}
