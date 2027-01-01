//! Lets a page run checks in the web view of the app: it renders a song with the code of the
//! studio, or plays one while its window is hidden. `AEONTUNE_CHECK` is the job as JSON.

use std::{env, fs, path::PathBuf};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{App, AppHandle, Builder, Manager, WebviewUrl, WebviewWindowBuilder, Wry};

fn job() -> Option<serde_json::Value> {
    serde_json::from_str(&env::var("AEONTUNE_CHECK").ok()?).ok()
}

fn path(name: &str) -> Result<PathBuf, String> {
    let job = job().ok_or("There is no job")?;
    let path = job[name]
        .as_str()
        .ok_or_else(|| format!("The job has no {name}"))?;
    Ok(path.into())
}

#[tauri::command]
fn check_job() -> Option<serde_json::Value> {
    job()
}

#[tauri::command]
fn check_project() -> Result<Response, String> {
    let bytes = fs::read(path("project")?).map_err(|error| error.to_string())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn check_file(request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("A file is sent as bytes".into());
    };
    let name = request
        .headers()
        .get("x-name")
        .and_then(|x| x.to_str().ok());
    let name = percent_encoding::percent_decode_str(name.ok_or("The file has no name")?)
        .decode_utf8_lossy()
        .replace(['/', '\\'], "-");
    fs::write(path("out")?.join(name + ".wav"), bytes).map_err(|error| error.to_string())
}

#[tauri::command]
fn check_log(text: String) {
    println!("{text}");
}

#[tauri::command]
fn check_window(app: AppHandle, shown: bool) -> Result<(), String> {
    let window = app.get_webview_window("check").ok_or("No window")?;
    if shown { window.show() } else { window.hide() }.map_err(|error| error.to_string())
}

#[tauri::command]
fn check_end(app: AppHandle, code: i32) {
    app.exit(code);
}

pub fn commands(builder: Builder<Wry>) -> Builder<Wry> {
    builder.invoke_handler(tauri::generate_handler![
        check_job,
        check_project,
        check_file,
        check_log,
        check_window,
        check_end
    ])
}

/// Opens the page of the job in place of the studio. False without a job.
pub fn open(app: &mut App) -> tauri::Result<bool> {
    let Some(job) = job() else {
        return Ok(false);
    };
    // The checks need no place in the Dock and take no focus.
    #[cfg(target_os = "macos")]
    app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    let policy = match job["throttling"].as_str() {
        Some("suspend") => BackgroundThrottlingPolicy::Suspend,
        _ => BackgroundThrottlingPolicy::Disabled,
    };
    let page = job["page"]
        .as_str()
        .unwrap_or("desktop/tauri/checks/checks.html");
    WebviewWindowBuilder::new(app, "check", WebviewUrl::App(page.into()))
        .title("AeonTune check")
        .inner_size(1440.0, 900.0)
        .visible(job["shown"].as_bool().unwrap_or(false))
        .focused(false)
        .background_throttling(policy)
        .initialization_script(job["script"].as_str().unwrap_or(""))
        .build()?;
    Ok(true)
}
