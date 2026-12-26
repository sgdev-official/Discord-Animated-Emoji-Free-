//! DFN — Discord Animated Emoji (Free).
//!
//! A small injector that connects to the Discord desktop client over the Chrome
//! DevTools Protocol (CDP), adds a happy-face button to the message composer
//! toolbar, and drives a self-contained emoji picker overlay. Picking an emoji
//! inserts a masked markdown link into the message box and stops there: you
//! always press Enter yourself.
//!
//! DFN never patches Discord's files, never reads your token, and never sends
//! anything on its own: it attaches to the running client through a
//! loopback-only DevTools port and the picker only fills the composer.

use std::io::{BufRead, IsTerminal, Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{connect, Message, WebSocket};

const INJECT_JS: &str = include_str!("inject.js");
const EMOJI_DATA: &str = include_str!("../assets/emoji-data.json");
const DEFAULT_PORT: u16 = 9222;

/// When DFN is stopped (Ctrl+C / closing its window), restart Discord
/// normally so the debugging port doesn't stay open. `--no-restore` turns
/// this off.
static RESTORE_ON_EXIT: AtomicBool = AtomicBool::new(true);
static DEV_MODE: AtomicBool = AtomicBool::new(false);

type Ws = WebSocket<MaybeTlsStream<TcpStream>>;

// ---------------------------------------------------------------------------
// Terminal theme, config markers and first-run gate
// ---------------------------------------------------------------------------

fn config_dir() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|p| PathBuf::from(p).join("DFN"))
}

fn marker_path(name: &str) -> Option<PathBuf> {
    config_dir().map(|d| d.join(name))
}

fn first_run_done() -> bool {
    marker_path("first-run.seen").map_or(false, |p| p.is_file())
}

fn mark_first_run_done() {
    if let Some(p) = marker_path("first-run.seen") {
        if let Some(parent) = p.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(p, "seen\n");
    }
}

fn dev_mode_enabled() -> bool {
    marker_path("developer-mode.on").map_or(false, |p| p.is_file())
}

fn set_dev_mode(on: bool) -> Result<(), String> {
    let p = marker_path("developer-mode.on").ok_or("LOCALAPPDATA is not set")?;
    if on {
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("could not create config folder: {e}"))?;
        }
        std::fs::write(&p, "on\n").map_err(|e| format!("could not save developer mode: {e}"))
    } else {
        match std::fs::remove_file(&p) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("could not turn off developer mode: {e}")),
        }
    }
}

fn dev_log(msg: &str) {
    if DEV_MODE.load(Ordering::Relaxed) {
        println!("[dfn:dev] {msg}");
    }
}

struct Style {
    color: bool,
}

impl Style {
    fn new(force_off: bool) -> Self {
        let interactive = std::io::stdout().is_terminal();
        let off = force_off || std::env::var_os("NO_COLOR").is_some() || !interactive;
        let color = if off {
            false
        } else {
            #[cfg(windows)]
            {
                win::enable_vt()
            }
            #[cfg(not(windows))]
            {
                true
            }
        };
        Style { color }
    }

    fn paint(&self, rgb: (u8, u8, u8), text: &str) -> String {
        if self.color {
            format!("\x1b[38;2;{};{};{}m{}\x1b[0m", rgb.0, rgb.1, rgb.2, text)
        } else {
            text.to_string()
        }
    }

    fn bold(&self, text: &str) -> String {
        if self.color {
            format!("\x1b[1m{text}\x1b[0m")
        } else {
            text.to_string()
        }
    }

}

const GOLD: (u8, u8, u8) = (251, 191, 36);
const PINK: (u8, u8, u8) = (244, 114, 182);
const VIOLET: (u8, u8, u8) = (129, 140, 248);
const MUTED: (u8, u8, u8) = (154, 161, 196);
const RED: (u8, u8, u8) = (248, 113, 113);
const GREEN: (u8, u8, u8) = (74, 222, 128);

const LOGO: [&str; 6] = [
    "  ██████╗  ███████╗ ███╗   ██╗",
    "  ██╔══██╗ ██╔════╝ ████╗  ██║",
    "  ██║  ██║ █████╗   ██╔██╗ ██║",
    "  ██║  ██║ ██╔══╝   ██║╚██╗██║",
    "  ██████╔╝ ██║      ██║ ╚████║",
    "  ╚═════╝  ╚═╝      ╚═╝  ╚═══╝",
];

