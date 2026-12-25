//! Free Nitro Emoji — Discord button hook.
//!
//! A tiny injector that connects to the Discord desktop client over the Chrome
//! DevTools Protocol (CDP), adds a happy-face button to the message composer
//! toolbar, and drives a self-contained emoji picker overlay. Picking an emoji
//! inserts its direct link into the message box, which lets anyone send animated
//! server emojis without Nitro.
//!
//! The hook never patches Discord's files and never sends messages: it only
//! attaches to a running client started with `--remote-debugging-port`.

use std::io::{Read, Write};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{connect, Message, WebSocket};

const INJECT_JS: &str = include_str!("inject.js");
const EMOJI_DATA: &str = include_str!("../assets/emoji-data.json");
const DEFAULT_PORT: u16 = 9222;
const VAULT_URL: &str = "https://imageclipboard-vault.surge.sh";

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

fn main() {
    let mut port = DEFAULT_PORT;
    let mut relaunch = true;
    let mut remove = false;

    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--port" => {
                let Some(p) = args.get(i + 1).and_then(|s| s.parse::<u16>().ok()) else {
                    eprintln!("--port needs a number, e.g. --port 9222");
                    std::process::exit(2);
                };
                port = p;
                i += 1;
            }
            "--relaunch" => relaunch = true,
            "--no-relaunch" => relaunch = false,
            "--remove" | "--uninstall" => remove = true,
            "--help" | "-h" => {
                print_help();
                return;
            }
            "--version" | "-V" => {
                println!("free-nitro-hook {}", env!("CARGO_PKG_VERSION"));
                return;
            }
            other => {
                eprintln!("Unknown argument: {other}\n");
                print_help();
                std::process::exit(2);
            }
        }
        i += 1;
    }

    print_banner(port);
    let source = make_source();

    if remove {
        match connect_discord(port) {
            Ok(mut cdp) => match remove_button(&mut cdp) {
                Ok(state) => {
                    println!("[hook] button {state}. You can close this window.");
                    return;
                }
                Err(e) => {
                    eprintln!("[hook] could not remove the button: {e}");
                    std::process::exit(1);
                }
            },
            Err(e) => {
                eprintln!("[hook] {e}");
                eprintln!("[hook] Discord isn't reachable with debugging enabled, so there is nothing to remove.");
                std::process::exit(1);
            }
        }
    }

    let running = Arc::new(AtomicBool::new(true));
    install_ctrl_handler();

    let mut last_relaunch: Option<Instant> = None;
    let mut last_note = String::new();

    while running.load(Ordering::SeqCst) {
        match connect_discord(port) {
            Ok(mut cdp) => match install(&mut cdp, &source) {
                Ok(state) => {
                    println!("[hook] ready ({state}) — happy-face button injected into the Discord composer.");
                    println!(
                        "[hook] keep this window open: it re-adds the button after every reload. Press Ctrl+C to stop."
                    );
                    last_note.clear();
                    // Block until Discord goes away (or Ctrl+C exits the process).
                    let reason = pump(&mut cdp, &running);
                    if !running.load(Ordering::SeqCst) {
                        break;
                    }
                    say(&mut last_note, format!("connection to Discord ended ({reason}); reconnecting…"));
                }
                Err(e) => say(&mut last_note, format!("injection failed: {e}; retrying…")),
            },
            Err(e) => {
                if relaunch && can_relaunch(port) && last_relaunch.map_or(true, |t| t.elapsed() > Duration::from_secs(30)) {
                    last_relaunch = Some(Instant::now());
                    say(&mut last_note, format!("{e} — relaunching Discord with the hook enabled…"));
                    match relaunch_discord(port) {
                        Ok(()) => {
                            last_note.clear();
                            continue;
                        }
                        Err(msg) => say(&mut last_note, format!("could not relaunch Discord automatically: {msg}")),
                    }
                } else {
                    say(&mut last_note, e);
                }
            }
        }
        sleep_interruptible(Duration::from_millis(1500), &running);
    }
}

#[cfg(windows)]
extern "system" fn on_ctrl(_ctrl_type: u32) -> i32 {
    println!(
        "\n[hook] stopped. The button keeps working until Discord reloads; run `free-nitro-hook --remove` to pull it out now."
    );
    std::process::exit(0);
}

/// Ctrl+C: print a short goodbye and quit. (The injected button needs no
/// process to stay alive, so exiting immediately is safe.)
#[cfg(windows)]
fn install_ctrl_handler() {
    #[link(name = "kernel32")]
    extern "system" {
        fn SetConsoleCtrlHandler(
            handler: Option<extern "system" fn(u32) -> i32>,
            add: i32,
        ) -> i32;
    }
    unsafe {
        SetConsoleCtrlHandler(Some(on_ctrl), 1);
    }
}

