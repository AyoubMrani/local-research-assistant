//! Desktop shell: opens the glass window and manages the local Python engine (FastAPI backend).
//!
//! On launch: if the engine isn't already running on 127.0.0.1:47821, start it with `uv`.
//! On exit: ask it to shut down gracefully (it also stops llama-server), then kill if needed.

use std::fs::File;
use std::io::Write;
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{Manager, RunEvent};

const API_ADDR: &str = "127.0.0.1:47821";

struct Engine(Mutex<Option<Child>>);

fn engine_up() -> bool {
    let addr: SocketAddr = API_ADDR.parse().unwrap();
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

/// Project folder holding `backend/`, `models/`, `data/`.
/// Override with PHD_ASSISTANT_ROOT; in development it's two levels above src-tauri.
fn project_root() -> PathBuf {
    if let Ok(p) = std::env::var("PHD_ASSISTANT_ROOT") {
        return PathBuf::from(p);
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .canonicalize()
        .unwrap_or_else(|_| PathBuf::from("."))
}

fn start_engine() -> Option<Child> {
    if engine_up() {
        log::info!("engine already running, reusing it");
        return None;
    }
    let root = project_root();
    let _ = std::fs::create_dir_all(root.join("data"));
    let mut cmd = Command::new("uv");
    cmd.args([
        "run", "--project", "backend", "uvicorn", "app.main:app", "--app-dir", "backend",
        "--host", "127.0.0.1", "--port", "47821",
    ])
    .current_dir(&root)
    .env("PYTHONIOENCODING", "utf-8");
    if let Ok(log) = File::create(root.join("data").join("server.log")) {
        if let Ok(err) = log.try_clone() {
            cmd.stdout(log).stderr(err);
        }
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    match cmd.spawn() {
        Ok(child) => {
            log::info!("engine started (pid {})", child.id());
            Some(child)
        }
        Err(e) => {
            log::error!("could not start engine: {e}");
            None
        }
    }
}

fn stop_engine(child: Option<Child>) {
    let Some(mut child) = child else { return };
    // Graceful: the API stops llama-server, then exits.
    if let Ok(mut s) = TcpStream::connect(API_ADDR) {
        let _ = s.write_all(
            b"POST /api/shutdown HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        );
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            app.manage(Engine(Mutex::new(start_engine())));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(engine) = handle.try_state::<Engine>() {
                let child = engine.0.lock().ok().and_then(|mut c| c.take());
                stop_engine(child);
            }
        }
    });
}
