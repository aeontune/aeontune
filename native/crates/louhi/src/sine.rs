//! Sines from a table

use aeon_dsp::math::sin;
use std::f64::consts::TAU;
use std::sync::OnceLock;

const SIZE: usize = 16_384;

pub type Table = [f64; SIZE + 1];

pub fn table() -> &'static Table {
    static TABLE: OnceLock<Box<Table>> = OnceLock::new();
    TABLE.get_or_init(|| {
        let values: Vec<f64> = (0..=SIZE)
            .map(|i| sin((TAU * i as f64) / SIZE as f64))
            .collect();
        values.into_boxed_slice().try_into().unwrap()
    })
}

/// The sine of a phase in turns. Its error is below -120 dB.
#[inline]
pub fn sine(table: &Table, turns: f64) -> f64 {
    let at = (turns - turns.floor()) * SIZE as f64;
    // A phase just below a whole turn can round up to the last place, which has no next one.
    let whole = (at as usize).min(SIZE - 1);
    table[whole] + (at - whole as f64) * (table[whole + 1] - table[whole])
}

/// Add a sine to a few samples. `turn` is its step in turns, `at` how many steps it has made before
/// the second sample, and the gain runs in a straight line. Only the first two samples are looked
/// up.
pub fn add_sine(table: &Table, bus: &mut [f64], turn: f64, at: f64, from: f64, to: f64) {
    let slope = (to - from) / bus.len() as f64;
    let twice = 2.0 * sine(table, turn + 0.25);
    let mut before = sine(table, turn * (at - 1.0));
    let mut now = sine(table, turn * at);
    let mut level = from + slope;
    for sample in bus {
        *sample += level * before;
        level += slope;
        let next = twice * now - before;
        before = now;
        now = next;
    }
}