#[cfg(not(windows))]
fn install_ctrl_handler() {
    // The default SIGINT behaviour already terminates the process.
}

fn say(last: &mut String, msg: String) {
    if *last != msg {
        println!("[hook] {msg}");
        *last = msg;
    }
}

fn print_banner(port: u16) {
    println!("Free Nitro Emoji hook {}", env!("CARGO_PKG_VERSION"));
    println!("  Discord debug port : http://127.0.0.1:{port}");
    println!("  Emoji vault        : {VAULT_URL}");
    println!();
}

fn print_help() {
    println!(
        "Free Nitro Emoji hook {}

USAGE:
  free-nitro-hook [OPTIONS]

OPTIONS:
  --port <PORT>     Discord remote-debugging port (default: 9222)
  --relaunch        If Discord isn't listening, restart it with debugging on (default)
  --no-relaunch     Never touch Discord; just wait for it to become reachable
  --remove          Remove the happy-face button from the running Discord and exit
  -h, --help        Show this help
  -V, --version     Show the version

WHAT IT DOES:
  1. Finds the running Discord desktop client via the DevTools protocol.
  2. Injects a happy-face button at the end of the composer toolbar
     (next to GIF / Sticker / Emoji / Apps).
  3. Clicking it opens a glassy picker with 8,000+ animated & static emojis
     from 33 packs. Picking one drops its direct image link into your message,
     so anyone can send animated emojis without Nitro.
  4. Keeps watching Discord and re-injects the button after reloads.

The whole project lives at:
  https://github.com/sgdev-official/discord-free-nitro-anemated-emoji",
        env!("CARGO_PKG_VERSION")
    );
}

/// Build the JavaScript source that carries the emoji index with it.
fn make_source() -> String {
    INJECT_JS.replacen("__IC_EMOJI_DATA__", EMOJI_DATA, 1)
}

fn sleep_interruptible(dur: Duration, running: &AtomicBool) {
    let start = Instant::now();
    while running.load(Ordering::SeqCst) && start.elapsed() < dur {
        std::thread::sleep(Duration::from_millis(100));
    }
}

// ---------------------------------------------------------------------------
// Chrome DevTools Protocol over a plain WebSocket
// ---------------------------------------------------------------------------

struct Cdp {
    ws: Ws,
    next_id: u64,
}

impl Cdp {
    fn call(&mut self, method: &str, params: Value) -> Result<Value, String> {
        let id = self.next_id;
        self.next_id += 1;
        let msg = json!({ "id": id, "method": method, "params": params });
        self.ws
            .send(Message::Text(msg.to_string()))
            .map_err(|e| format!("send failed: {e}"))?;
        loop {
            match self.ws.read() {
                Ok(Message::Text(txt)) => {
                    let v: Value = serde_json::from_str(&txt).map_err(|e| e.to_string())?;
                    if v.get("id").and_then(Value::as_u64) != Some(id) {
                        continue; // an event or an older reply
                    }
                    if let Some(err) = v.get("error") {
                        return Err(format!("CDP error: {err}"));
                    }
                    return Ok(v.get("result").cloned().unwrap_or(Value::Null));
                }
                Ok(Message::Ping(_)) | Ok(Message::Pong(_)) => {
                    let _ = self.ws.flush();
                }
                Ok(Message::Close(_)) => return Err("Discord closed the DevTools connection".into()),
                Ok(_) => {}
                Err(e) => return Err(format!("websocket error: {e}")),
            }
        }
    }

    fn eval(&mut self, expression: &str) -> Result<Value, String> {
        let res = self.call(
            "Runtime.evaluate",
            json!({
                "expression": expression,
                "returnByValue": true,
                "awaitPromise": false,
                "userGesture": true,
            }),
        )?;
        if let Some(details) = res.pointer("/exceptionDetails") {
            return Err(format!("page exception: {details}"));
        }
        Ok(res.pointer("/result/value").cloned().unwrap_or(Value::Null))
    }
}

/// Read from the socket until Discord goes away, answering pings and stopping
/// early if Ctrl+C asked us to quit.
fn pump(cdp: &mut Cdp, running: &AtomicBool) -> String {
    loop {
        if !running.load(Ordering::SeqCst) {
            return "stopping".into();
        }
        match cdp.ws.read() {
            Ok(Message::Ping(_)) | Ok(Message::Pong(_)) => {
                let _ = cdp.ws.flush();
            }
            Ok(Message::Close(_)) => return "closed by Discord".into(),
            Ok(_) => {}
            Err(e) => return e.to_string(),
        }
    }
}

