//! Audio devices. `Control` knows them only through `Backend`, so that tests can pull a plug.

use crate::callback::Callback;
use crate::shared::Shared;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{ErrorKind, SampleFormat};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::sync::mpsc::Sender;

/// A device that plays sound
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeviceInfo {
    /// Stays the same when the app or the computer starts again
    pub id: String,
    pub name: String,
}

/// What can happen to a device that plays
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trouble {
    /// It is gone.
    Gone,
    /// The system plays through another one now.
    Moved,
    /// Its settings changed, such as the sample rate.
    Changed,
}

/// Makes the callback for the sample rate and the channels of a device
pub(crate) type Start<'a> = &'a mut dyn FnMut(f64, usize) -> Callback;
/// Tells `Control` of trouble
pub(crate) type Report = Sender<Trouble>;

pub(crate) trait Backend {
    type Stream;
    fn outputs(&self) -> Vec<DeviceInfo>;
    fn default_output(&self) -> Option<DeviceInfo>;
    /// Open the device with this ID, or without one the one that the system uses. It starts at
    /// once.
    fn open(
        &self,
        id: Option<&str>,
        start: Start,
        report: Report,
        shared: Arc<Shared>,
    ) -> Result<(Self::Stream, f64), String>;
    /// Rest, or go on.
    fn rest(&self, stream: &Self::Stream, rest: bool) -> Result<(), String>;
}

/// The devices of this computer
#[derive(Clone, Copy, Debug, Default)]
pub struct System;

fn info(device: &cpal::Device) -> Option<DeviceInfo> {
    Some(DeviceInfo {
        id: device.id().ok()?.to_string(),
        name: device.description().ok()?.name().to_owned(),
    })
}

impl Backend for System {
    type Stream = cpal::Stream;

    fn outputs(&self) -> Vec<DeviceInfo> {
        let devices = cpal::default_host().output_devices();
        devices.map_or_else(
            |_| Vec::new(),
            |found| found.filter_map(|x| info(&x)).collect(),
        )
    }

    fn default_output(&self) -> Option<DeviceInfo> {
        info(&cpal::default_host().default_output_device()?)
    }

    fn open(
        &self,
        id: Option<&str>,
        start: Start,
        report: Report,
        shared: Arc<Shared>,
    ) -> Result<(cpal::Stream, f64), String> {
        let host = cpal::default_host();
        let device = match id {
            Some(id) => {
                let id = id.parse().map_err(|error: cpal::Error| error.to_string())?;
                host.device_by_id(&id)
            }
            None => host.default_output_device(),
        };
        let device = device.ok_or("There is no device to play through.")?;
        let settings = device
            .default_output_config()
            .map_err(|error| error.to_string())?;
        // The settings stay as they are, because other apps use the device too.
        if settings.sample_format() != SampleFormat::F32 {
            return Err(format!(
                "The device wants samples as {}, which AeonTune cannot give.",
                settings.sample_format()
            ));
        }
        let config = settings.config();
        let rate = f64::from(config.sample_rate);
        let mut callback = start(rate, usize::from(config.channels));
        let stream = device
            .build_output_stream::<f32, _, _>(
                config,
                move |output, info| {
                    let times = info.timestamp();
                    let delay = times.playback.duration_since(times.callback);
                    callback.fill(output, delay.as_secs_f64());
                },
                move |error| {
                    let trouble = match error.kind() {
                        // This one comes on the audio thread.
                        ErrorKind::Xrun => {
                            shared.late.fetch_add(1, Ordering::Relaxed);
                            return;
                        }
                        ErrorKind::RealtimeDenied => return,
                        ErrorKind::DeviceChanged => Trouble::Moved,
                        ErrorKind::StreamInvalidated => Trouble::Changed,
                        _ => Trouble::Gone,
                    };
                    let _ = report.send(trouble);
                },
                None,
            )
            .map_err(|error| error.to_string())?;
        stream.play().map_err(|error| error.to_string())?;
        Ok((stream, rate))
    }

    fn rest(&self, stream: &cpal::Stream, rest: bool) -> Result<(), String> {
        let done = if rest { stream.pause() } else { stream.play() };
        done.map_err(|error| error.to_string())
    }
}
