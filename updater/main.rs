#![windows_subsystem = "windows"]

use std::ffi::c_void;
use std::{
    env,
    fs::{self, File},
    io::{self, Read, Write},
    os::windows::{io::FromRawHandle, process::CommandExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::mpsc,
    thread,
    time::{Duration, SystemTime},
};

const PACKAGE: &str = "@lkucharski/skill-installer@latest";
const INTERVAL: Duration = Duration::from_secs(12 * 3600);
const CREATE_NO_WINDOW: u32 = 0x08000000;
type Handle = *mut c_void;

#[link(name = "kernel32")]
extern "system" {
    fn CreateNamedPipeW(
        name: *const u16,
        access: u32,
        mode: u32,
        instances: u32,
        out_size: u32,
        in_size: u32,
        timeout: u32,
        security: Handle,
    ) -> Handle;
    fn ConnectNamedPipe(pipe: Handle, overlap: Handle) -> i32;
    fn DisconnectNamedPipe(pipe: Handle) -> i32;
    fn FlushFileBuffers(pipe: Handle) -> i32;
    fn WaitNamedPipeW(name: *const u16, timeout: u32) -> i32;
}

fn channel(key: &str) -> Vec<u16> {
    format!(r"\\.\pipe\skill-installer-{key}")
        .encode_utf16()
        .chain([0])
        .collect()
}

fn executable(name: &str) -> Option<PathBuf> {
    env::split_paths(&env::var_os("PATH")?)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|p| p.is_file())
}

fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    cmd.creation_flags(CREATE_NO_WINDOW).stdin(Stdio::null());
    cmd
}

fn update(home: &Path, log: &Path) -> io::Result<()> {
    fs::create_dir_all(log.parent().unwrap())?;
    let mut out = File::create(log)?;
    writeln!(
        out,
        "Started (Unix seconds): {}",
        SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs()
    )?;
    let chub = executable("chub.exe").filter(|p| {
        command(p)
            .args(["bunx", "--bun", "--version"])
            .output()
            .is_ok_and(|r| r.status.success())
    });
    let result = (|| -> io::Result<_> {
        let mut cmd = if let Some(path) = chub {
            writeln!(out, "chub bunx --bun {PACKAGE}")?;
            let mut c = command(&path);
            c.args(["bunx", "--bun", PACKAGE]);
            c
        } else {
            writeln!(out, "npx -y --prefer-online {PACKAGE}")?;
            let path = executable("npx.cmd")
                .or_else(|| executable("npx.exe"))
                .ok_or_else(|| {
                    io::Error::new(
                        io::ErrorKind::NotFound,
                        "Neither chub bunx nor npx is available",
                    )
                })?;
            let mut c = command(&path);
            c.args(["-y", "--prefer-online", PACKAGE]);
            c
        };
        // Keep user-supplied paths out of command scripts, including npx.cmd.
        cmd.current_dir(home)
            .args(["--home", ".", "update"])
            .stdout(out.try_clone()?)
            .stderr(out.try_clone()?)
            .status()
    })();
    match result {
        Ok(status) => writeln!(out, "Exit code: {}", status.code().unwrap_or(-1)),
        Err(err) => writeln!(out, "Launch failed: {err}"),
    }
}

fn main() -> io::Result<()> {
    let id = env::args().nth(1).unwrap_or_default();
    if id.len() != 32 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let exe = env::current_exe()?;
    let home = exe.parent().unwrap().to_owned();
    let log = env::var_os("LOCALAPPDATA")
        .map(|dir| PathBuf::from(dir).join("Temp"))
        .unwrap_or_else(env::temp_dir)
        .join("skill-installer")
        .join(&id)
        .join("auto-update.log");
    let name = channel(&format!("updater-{id}"));
    // One local, duplex instance. Windows releases the handle on exit.
    let handle = unsafe {
        CreateNamedPipeW(
            name.as_ptr(),
            3 | 0x80000,
            8,
            1,
            4096,
            128,
            0,
            std::ptr::null_mut(),
        )
    };
    if handle as isize == -1 {
        return Err(io::Error::last_os_error());
    }
    let mut pipe = unsafe { File::from_raw_handle(handle) };
    let (stop, rx) = mpsc::channel();
    let worker = thread::spawn(move || {
        // The enabling command briefly holds the same lock as update.
        let lock = channel(&id);
        for _ in 0..100 {
            if unsafe { WaitNamedPipeW(lock.as_ptr(), 1) } == 0
                && io::Error::last_os_error().raw_os_error() == Some(2)
            {
                break;
            }
            if rx.recv_timeout(Duration::from_millis(50)).is_ok() {
                return;
            }
        }
        loop {
            let _ = update(&home, &log);
            if rx.recv_timeout(INTERVAL).is_ok() {
                break;
            }
        }
    });
    loop {
        if unsafe { ConnectNamedPipe(handle, std::ptr::null_mut()) } == 0
            && io::Error::last_os_error().raw_os_error() != Some(535)
        {
            unsafe { DisconnectNamedPipe(handle) };
            continue;
        }
        let mut msg = [0u8; 1];
        let quit = pipe.read_exact(&mut msg).is_ok() && msg[0] == b'Q';
        if quit {
            let _ = stop.send(());
        }
        if pipe.write_all(b"OK").is_ok() {
            unsafe { FlushFileBuffers(handle) };
        }
        unsafe { DisconnectNamedPipe(handle) };
        if quit {
            break;
        }
    }
    let _ = worker.join();
    Ok(())
}
