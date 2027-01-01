//! AeonTune around the web studio, in the web view of the system.

#[cfg(feature = "checks")]
mod checks;

use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{WebviewUrl, WebviewWindowBuilder};

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(feature = "checks")]
    let builder = checks::commands(builder);
    builder
        .setup(|app| {
            #[cfg(feature = "checks")]
            if checks::open(app)? {
                return Ok(());
            }
            WebviewWindowBuilder::new(app, "studio", WebviewUrl::App("index.html".into()))
                .title("AeonTune")
                .inner_size(1440.0, 900.0)
                // Otherwise WebKit stops the timer that queues the notes of a hidden window.
                .background_throttling(BackgroundThrottlingPolicy::Disabled)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the window of AeonTune opens");
}