fn print_logo(style: &Style) {
    let colors = [GOLD, (250, 170, 90), PINK, (222, 130, 220), (166, 136, 250), VIOLET];
    for (i, line) in LOGO.iter().enumerate() {
        println!("{}", style.paint(colors[i], line));
    }
    println!(
        "  {}",
        style.paint(VIOLET, "Discord Animated Emoji (Free)")
    );
    println!(
        "  {}",
        style.paint(MUTED, &format!("v{}  ·  loopback only  ·  no auto-send", env!("CARGO_PKG_VERSION")))
    );
    println!();
}

fn print_banner(style: &Style) {
    print_logo(style);
}

fn print_short_warning(style: &Style) {
    println!(
        "  {} {}",
        style.paint(GOLD, "!"),
        style.paint(
            MUTED,
            "Client modification may break Discord's ToS · DFN does not unlock Nitro · nothing is sent automatically."
        )
    );
    println!();
}

fn print_first_run_warning(style: &Style) {
    println!(
        "  {}",
        style.paint(RED, "┌──────────────────────────────────────────────────────────────┐")
    );
    println!(
        "  {}  {}",
        style.paint(RED, "│"),
        style.bold(&style.paint(GOLD, "READ THIS BEFORE YOU START — DFN first-run warning      "))
    );
    println!(
        "  {}",
        style.paint(RED, "├──────────────────────────────────────────────────────────────┤")
    );
    let lines = [
        ("•", "DFN adds a local picker to your own Discord desktop app."),
        ("•", "It does NOT unlock Nitro and is not affiliated with Discord."),
        ("•", "Client modification may violate Discord's Terms of Service."),
        ("•", "Nothing is auto-sent: picking an emoji only inserts a link;"),
        (" ", "you always press Enter yourself."),
        ("•", "No token reading, no file patching, no server requests."),
        ("•", "Debug port is 127.0.0.1-only and random, but other local"),
        (" ", "programs on this PC can use it while DFN runs. Stop DFN"),
        (" ", "when you're done (Ctrl+C / `dfn stop`)."),
    ];
    for (bullet, text) in lines {
        println!(
            "  {} {} {}",
            style.paint(RED, "│"),
            style.paint(GOLD, &format!("{bullet} ")),
            format!("{text:<53}")
        );
    }
    println!(
        "  {}",
        style.paint(RED, "└──────────────────────────────────────────────────────────────┘")
    );
    println!();
    print!(
        "  {}",
        style.bold(&style.paint(GOLD, "Press Enter to acknowledge and continue (Ctrl+C to quit)… "))
    );
    let _ = std::io::stdout().flush();
    let mut line = String::new();
    let _ = std::io::stdin().lock().read_line(&mut line);
    println!();
    mark_first_run_done();
}

fn print_dev_mode_warning(style: &Style) {
    println!(
        "  {} {}",
        style.paint(RED, "!"),
        style.bold(&style.paint(GOLD, "DEVELOPER MODE ON — dangerous diagnostic features enabled"))
    );
    println!(
        "    {}",
        style.paint(MUTED, "Verbose diagnostic logs are on. Auto-send stays OFF and no synthetic key presses are ever sent.")
    );
    println!(
        "    {}",
        style.paint(MUTED, "Turn it off with: dfn developer-mode off")
    );
    println!();
}

fn resolve_port(explicit_port: Option<u16>) -> u16 {
    match explicit_port {
        Some(p) => p,
        None => {
            if port_open(DEFAULT_PORT) {
                DEFAULT_PORT
            } else {
                discover_port().unwrap_or(DEFAULT_PORT)
            }
        }
    }
}