fn install(cdp: &mut Cdp, source: &str) -> Result<String, String> {
    // A previous `--remove` may have left the "disabled" flag behind; a fresh
    // hook launch always re-enables the button.
    cdp.eval("(function(){window.__freeNitroHookDisabled=false;return 'ok'})()")?;
    // Survive page reloads: register the injector for every new document.
    cdp.call("Page.enable", json!({}))?;
    cdp.call("Page.addScriptToEvaluateOnNewDocument", json!({ "source": source }))?;
    // And run it now, against the already-loaded page.
    let state = cdp.eval(source)?;
    Ok(match state.as_str() {
        Some("installed") => "button installed".to_string(),
        Some("already") => "button already present".to_string(),
        Some(other) => other.to_string(),
        None => "injected".to_string(),
    })
}

fn remove_button(cdp: &mut Cdp) -> Result<String, String> {
    // Disconnect our observer/UI; the session then ends, which also drops the
    // "on new document" registration added by earlier hook runs.
    // The flag makes any still-running hook instance back off (otherwise its
    // MutationObserver would simply put the button back); a fresh launch clears it.
    let res = cdp.eval(
        "(function(){window.__freeNitroHookDisabled=true;var h=window.__freeNitroEmojiHook;if(!h)return 'was not installed';return h.remove();})()",
    )?;
    Ok(res.as_str().unwrap_or("removed").to_string())
}

fn connect_discord(port: u16) -> Result<Cdp, String> {
    let targets = list_targets(port)?;
    let page = targets
        .iter()
        .filter(|t| t.get("type").and_then(Value::as_str) == Some("page"))
        .filter(|t| {
            t.get("url")
                .and_then(Value::as_str)
                .map(|u| u.starts_with("https://discord.com/") || u.starts_with("https://ptb.discord.com/") || u.starts_with("https://canary.discord.com/"))
                .unwrap_or(false)
        })
        // Prefer the actual app window over devtools/other pages.
        .max_by_key(|t| {
            let u = t.get("url").and_then(Value::as_str).unwrap_or("");
            if u.contains("/channels/") { 2 } else { 1 }
        });
    let Some(page) = page else {
        return Err("Discord is listening for debugging, but no Discord app window is open yet".into());
    };
    let ws_url = page
        .get("webSocketDebuggerUrl")
        .and_then(Value::as_str)
        .ok_or("Discord's DevTools endpoint did not return a websocket URL")?;
    let (mut ws, _) = connect(ws_url).map_err(|e| format!("could not open the DevTools websocket: {e}"))?;
    match ws.get_mut() {
        MaybeTlsStream::Plain(stream) => {
            let _ = stream.set_nodelay(true);
        }
        #[allow(unreachable_patterns)]
        _ => {}
    }
    Ok(Cdp { ws, next_id: 1 })
}

fn list_targets(port: u16) -> Result<Vec<Value>, String> {
    let body = http_get(port, "/json/list").map_err(|e| {
        if e.contains("refused") || e.contains("os error 10061") {
            "Discord isn't listening for debugging on this port".to_string()
        } else {
            e
        }
    })?;
    serde_json::from_str::<Vec<Value>>(&body).map_err(|e| format!("unexpected /json/list reply: {e}"))
}

