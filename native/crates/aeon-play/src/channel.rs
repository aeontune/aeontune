//! The chain of a track or a group: filter, low cut, equalizer, trim, inserts, width, fader and
//! pan, as `client/channel-strip.ts` builds it

use crate::block::Block;
use crate::glide::Glide;
use crate::inserts::{Insert, Stage, level};
use crate::lanes::{Lane, Timing, mono_trim, pan_of_lane, trim_lane};
use crate::nodes::{Biquad, Shape, pan};
use aeon_dsp::math::{cos, exp, pow};
use aeon_project::{
    Automation, Effect, EqBand, Filter, FilterLanes, FilterMode, Group, Tone, Track, lane_of_pan,
};
use std::f64::consts::PI;

const MAX_RESONANCE_DB: f64 = 18.0;
/// The share of the rate that no filter goes above
const HIGHEST: f64 = 0.45;
/// The time constant of a low cut that opens or closes, in seconds
const SWITCH: f64 = 0.005;
/// A switch this close to its place is there.
const THERE: f64 = 1e-6;
/// Filters of the steepest low cut
const MAX_CUTS: usize = 4;

/// The bands of the equalizer as they are before they are touched, with the width of the bells
const BANDS: [(Shape, f64, f64); 4] = [
    (Shape::LowShelf, 100.0, 1.0),
    (Shape::Peaking, 300.0, 1.0),
    (Shape::Peaking, 3000.0, 1.0),
    (Shape::HighShelf, 8000.0, 1.0),
];

/// The settings of a channel, worked out for the player
#[derive(Clone, Debug, PartialEq)]
pub struct Settings {
    pub filter: Option<Filter>,
    cutoff: Lane,
    resonance: Lane,
    /// The cutoff of the low cut from 0 to 1, its lane and its slope, if it is ever heard
    cut: Option<(f64, Lane, u8)>,
    /// Frequency, gain and width of each band
    eq: [[f64; 3]; 4],
    eq_on: bool,
    trim: f64,
    gain: f64,
    volume: Lane,
    pan: f64,
    pan_lane: Lane,
    trim_lane: Lane,
    pub inserts: Vec<Insert>,
    /// Frames that the inserts are late by
    pub late: usize,
}

/// What a track and a group have in common
pub struct Source<'a> {
    pub gain: f64,
    pub trim_db: Option<f64>,
    pub pan: f64,
    pub filter: Option<Filter>,
    pub filter_lanes: FilterLanes,
    pub tone: Option<Tone>,
    pub effects: &'a [Effect],
    pub automation: &'a Automation,
}

impl<'a> Source<'a> {
    pub fn track(track: &'a Track) -> Self {
        Self {
            gain: track.gain,
            trim_db: track.trim_db,
            pan: track.pan,
            filter: track.played_filter(),
            filter_lanes: track.filter_lanes(),
            tone: track.tone,
            effects: &track.effects,
            automation: &track.automation,
        }
    }

    pub fn group(group: &'a Group) -> Self {
        Self {
            gain: group.gain,
            trim_db: group.trim_db,
            pan: group.pan,
            filter: aeon_project::group_filter(group),
            filter_lanes: FilterLanes::PLAIN,
            tone: group.tone,
            effects: &group.effects,
            automation: &group.automation,
        }
    }
}

pub fn lane(automation: &Automation, name: &str) -> Lane {
    automation
        .get(name)
        .map(|x| Lane::new(x))
        .unwrap_or_default()
}