fn main() {
    let raw_args: Vec<String> = std::env::args().skip(1).collect();

    // Subcommands never touch Discord and never take the daemon lock.
    if let Some(first) = raw_args.first() {
        let words = first == "developer" && raw_args.get(1).map(String::as_str) == Some("mode");
        let short = matches!(first.as_str(), "developer-mode" | "dev-mode" | "devmode" | "dev");
        if words || short {
            let no_color = raw_args.iter().any(|a| a == "--no-color");
            let style = Style::new(no_color);
            print_logo(&style);
            let start = if words { 2 } else { 1 };
            let choice = raw_args.iter().skip(start).find(|a| !a.starts_with('-')).map(String::as_str);
            let new_state = match choice {
                Some("on") | Some("enable") => true,
                Some("off") | Some("disable") => false,
                Some(other) => {
                    eprintln!("Unknown developer-mode option: {other}\nUsage: dfn developer-mode [on|off]");
                    std::process::exit(2);
                }
                None => !dev_mode_enabled(),
            };
            match set_dev_mode(new_state) {
                Ok(()) if new_state => {
                    print_dev_mode_warning(&style);
                    println!("  {} Developer mode saved: {}.", style.paint(GOLD, "*"), style.paint(RED, "ON"));
                    println!("  {}", style.paint(MUTED, "Verbose diagnostics are on. Auto-send remains OFF."));
                }
                Ok(()) => {
                    println!("  {} Developer mode is now {}. Standard safe mode restored.", style.paint(GOLD, "*"), style.paint(GREEN, "OFF"));
                }
                Err(e) => {
                    eprintln!("[dfn] {e}");
                    std::process::exit(1);
                }
            }
            println!();
            return;
        }
        if first == "stop" {
            if win::request_stop() {
                println!("[dfn] stop requested — DFN is shutting down and restoring Discord if needed.");
            } else {
                println!("[dfn] DFN is not running (no background or foreground instance found).");
            }
            return;
        }
        if first == "help" {
            print_help();
            return;
        }
        if first == "version" {
            println!("dfn {}", env!("CARGO_PKG_VERSION"));
            return;
        }
    }

    let raw_args: Vec<String> = if matches!(raw_args.first().map(String::as_str), Some("start") | Some("run")) {
        raw_args[1..].to_vec()
    } else {
        raw_args
    };

    let mut explicit_port: Option<u16> = None;
    let mut relaunch = true;
    let mut remove = false;
    let mut restore = false;
    let mut restore_on_exit = true;
    let mut background = false;
    let mut no_color = false;
    let mut assume_yes = false;

    let mut i = 0;
    while i < raw_args.len() {
        match raw_args[i].as_str() {
            "--port" => {
                let Some(p) = raw_args.get(i + 1).and_then(|s| s.parse::<u16>().ok()) else {
                    eprintln!("--port needs a number, e.g. --port 9222");
                    std::process::exit(2);
                };
                explicit_port = Some(p);
                i += 1;
            }
            "--relaunch" => relaunch = true,
            "--no-relaunch" => relaunch = false,
            "--remove" | "--uninstall" => remove = true,
            "--restore" => restore = true,
            "--no-restore" => restore_on_exit = false,
            "--background" | "-b" => background = true,
            "--no-color" => no_color = true,
            "--yes" | "-y" => assume_yes = true,
            "--help" | "-h" => {
                print_help();
                return;
            }
            "--version" | "-V" => {
                println!("dfn {}", env!("CARGO_PKG_VERSION"));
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

    // `--restore`: put Discord back to a normal, non-debug launch and exit.
    if restore {
        match restart_discord_normal() {
            Ok(()) => {
                println!("[dfn] Discord restarted normally — the debugging port is closed and the button is gone.");
                return;
            }
            Err(e) => {
                eprintln!("[dfn] could not restart Discord: {e}");
                std::process::exit(1);
            }
        }
    }

    let dev_on = dev_mode_enabled();
    DEV_MODE.store(dev_on, Ordering::Relaxed);
    let style = Style::new(no_color);

    if background {
        win::hide_own_console_if_alone();
    } else {
        print_banner(&style);
        if dev_on {
            print_dev_mode_warning(&style);
        }
        if !remove && !first_run_done() && std::io::stdin().is_terminal() && !assume_yes {
            print_first_run_warning(&style);
        } else {
            print_short_warning(&style);
        }
    }

    let mut port = resolve_port(explicit_port);
    dev_log(&format!("debug port resolved to 127.0.0.1:{port}"));

    if remove {
        match connect_discord(port) {
            Ok(mut cdp) => match remove_button(&mut cdp) {
                Ok(state) => {
                    println!("[dfn] button {state}. You can close this window.");
                    return;
                }
                Err(e) => {
                    eprintln!("[dfn] could not remove the button: {e}");
                    std::process::exit(1);
                }
            },
            Err(e) => {
                eprintln!("[dfn] {e}");
                eprintln!("[dfn] Discord isn't reachable with debugging enabled, so there is nothing to remove.");
                std::process::exit(1);
            }
        }
    }

    let _instance = match win::acquire_single_instance() {
        Ok(Some(guard)) => guard,
        Ok(None) => {
            if !background {
                println!("[dfn] DFN is already running (one process only).");
                println!("[dfn] Use `dfn stop` to stop it, or click the happy-face button in Discord.");
            }
            return;
        }
        Err(e) => {
            if !background {
                eprintln!("[dfn] could not start the single-instance guard: {e}");
            }
            return;
        }
    };
    let _stop = win::StopEvent::create();

    RESTORE_ON_EXIT.store(restore_on_exit, Ordering::SeqCst);
    let running = Arc::new(AtomicBool::new(true));
    install_ctrl_handler();

    let mut last_relaunch: Option<Instant> = None;
    let mut last_note = String::new();

    while running.load(Ordering::SeqCst) && !win::stop_requested() {
        match connect_discord(port) {
            Ok(mut cdp) => {
                let installed = {
                    let source = make_source();
                    install(&mut cdp, &source)
                };
                win::trim_working_set();
                match installed {
                    Ok(state) => {
                        if background {
                            dev_log(&format!("ready ({state}) on 127.0.0.1:{port}"));
                        } else {
                            println!(
                                "[dfn] ready ({state}) — DFN button injected (debug port: 127.0.0.1:{port}, loopback only)."
                            );
                            println!(
                                "[dfn] keep this window open: it re-adds the button after every reload. Press Ctrl+C or run `dfn stop` to stop."
                            );
                        }
                        last_note.clear();
                        let reason = pump(&mut cdp, &running);
                        if !running.load(Ordering::SeqCst) || win::stop_requested() {
                            break;
                        }
                        if background {
                            dev_log(&format!("connection to Discord ended ({reason}); reconnecting…"));
                        } else {
                            say(&mut last_note, format!("connection to Discord ended ({reason}); reconnecting…"));
                        }
                    }
                    Err(e) => {
                        if background {
                            dev_log(&format!("injection failed: {e}; retrying…"));
                        } else {
                            say(&mut last_note, format!("injection failed: {e}; retrying…"));
                        }
                    }
                }
            }
            Err(e) => {
                // Background mode watches Discord: if Discord isn't running,
                // wait for it to start instead of launching it on our own.
                if background && !discord_running() {
                    if last_relaunch.map_or(false, |t| t.elapsed() > Duration::from_secs(30)) {
                        last_relaunch = None;
                    }
                    last_note.clear();
                    dev_log("Discord is not running; waiting for it to start…");
                } else if relaunch
                    && can_relaunch(port)
                    && last_relaunch.map_or(true, |t| t.elapsed() > Duration::from_secs(30))
                {
                    last_relaunch = Some(Instant::now());
                    let launch_port = explicit_port.unwrap_or(0);
                    let where_to = if launch_port == 0 {
                        "a private loopback port".to_string()
                    } else {
                        format!("127.0.0.1:{launch_port}")
                    };
                    if background {
                        dev_log(&format!("{e} — relaunching Discord with debugging on {where_to}…"));
                    } else {
                        say(&mut last_note, format!("{e} — relaunching Discord with debugging on {where_to}…"));
                    }
                    match relaunch_discord(launch_port) {
                        Ok(actual) => {
                            port = actual;
                            last_note.clear();
                            dev_log(&format!("Discord is listening on 127.0.0.1:{port}"));
                            continue;
                        }
                        Err(msg) => {
                            if background {
                                dev_log(&format!("could not relaunch Discord automatically: {msg}"));
                            } else {
                                say(&mut last_note, format!("could not relaunch Discord automatically: {msg}"));
                            }
                        }
                    }
                } else if background {
                    dev_log(&e);
                } else {
                    say(&mut last_note, e);
                }
            }
        }
        if background {
            win::trim_working_set();
        }
        sleep_interruptible(Duration::from_millis(1500), &running);
    }

    if win::stop_requested() {
        if RESTORE_ON_EXIT.load(Ordering::SeqCst) && discord_running() {
            match restart_discord_normal() {
                Ok(()) => {
                    if !background {
                        println!("[dfn] Discord restarted normally — button, picker and debug port are gone.");
                    }
                }
                Err(e) => {
                    if !background {
                        eprintln!("[dfn] could not restart Discord automatically ({e}); run `dfn --restore` or restart Discord by hand.");
                    }
                }
            }
        } else if !RESTORE_ON_EXIT.load(Ordering::SeqCst) && !background {
            println!("[dfn] stopped. Debug port left open (`--no-restore`); run `dfn --restore` to close it.");
        }
    }
}

#[cfg(windows)]
extern "system" fn on_ctrl(_ctrl_type: u32) -> i32 {
    if RESTORE_ON_EXIT.load(Ordering::SeqCst) {
        println!("\n[dfn] stopping — restarting Discord normally so the debugging port closes…");
        match restart_discord_normal() {
            Ok(()) => println!("[dfn] Discord restarted normally — button, picker and debug port are gone."),
            Err(e) => println!(
                "[dfn] could not restart Discord automatically ({e}); run `dfn --restore` or restart Discord by hand."
            ),
        }
    } else {
        println!(
            "\n[dfn] stopped. The button keeps working until Discord reloads, and the debugging port stays open until Discord restarts (run `dfn --restore` to close it now)."
        );
    }
    std::process::exit(0);
}

/// Ctrl+C / closing the DFN window: restore Discord (unless --no-restore) and quit.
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

// ---------------------------------------------------------------------------
// Tiny Win32 helpers (console hide, single instance, stop event, trim RAM)
// ---------------------------------------------------------------------------

mod win {
    #[cfg(windows)]
    mod imp {
        use std::sync::atomic::{AtomicIsize, Ordering};

        type Handle = *mut core::ffi::c_void;
        static STOP_EVENT: AtomicIsize = AtomicIsize::new(0);

        #[link(name = "kernel32")]
        extern "system" {
            fn GetStdHandle(n_std_handle: u32) -> Handle;
            fn GetConsoleMode(handle: Handle, mode: *mut u32) -> i32;
            fn SetConsoleMode(handle: Handle, mode: u32) -> i32;
            fn GetConsoleWindow() -> Handle;
            fn GetConsoleProcessList(list: *mut u32, count: u32) -> u32;
            fn SetLastError(code: u32);
            fn GetLastError() -> u32;
            fn CreateMutexW(attrs: *mut core::ffi::c_void, initial: i32, name: *const u16) -> Handle;
            fn CloseHandle(handle: Handle) -> i32;
            fn CreateEventW(attrs: *mut core::ffi::c_void, manual: i32, initial: i32, name: *const u16) -> Handle;
            fn OpenEventW(access: u32, inherit: i32, name: *const u16) -> Handle;
            fn SetEvent(handle: Handle) -> i32;
            fn WaitForSingleObject(handle: Handle, ms: u32) -> u32;
            fn GetCurrentProcess() -> Handle;
            fn SetProcessWorkingSetSize(handle: Handle, min: usize, max: usize) -> i32;
        }

        // ShowWindow lives in user32.dll, not kernel32.dll. MSVC links each
        // `#[link]` library by name, so this must be its own block.
        #[link(name = "user32")]
        extern "system" {
            fn ShowWindow(hwnd: Handle, cmd: i32) -> i32;
        }

        fn wide(s: &str) -> Vec<u16> {
            s.encode_utf16().chain(std::iter::once(0)).collect()
        }

        pub(super) fn enable_vt() -> bool {
            let h = unsafe { GetStdHandle((-11i32) as u32) };
            if h.is_null() || h as isize == -1 {
                return false;
            }
            let mut mode: u32 = 0;
            if unsafe { GetConsoleMode(h, &mut mode) } == 0 {
                return false;
            }
            unsafe { SetConsoleMode(h, mode | 0x0004) != 0 }
        }

        pub(super) fn hide_own_console_if_alone() {
            let hwnd = unsafe { GetConsoleWindow() };
            if hwnd.is_null() {
                return;
            }
            let mut pids = [0u32; 2];
            let count = unsafe { GetConsoleProcessList(pids.as_mut_ptr(), 2) };
            if count == 1 {
                unsafe {
                    ShowWindow(hwnd, 0);
                }
            }
        }

        pub(super) struct InstanceGuard(Handle);
        impl Drop for InstanceGuard {
            fn drop(&mut self) {
                if !self.0.is_null() {
                    unsafe {
                        CloseHandle(self.0);
                    }
                }
            }
        }

        pub(super) fn acquire_single_instance() -> Result<Option<InstanceGuard>, String> {
            let name = wide("Local\\DFN_SingleInstance_v1");
            unsafe {
                SetLastError(0);
                let h = CreateMutexW(std::ptr::null_mut(), 0, name.as_ptr());
                if h.is_null() {
                    return Err(std::io::Error::last_os_error().to_string());
                }
                if GetLastError() == 183 {
                    CloseHandle(h);
                    return Ok(None);
                }
                Ok(Some(InstanceGuard(h)))
            }
        }

        pub(super) fn create_stop_event() {
            let name = wide("Local\\DFN_Stop_v1");
            let h = unsafe { CreateEventW(std::ptr::null_mut(), 1, 0, name.as_ptr()) };
            if !h.is_null() {
                STOP_EVENT.store(h as isize, Ordering::SeqCst);
            }
        }

        pub(super) fn stop_requested() -> bool {
            let h = STOP_EVENT.load(Ordering::SeqCst);
            if h == 0 {
                return false;
            }
            unsafe { WaitForSingleObject(h as Handle, 0) == 0 }
        }

        pub(super) fn request_stop() -> bool {
            let name = wide("Local\\DFN_Stop_v1");
            unsafe {
                let h = OpenEventW(0x0002, 0, name.as_ptr());
                if h.is_null() {
                    return false;
                }
                let ok = SetEvent(h) != 0;
                CloseHandle(h);
                ok
            }
        }

        pub(super) fn trim_working_set() {
            unsafe {
                SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
            }
        }
    }

    #[cfg(not(windows))]
    mod imp {
        pub(super) fn enable_vt() -> bool {
            true
        }
        pub(super) fn hide_own_console_if_alone() {}
        pub(super) struct InstanceGuard;
        pub(super) fn acquire_single_instance() -> Result<Option<InstanceGuard>, String> {
            Ok(Some(InstanceGuard))
        }
        pub(super) fn create_stop_event() {}
        pub(super) fn stop_requested() -> bool {
            false
        }
        pub(super) fn request_stop() -> bool {
            false
        }
        pub(super) fn trim_working_set() {}
    }

    pub fn enable_vt() -> bool {
        imp::enable_vt()
    }
    pub fn hide_own_console_if_alone() {
        imp::hide_own_console_if_alone()
    }
    pub fn stop_requested() -> bool {
        imp::stop_requested()
    }
    pub fn request_stop() -> bool {
        imp::request_stop()
    }
    pub fn trim_working_set() {
        imp::trim_working_set()
    }
    pub fn create_stop_event() {
        imp::create_stop_event()
    }

    pub struct InstanceGuard(#[allow(dead_code)] imp::InstanceGuard);
    pub struct StopEvent;

    pub fn acquire_single_instance() -> Result<Option<InstanceGuard>, String> {
        imp::acquire_single_instance().map(|g| g.map(InstanceGuard))
    }

    impl StopEvent {
        pub fn create() -> Self {
            create_stop_event();
            StopEvent
        }
    }
}

fn say(last: &mut String, msg: String) {
    if *last != msg {
        println!("[dfn] {msg}");
        *last = msg;
    }
}

fn print_help() {
    println!(
        "DFN — Discord Animated Emoji (Free) {}

USAGE:
  dfn                          Open the coloured DFN UI and attach to Discord
  dfn start [OPTIONS]          Same as `dfn`
  dfn stop                     Stop the running DFN (foreground or background)
                               and restart Discord normally
  dfn developer mode [on|off]  Toggle developer mode (shows a warning; verbose
                               diagnostics only — auto-send stays OFF)
  dfn developer-mode [on|off]  Same as `dfn developer mode`
  dfn help                     Show this help
  dfn version                  Show the version

OPTIONS:
  --port <PORT>     Attach to / relaunch Discord on this debugging port
                    (default: use 9222 if Discord already listens there, else
                    relaunch on a random loopback port)
  --relaunch        If Discord isn't listening, restart it with debugging on (default)
  --no-relaunch     Never touch Discord; just wait for it to become reachable
  --background      Run hidden in the background (used by Windows startup);
                    only one DFN process can run at a time
  --remove          Remove the DFN button from the running Discord and exit
  --restore         Restart Discord normally (closes the debugging port) and exit
  --no-restore      When DFN stops, leave Discord running with debugging on
  --yes             Skip the interactive first-run acknowledgement
  --no-color        Disable ANSI colours in the terminal
  -h, --help        Show this help
  -V, --version     Show the version

WHAT IT DOES:
  1. Finds the running Discord desktop client via the DevTools protocol.
  2. Injects a happy-face button at the end of the composer toolbar
     (next to GIF / Sticker / Emoji / Apps).
  3. Clicking it opens a picker with 8,000+ animated & static emojis from
     33 packs. Picking one inserts a masked markdown link ([.](cdn…)) into
     the message box. You press Enter yourself — DFN never sends messages.
  4. Keeps watching Discord and re-injects the button after reloads.
  5. When you stop DFN (Ctrl+C / close its window) it restarts Discord
     normally, so the debugging port is closed again.

SECURITY:
  - The debugging port is bound to 127.0.0.1 only: phones and other devices
    on your Wi-Fi/LAN cannot connect to it.
  - DFN relaunches Discord on a random loopback port (not 9222) and never
    passes --remote-allow-origins=*.
  - Still, any program running on THIS PC could use the open port while
    DFN runs. Stop DFN when you're done (or run --restore).

Project:
  https://github.com/sgdev-official/discord-free-nitro-animated-emoji",
        env!("CARGO_PKG_VERSION")
    );
}

/// Build the JavaScript source that carries the emoji index with it.
fn make_source() -> String {
    INJECT_JS.replacen("__IC_EMOJI_DATA__", EMOJI_DATA, 1)
}

fn sleep_interruptible(dur: Duration, running: &AtomicBool) {
    let start = Instant::now();
    while running.load(Ordering::SeqCst) && !win::stop_requested() && start.elapsed() < dur {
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
    // DFN launch always re-enables the button.
    cdp.eval("(function(){window.__dfnDisabled=false;window.__freeNitroHookDisabled=false;return 'ok'})()")?;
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
    // "on new document" registration added by earlier DFN runs.
    // The flag makes any still-running DFN instance back off (otherwise its
    // MutationObserver would simply put the button back); a fresh launch clears it.
    let res = cdp.eval(
        "(function(){window.__dfnDisabled=true;var h=window.__dfn;if(!h)return 'was not installed';return h.remove();})()",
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
        "[dfn] Discord isn't listening on port {port}. Start Discord with `--remote-debugging-port={port}` and run DFN again."
    );
    false
}

#[cfg(not(windows))]
fn relaunch_discord(_port: u16) -> Result<u16, String> {
    Err("automatic relaunch is only implemented for the Discord desktop client on Windows".into())
}

#[cfg(not(windows))]
fn restart_discord_normal() -> Result<(), String> {
    Err("automatic restart is only implemented for the Discord desktop client on Windows".into())
}

#[cfg(not(windows))]
fn discover_port() -> Option<u16> {
    None
}

#[cfg(windows)]
mod discord_app {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Command, Stdio};

    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> *mut std::ffi::c_void;
        fn Process32FirstW(snapshot: *mut std::ffi::c_void, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: *mut std::ffi::c_void, entry: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
    }

    fn process_running(image_lower: &str) -> bool {
        let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snap.is_null() || snap as isize == -1 {
            return false;
        }
        let mut entry: ProcessEntry32W = unsafe { std::mem::zeroed() };
        entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
        let mut found = false;
        let mut ok = unsafe { Process32FirstW(snap, &mut entry) } != 0;
        while ok {
            let len = entry.sz_exe_file.iter().position(|&c| c == 0).unwrap_or(entry.sz_exe_file.len());
            let name = String::from_utf16_lossy(&entry.sz_exe_file[..len]).to_ascii_lowercase();
            if name == image_lower {
                found = true;
                break;
            }
            ok = unsafe { Process32NextW(snap, &mut entry) } != 0;
        }
        unsafe {
            CloseHandle(snap);
        }
        found
    }

    pub fn any_running() -> bool {
        process_running("discord.exe") || process_running("discordptb.exe") || process_running("discordcanary.exe")
    }

    fn find() -> Result<(PathBuf, &'static str), String> {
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

    /// `%APPDATA%\<channel user-data dir>\DevToolsActivePort`: Chromium writes
    /// the loopback port it actually bound to (plus the browser WS path) here.
    fn active_port_file(channel: &str) -> Option<PathBuf> {
        let appdata = std::env::var_os("APPDATA")?;
        let dir = match channel {
            "DiscordPTB" => "discordptb",
            "DiscordCanary" => "discordcanary",
            _ => "discord",
        };
        Some(PathBuf::from(appdata).join(dir).join("DevToolsActivePort"))
    }

    fn read_active_port(channel: &str) -> Option<u16> {
        let text = std::fs::read_to_string(active_port_file(channel)?).ok()?;
        text.lines()
            .next()?
            .trim()
            .parse::<u16>()
            .ok()
            .filter(|p| *p > 0)
    }

    /// Port a previous relaunch left behind (only trusted if actually listening).
    pub fn discover_port() -> Option<u16> {
        for channel in ["Discord", "DiscordPTB", "DiscordCanary"] {
            if let Some(p) = read_active_port(channel) {
                if port_open(p) {
                    return Some(p);
                }
            }
        }
        None
    }

    /// Close every Discord process of this channel. Returns whether it was running.
    /// (A second launch would otherwise be swallowed by Discord's single-instance lock.)
    fn kill_running(image: &str) -> bool {
        let listed = Command::new("tasklist")
            .args(["/FI", &format!("IMAGENAME eq {image}"), "/NH"])
            .creation_flags(CREATE_NEW_PROCESS_GROUP)
            .output();
        let running = listed
            .map(|o| String::from_utf8_lossy(&o.stdout).to_ascii_lowercase().contains(&image.to_ascii_lowercase()))
            .unwrap_or(false);
        if running {
            let _ = Command::new("taskkill")
                .args(["/F", "/IM", image])
                .creation_flags(CREATE_NEW_PROCESS_GROUP)
                .output();
            std::thread::sleep(Duration::from_millis(1800));
        }
        running
    }

    fn spawn_detached(exe: &PathBuf, args: &[String]) -> Result<(), String> {
        Command::new(exe)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("could not start {}: {e}", exe.display()))
    }

    /// Kill Discord, start it with remote debugging bound to loopback, and
    /// return the port it listens on. `port == 0` asks Chromium to pick a
    /// random free loopback port (no guessing 9222, no `--remote-allow-origins`).
    pub fn relaunch(port: u16) -> Result<u16, String> {
        let (exe, channel) = find()?;
        let image = format!("{channel}.exe");
        if port == 0 {
            // Make sure a stale DevToolsActivePort from an earlier run can't be
            // mistaken for the new session's port.
            if let Some(p) = active_port_file(channel) {
                let _ = std::fs::remove_file(p);
            }
        }
        if kill_running(&image) {
            println!("[dfn] closing the running Discord ({image}) so it can restart with debugging on 127.0.0.1…");
        }
        spawn_detached(
            &exe,
            &[
                format!("--remote-debugging-port={port}"),
                // Explicit: the DevTools socket only ever listens on loopback.
                "--remote-debugging-address=127.0.0.1".to_string(),
            ],
        )?;

        // With --remote-debugging-port=0 Chromium picks a free loopback port
        // and writes it to DevToolsActivePort. Either way, wait until it's up.
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(45) {
            let chosen = if port == 0 { read_active_port(channel) } else { Some(port) };
            if let Some(p) = chosen {
                if port_open(p) {
                    // The page target may need a moment more after the port opens.
                    std::thread::sleep(Duration::from_millis(1200));
                    return Ok(p);
                }
            }
            std::thread::sleep(Duration::from_millis(350));
        }
        Err(if port == 0 {
            "Discord started, but its private debugging port never came up".to_string()
        } else {
            format!("Discord started, but its debug port {port} never came up")
        })
    }

    /// Kill Discord and start it again with no debug flags at all.
    pub fn restart_normal() -> Result<(), String> {
        let (exe, channel) = find()?;
        let image = format!("{channel}.exe");
        kill_running(&image);
        spawn_detached(&exe, &[])
    }
}

#[cfg(windows)]
fn relaunch_discord(port: u16) -> Result<u16, String> {
    discord_app::relaunch(port)
}

#[cfg(windows)]
fn restart_discord_normal() -> Result<(), String> {
    discord_app::restart_normal()
}

#[cfg(windows)]
fn discord_running() -> bool {
    discord_app::any_running()
}

#[cfg(not(windows))]
fn discord_running() -> bool {
    false
}

#[cfg(windows)]
fn discover_port() -> Option<u16> {
    discord_app::discover_port()
}