fn http_get(port: u16, path: &str) -> Result<String, String> {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_millis(800))
        .map_err(|e| format!("connect to 127.0.0.1:{port} failed: {e}"))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let req = format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n");
    stream
        .write_all(req.as_bytes())
        .map_err(|e| format!("request failed: {e}"))?;
    let mut raw = Vec::new();
    let mut buf = [0u8; 8192];
    let mut expected: Option<usize> = None;
    loop {
        if let Some(end) = expected {
            if raw.len() >= end {
                break;
            }
        }
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                raw.extend_from_slice(&buf[..n]);
                if expected.is_none() {
                    if let Some(pos) = find_bytes(&raw, b"\r\n\r\n") {
                        let head = String::from_utf8_lossy(&raw[..pos]).to_ascii_lowercase();
                        let len = head
                            .lines()
                            .find_map(|l| l.strip_prefix("content-length:"))
                            .and_then(|v| v.trim().parse::<usize>().ok());
                        if let Some(len) = len {
                            expected = Some(pos + 4 + len);
                        }
                    }
                }
                if raw.len() > 8 * 1024 * 1024 {
                    break;
                }
            }
            Err(e) => {
                // A timeout after the body arrived is fine; otherwise report it.
                if expected.map_or(false, |end| raw.len() >= end) {
                    break;
                }
                return Err(format!("read failed: {e}"));
            }
        }
    }
    let text = String::from_utf8_lossy(&raw);
    let (head, body) = text
        .split_once("\r\n\r\n")
        .ok_or("malformed HTTP reply from Discord")?;
    let status = head.lines().next().unwrap_or("");
    if !status.contains(" 200") {
        return Err(format!("DevTools endpoint answered: {status}"));
    }
    if head.to_ascii_lowercase().contains("transfer-encoding: chunked") {
        return Ok(decode_chunked(body));
    }
    Ok(body.to_string())
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn decode_chunked(body: &str) -> String {
    let mut out = String::new();
    let mut rest = body;
    loop {
        let Some((len_hex, after)) = rest.split_once("\r\n") else { break };
        let Ok(len) = usize::from_str_radix(len_hex.trim(), 16) else { break };
        if len == 0 || after.len() < len {
            if after.len() >= len {
                out.push_str(&after[..len]);
            }
            break;
        }
        out.push_str(&after[..len]);
        rest = after[len..].strip_prefix("\r\n").unwrap_or(&after[len..]);
    }
    out
}

fn port_open(port: u16) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(300)).is_ok()
}

// ---------------------------------------------------------------------------
// Windows: find, restart and keep Discord running with the debug port
// ---------------------------------------------------------------------------

#[cfg(windows)]
fn can_relaunch(_port: u16) -> bool {
    true
}

#[cfg(not(windows))]
fn can_relaunch(port: u16) -> bool {
    eprintln!(
        "[hook] Discord isn't listening on port {port}. Start Discord with `--remote-debugging-port={port}` and run the hook again."
    );
    false
}

#[cfg(not(windows))]
fn relaunch_discord(_port: u16) -> Result<(), String> {
    Err("automatic relaunch is only implemented for the Discord desktop client on Windows".into())
}

#[cfg(windows)]
fn relaunch_discord(port: u16) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Command, Stdio};

    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

    fn find_discord() -> Result<(PathBuf, &'static str), String> {
        let local = std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA is not set")?;
        let mut best: Option<(Vec<u32>, PathBuf, &'static str)> = None;
        for channel in ["Discord", "DiscordPTB", "DiscordCanary"] {
            let dir = PathBuf::from(&local).join(channel);
            let Ok(entries) = std::fs::read_dir(&dir) else { continue };
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                let Some(ver) = name.strip_prefix("app-") else { continue };
                let ver: Vec<u32> = ver.split('.').filter_map(|p| p.parse().ok()).collect();
                if ver.is_empty() {
                    continue;
                }
                let exe = entry.path().join(format!("{channel}.exe"));
                if !exe.is_file() {
                    continue;
                }
                if best.as_ref().map_or(true, |(v, _, _)| ver > *v) {
                    best = Some((ver, exe, channel));
                }
            }
        }
        best.map(|(_, exe, channel)| (exe, channel))
            .ok_or_else(|| "Discord.exe was not found under %LOCALAPPDATA%\\Discord".to_string())
    }

    let (exe, channel) = find_discord()?;
    let image = format!("{channel}.exe");

    // If Discord is already running, close it first: a second launch without
    // killing the first would be swallowed by Discord's single-instance lock.
    let listed = Command::new("tasklist")
        .args(["/FI", &format!("IMAGENAME eq {image}"), "/NH"])
        .creation_flags(CREATE_NEW_PROCESS_GROUP)
        .output();
    let running = listed
        .map(|o| String::from_utf8_lossy(&o.stdout).to_ascii_lowercase().contains(&image.to_ascii_lowercase()))
        .unwrap_or(false);
    if running {
        println!("[hook] closing the running Discord ({image}) so it can restart with the debug port…");
        let _ = Command::new("taskkill")
            .args(["/F", "/IM", &image])
            .creation_flags(CREATE_NEW_PROCESS_GROUP)
            .output();
        std::thread::sleep(Duration::from_millis(1800));
    }

    Command::new(&exe)
        .arg(format!("--remote-debugging-port={port}"))
        .arg("--remote-allow-origins=*")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP)
        .spawn()
        .map_err(|e| format!("could not start {}: {e}", exe.display()))?;

    // Wait for the DevTools port (the page target may need a few more seconds).
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(45) {
        if port_open(port) {
            std::thread::sleep(Duration::from_millis(1200));
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(350));
    }
    Err(format!("Discord started, but its debug port {port} never came up"))
}