impl Settings {
    /// @param silent By its own mute or by the solo of another channel
    pub fn new(
        source: &Source,
        silent: bool,
        rate: f64,
        find: impl Fn(&str) -> Option<usize>,
    ) -> Self {
        let tone = source.tone.unwrap_or_default();
        let base = tone.low_cut.map_or(0.0, |cut| cut.cutoff);
        let cut_lane = lane(source.automation, "lowCut");
        let cuts = !tone.bypass && (base > 0.0 || cut_lane.rises());
        let slope = tone.low_cut.map_or(24, |cut| cut.slope);
        let eq = tone.eq.unwrap_or_default();
        let bands = [eq.low, eq.low_mid, eq.high_mid, eq.high];
        let mut inserts: Vec<Insert> = source
            .effects
            .iter()
            .map(|effect| Insert::new(effect, &find))
            .collect();
        inserts.extend(Insert::width(&tone));
        let pan_lane = lane(source.automation, "pan");
        Self {
            filter: source.filter.filter(|filter| filter.enabled),
            cutoff: lane(source.automation, source.filter_lanes.cutoff),
            resonance: lane(source.automation, source.filter_lanes.resonance),
            cut: cuts.then_some((base, cut_lane, slope)),
            eq: std::array::from_fn(|index| {
                let (_, hz, q) = BANDS[index];
                let plain = EqBand {
                    hz,
                    gain_db: 0.0,
                    q: None,
                };
                let band = bands[index].unwrap_or(plain);
                [
                    band.hz.min(rate * HIGHEST),
                    band.gain_db,
                    band.q.unwrap_or(q),
                ]
            }),
            eq_on: !tone.bypass && bands.iter().flatten().any(|band| band.gain_db != 0.0),
            trim: level(source.trim_db.unwrap_or(0.0)),
            gain: if silent { 0.0 } else { source.gain },
            volume: if silent {
                Lane::default()
            } else {
                lane(source.automation, "volume")
            },
            pan: source.pan,
            trim_lane: trim_lane(&pan_lane),
            pan_lane,
            late: inserts.iter().map(|insert| insert.latency(rate)).sum(),
            inserts,
        }
    }

    /// Whether the state of a channel can go on with these settings without a click
    pub fn follows(&self, other: &Self) -> bool {
        let slope = |x: &Self| x.cut.as_ref().map(|(_, _, slope)| *slope);
        let same_slope = match (slope(self), slope(other)) {
            (Some(a), Some(b)) => a == b,
            _ => true,
        };
        let mode = |x: &Self| x.filter.map(|filter| filter.mode);
        let same_mode = match (mode(self), mode(other)) {
            (Some(a), Some(b)) => a == b,
            _ => true,
        };
        let pairs = self.inserts.iter().zip(&other.inserts);
        same_slope
            && same_mode
            && self.inserts.len() == other.inserts.len()
            && pairs.clone().all(|(a, b)| a.follows(b) && a.key == b.key)
    }
}

/// The state of a channel, without its inserts
pub struct Strip {
    rate: f64,
    filter: Biquad,
    filter_on: Glide,
    cutoff: Glide,
    resonance: Glide,
    cuts: [Biquad; MAX_CUTS],
    cut_at: Glide,
    /// How far the low cut is closed, from 0 to 1, once it has sounded
    cut_closed: Option<f64>,
    bands: [Biquad; 4],
    band_settings: [[Glide; 3]; 4],
    eq_on: Glide,
    trim: Glide,
    gain: Glide,
    pan: Glide,
    mono_trim: Glide,
}

impl Strip {
    pub fn new(rate: f64) -> Self {
        let glide = Glide::new(rate);
        Self {
            rate,
            filter: Biquad::new(Shape::LowPass, rate),
            filter_on: glide,
            cutoff: glide,
            resonance: glide,
            cuts: std::array::from_fn(|_| Biquad::new(Shape::HighPass, rate)),
            cut_at: glide,
            cut_closed: None,
            bands: BANDS.map(|(shape, ..)| Biquad::new(shape, rate)),
            band_settings: [[glide; 3]; 4],
            eq_on: glide,
            trim: glide,
            gain: glide,
            pan: glide,
            mono_trim: glide,
        }
    }

    fn glides(&mut self) -> impl Iterator<Item = &mut Glide> {
        [
            &mut self.filter_on,
            &mut self.cutoff,
            &mut self.resonance,
            &mut self.cut_at,
            &mut self.eq_on,
            &mut self.trim,
            &mut self.gain,
            &mut self.pan,
            &mut self.mono_trim,
        ]
        .into_iter()
        .chain(self.band_settings.iter_mut().flatten())
    }

    /// The settings have changed.
    pub fn change(&mut self) {
        self.glides().for_each(Glide::change);
    }

