//! Which part of the song the timeline shows, and where a place of it is on the screen. The rules
//! are those of `client/timeline-zoom.ts` and `client/play-marker.tsx`.

pub const MIN_BAR: f32 = 8.0;
pub const MAX_BAR: f32 = 512.0;
/// Empty bars behind the end of the song
const SPARE: u32 = 8;
/// Narrower beats than this are too close to tell apart, so the marker goes to bars.
const MIN_BEAT: f32 = 6.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct View {
    /// Pixels of a bar
    pub bar_width: f32,
    pub left: f32,
    pub top: f32,
    /// The size of the lanes on the screen, without the ruler and the names
    pub width: f32,
    pub height: f32,
    /// Bars that can be shown
    pub bars: u32,
    /// The height of all lanes
    pub content: f32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Edge {
    Left,
    Right,
}

impl View {
    /// A view of the start of a song with so many bars
    pub fn of(bars: u32, content: f32) -> Self {
        Self {
            bar_width: 64.0,
            left: 0.0,
            top: 0.0,
            width: 0.0,
            height: 0.0,
            bars: bars + SPARE,
            content,
        }
    }

    fn limit(&mut self) {
        let widest = (self.bars as f32 * self.bar_width - self.width).max(0.0);
        self.left = self.left.clamp(0.0, widest);
        self.top = self.top.clamp(0.0, (self.content - self.height).max(0.0));
    }

    pub fn resize(&mut self, width: f32, height: f32) {
        (self.width, self.height) = (width.max(1.0), height.max(1.0));
        self.limit();
    }

    /// Move the view by so many pixels.
    pub fn scroll(&mut self, x: f32, y: f32) {
        (self.left, self.top) = (self.left + x, self.top + y);
        self.limit();
    }

    /// The first and the last bar that can be seen, counted from 0
    pub fn shown(&self) -> (f32, f32) {
        let first = self.left / self.bar_width;
        let last = first + self.width / self.bar_width;
        (first, last.min(self.bars as f32))
    }

    /// Set the width of a bar, and keep a bar at its distance from the left edge of the lanes.
    fn show(&mut self, bar_width: f32, bar: f32, x: f32) {
        self.bar_width = bar_width.clamp(MIN_BAR, MAX_BAR).round();
        self.left = bar * self.bar_width - x;
        self.limit();
    }

    /// Zoom around a place, which stays where it is.
    pub fn zoom_at(&mut self, factor: f32, x: f32) {
        let bar = (self.left + x) / self.bar_width;
        let next = self.bar_width * factor;
        // A slow pinch still gets somewhere from one whole pixel to the next.
        let next = if factor > 1.0 {
            next.max(self.bar_width + 1.0)
        } else if factor < 1.0 {
            next.min(self.bar_width - 1.0)
        } else {
            next
        };
        self.show(next, bar, x);
    }

    /// Zoom around the middle, or around the start of the song while it is in view.
    pub fn zoom(&mut self, factor: f32) {
        let x = if self.left > 0.0 {
            self.width / 2.0
        } else {
            0.0
        };
        self.zoom_at(factor, x);
    }

    /// Move one edge of the view to a bar. The other edge stays.
    pub fn stretch(&mut self, edge: Edge, bar: f32) {
        let (start, end) = self.shown();
        let wanted = match edge {
            Edge::Left => end - bar,
            Edge::Right => bar - start,
        };
        let width = self.width / wanted.max(self.width / MAX_BAR);
        match edge {
            Edge::Left => self.show(width, end, self.width),
            Edge::Right => self.show(width, start, 0.0),
        }
    }

    /// Show a place in the middle where it is out of sight.
    pub fn center(&mut self, bar: f32) {
        self.left = bar * self.bar_width - self.width / 2.0;
        self.limit();
    }

    /// The step of the play marker: a beat, or a bar where the beats are narrow
    pub fn step(&self, bar: u32) -> u32 {
        if self.bar_width / 4.0 >= MIN_BEAT {
            bar / 4
        } else {
            bar
        }
    }

    /// The tick under a place of the ruler, on a beat or a bar and inside the song
    pub fn tick(&self, x: f32, bar: u32, duration: u32) -> u32 {
        let step = self.step(bar);
        let steps = (self.left + x) / self.bar_width * bar as f32 / step as f32;
        (steps.round().max(0.0) as u32 * step).min(last(step, duration))
    }
}

/// The last place of the marker that still plays
pub fn last(step: u32, duration: u32) -> u32 {
    duration.saturating_sub(1) / step * step
}

/// A place in the song as its bar and beat, counted from 1
pub fn bar_and_beat(tick: f64, bar: u32) -> (u32, u32) {
    let (tick, beat) = (tick as u32, bar / 4);
    (tick / bar + 1, tick / beat % 4 + 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BAR: u32 = 1920;

    fn view(bar_width: f32) -> View {
        let mut view = View::of(52, 700.0);
        view.resize(1000.0, 400.0);
        view.bar_width = bar_width;
        view
    }

    #[test]
    fn a_zoom_keeps_the_place_under_the_pointer() {
        let mut view = view(64.0);
        view.scroll(640.0, 0.0);
        let bar = (view.left + 300.0) / view.bar_width;
        view.zoom_at(2.0, 300.0);
        assert_eq!(view.bar_width, 128.0);
        assert_eq!((view.left + 300.0) / view.bar_width, bar);
        for _ in 0..99 {
            view.zoom_at(1.001, 300.0);
        }
        assert_eq!(view.bar_width, 227.0);
        view.zoom_at(100.0, 0.0);
        assert_eq!(view.bar_width, MAX_BAR);
        view.zoom_at(0.0001, 0.0);
        assert_eq!((view.bar_width, view.left), (MIN_BAR, 0.0));
    }

    #[test]
    fn a_zoom_keeps_the_start_or_the_middle() {
        let mut view = view(64.0);
        view.zoom(2.0);
        assert_eq!((view.bar_width, view.left), (128.0, 0.0));
        view.scroll(1280.0, 0.0);
        view.zoom(0.5);
        assert_eq!((view.left + 500.0) / 64.0, (1280.0 + 500.0) / 128.0);
    }

    #[test]
    fn an_edge_moves_while_the_other_stays() {
        let mut view = view(64.0);
        view.scroll(640.0, 0.0);
        let (start, end) = view.shown();
        view.stretch(Edge::Right, start + 5.0);
        assert_eq!(view.bar_width, 200.0);
        assert_eq!(view.shown(), (start, start + 5.0));
        view.stretch(Edge::Left, start - 5.0);
        assert!((view.shown().1 - (start + 5.0)).abs() < 1e-3);
        // Not past the other edge
        view.stretch(Edge::Left, end + 9.0);
        assert_eq!(view.bar_width, MAX_BAR);
    }

    #[test]
    fn the_view_stays_on_the_song() {
        let mut view = view(64.0);
        view.scroll(1e9, 1e9);
        assert_eq!((view.left, view.top), (60.0 * 64.0 - 1000.0, 300.0));
        view.resize(5000.0, 900.0);
        assert_eq!((view.left, view.top), (0.0, 0.0));
        assert_eq!(view.shown(), (0.0, 60.0));
    }

    /// The cases of `client/play-marker.test.ts`
    #[test]
    fn the_marker_goes_to_beats_or_bars() {
        let wide = view(80.0);
        assert_eq!(wide.tick(0.0, BAR, 8 * BAR), 0);
        assert_eq!(wide.tick(342.0, BAR, 8 * BAR), 4 * BAR + 480);
        assert_eq!(wide.tick(351.0, BAR, 8 * BAR), 4 * BAR + 960);
        assert_eq!(wide.tick(-50.0, BAR, 8 * BAR), 0);
        assert_eq!(wide.tick(5000.0, BAR, 8 * BAR), 8 * BAR - 480);
        assert_eq!((view(24.0).step(BAR), view(20.0).step(BAR)), (480, BAR));
        assert_eq!(view(20.0).tick(64.0, BAR, 8 * BAR), 3 * BAR);
        assert_eq!(view(20.0).tick(5000.0, BAR, 2 * BAR + 480), 2 * BAR);
        assert_eq!(bar_and_beat(0.0, BAR), (1, 1));
        assert_eq!(bar_and_beat(f64::from(4 * BAR + 3 * 480), BAR), (5, 4));
    }
}