    pub fn reset(&mut self) {
        self.glides().for_each(Glide::reset);
        self.cut_closed = None;
        let filters = self.cuts.iter_mut().chain(&mut self.bands);
        filters.chain([&mut self.filter]).for_each(Biquad::reset);
    }

    /// From the input to what the inserts and the sidechains of others hear. `filtered` is what
    /// plays in behind the filter.
    pub fn front(
        &mut self,
        block: &mut Block,
        filtered: Option<&Block>,
        settings: &Settings,
        timing: &Timing,
        time: f64,
    ) {
        self.run_filter(block, settings, timing, time);
        if let Some(filtered) = filtered {
            block.add(filtered);
        }
        self.run_cut(block, settings, timing, time);
        self.run_eq(block, settings);
        scale(block, &mut self.trim, settings.trim);
    }

    fn run_filter(&mut self, block: &mut Block, settings: &Settings, timing: &Timing, time: f64) {
        let wanted = f64::from(settings.filter.is_some());
        if wanted == 0.0 && (self.filter_on.settled(0.0) || self.filter_on.is_new()) {
            self.filter_on.next(0.0);
            return;
        }
        if let Some(filter) = settings.filter {
            self.filter.set_shape(match filter.mode {
                FilterMode::LowPass => Shape::LowPass,
                FilterMode::HighPass => Shape::HighPass,
            });
        }
        let base = settings.filter.unwrap_or(Filter::OPEN);
        let cutoff = settings.cutoff.read(timing, time, self.rate, base.cutoff);
        let resonance = settings
            .resonance
            .read(timing, time, self.rate, base.resonance);
        let top = (self.rate * HIGHEST).min(20_000.0) / 80.0;
        let mut tuned = (f64::NAN, f64::NAN);
        block.each(|frame, left, right| {
            // While the filter fades out it stays where it was.
            let at = if settings.filter.is_some() {
                (
                    self.cutoff.next(cutoff[frame]),
                    self.resonance.next(resonance[frame]),
                )
            } else {
                tuned
            };
            if at != tuned && !at.0.is_nan() {
                tuned = at;
                let hz = 80.0 * pow(top, at.0);
                self.filter.tune(hz, at.1 * MAX_RESONANCE_DB, 0.0);
            }
            let wet = [self.filter.next(0, *left), self.filter.next(1, *right)];
            mix(left, right, wet, self.filter_on.next(wanted));
        });
    }

    fn run_cut(&mut self, block: &mut Block, settings: &Settings, timing: &Timing, time: f64) {
        let Some((base, lane, slope)) = &settings.cut else {
            let Some(closed) = self.cut_closed.as_mut().filter(|closed| **closed > 0.0) else {
                return;
            };
            // It was taken away while it was heard, so it opens where it stands.
            let step = exp(-1.0 / (SWITCH * self.rate));
            let cuts = &mut self.cuts;
            block.each(|_, left, right| {
                *closed = if *closed < THERE { 0.0 } else { *closed * step };
                let wet = through(cuts, [*left, *right]);
                mix(left, right, wet, *closed);
            });
            return;
        };
        let order = usize::from(slope / 6);
        let cuts = &mut self.cuts[..order / 2];
        let cutoffs = lane.read(timing, time, self.rate, *base);
        let step = exp(-1.0 / (SWITCH * self.rate));
        // The resonances of a Butterworth filter
        let mut resonances = [0.0; MAX_CUTS];
        for (index, q) in resonances[..order / 2].iter_mut().enumerate() {
            let angle = PI * (2 * index + 1) as f64 / (2 * order) as f64;
            *q = 20.0 * libm::log10(1.0 / (2.0 * cos(angle)));
        }
        let mut tuned = f64::NAN;
        block.each(|frame, left, right| {
            let cutoff = self.cut_at.next(cutoffs[frame]);
            if cutoff != tuned {
                tuned = cutoff;
                let hz = (10.0 * pow(1000.0, cutoff)).min(self.rate * HIGHEST);
                for (filter, q) in cuts.iter_mut().zip(resonances) {
                    filter.tune(hz, q, 0.0);
                }
            }
            let open = if lane.is_empty() {
                *base == 0.0
            } else {
                let tick = timing.tick(time + frame as f64 / self.rate);
                lane.rests_at_zero(tick, *base)
            };
            let wanted = if open { 0.0 } else { 1.0 };
            let closed = self.cut_closed.get_or_insert(wanted);
            *closed = wanted + (*closed - wanted) * step;
            if (*closed - wanted).abs() < THERE {
                *closed = wanted;
            }
            let wet = through(cuts, [*left, *right]);
            mix(left, right, wet, *closed);
        });
    }

    fn run_eq(&mut self, block: &mut Block, settings: &Settings) {
        let wanted = f64::from(settings.eq_on);
        if !settings.eq_on && (self.eq_on.settled(0.0) || self.eq_on.is_new()) {
            self.eq_on.next(0.0);
            return;
        }
        block.each(|_, left, right| {
            let mut wet = [*left, *right];
            let bands = self.bands.iter_mut().zip(&mut self.band_settings);
            for ((filter, glides), values) in bands.zip(&settings.eq) {
                let [hz, gain, q] = glides;
                filter.tune(hz.next(values[0]), q.next(values[2]), gain.next(values[1]));
                wet = [filter.next(0, wet[0]), filter.next(1, wet[1])];
            }
            mix(left, right, wet, self.eq_on.next(wanted));
        });
    }

    /// From the inserts to the place of the channel in the mix.
    pub fn back<'a>(
        &mut self,
        block: &mut Block,
        stages: impl Iterator<Item = &'a mut Stage>,
        settings: &Settings,
        keys: &[Block],
        timing: &Timing,
        time: f64,
    ) {
        let mut widened = false;
        let mut follows_pan = false;
        for (stage, insert) in stages.zip(&settings.inserts) {
            follows_pan |= stage.widens();
            widened |= stage.process(block, insert, keys);
        }
        // The fader and the pan stand behind the inserts, so their lanes are as late as those are.
        let timing = timing.later(settings.late as f64 / self.rate);
        if follows_pan {
            let base = mono_trim(settings.pan);
            let lane = &settings.trim_lane;
            let trims = lane.read(&timing, time, self.rate, base);
            block.each(|frame, left, right| {
                let trim = self.mono_trim.next(trims[frame]);
                if widened {
                    let gain = 1.0 + (trim - 1.0) as f32;
                    *left *= gain;
                    *right *= gain;
                }
            });
        }
        if settings.volume.is_empty() {
            scale(block, &mut self.gain, settings.gain);
        } else {
            let volume = settings
                .volume
                .read(&timing, time, self.rate, settings.gain);
            block.each(|frame, left, right| {
                let gain = self.gain.next(volume[frame]) as f32;
                *left *= gain;
                *right *= gain;
            });
        }
        let base = lane_of_pan(settings.pan);
        let mut pans = settings.pan_lane.read(&timing, time, self.rate, base);
        if settings.pan_lane.is_empty() {
            pans.fill(settings.pan);
        } else {
            pans = pans.map(pan_of_lane);
        }
        pans = pans.map(|wanted| self.pan.next(wanted));
        pan(block, &pans);
    }
}

fn through(filters: &mut [Biquad], frame: [f32; 2]) -> [f32; 2] {
    filters.iter_mut().fold(frame, |[left, right], filter| {
        [filter.next(0, left), filter.next(1, right)]
    })
}

/// Blend a sound with what a part makes of it. At zero the samples stay as they came.
#[inline]
fn mix(left: &mut f32, right: &mut f32, wet: [f32; 2], share: f64) {
    if share == 1.0 {
        [*left, *right] = wet;
    } else if share > 0.0 {
        let (dry, share) = ((1.0 - share) as f32, share as f32);
        *left = *left * dry + wet[0] * share;
        *right = *right * dry + wet[1] * share;
    }
}

fn scale(block: &mut Block, glide: &mut Glide, wanted: f64) {
    if wanted == 1.0 && glide.settled(1.0) {
        return;
    }
    block.each(|_, left, right| {
        let gain = glide.next(wanted) as f32;
        *left *= gain;
        *right *= gain;
    });
}
