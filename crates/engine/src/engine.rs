use crate::{SampleRate, oscillator::Oscillator, protocol::Message, ramp::Ramp};

const FREQUENCY: f32 = 440.0;
const LEVEL: f32 = 0.2;
const FADE_SECONDS: f32 = 0.01;

/// Plays a steady tone.
#[derive(Debug)]
pub struct Engine {
    tone: Oscillator,
    /// 1 while playing, 0 while stopped.
    gate: Ramp,
}

impl Engine {
    #[must_use]
    pub fn new(sample_rate: SampleRate) -> Self {
        Self {
            tone: Oscillator::new(FREQUENCY, sample_rate),
            gate: Ramp::new(1.0 / FADE_SECONDS, sample_rate),
        }
    }

    pub fn handle(&mut self, message: Message) {
        self.gate.set_target(match message {
            Message::Play => 1.0,
            Message::Stop => 0.0,
        });
    }

    /// Fills one block. Runs in the audio callback, so it must not allocate or panic.
    pub fn render(&mut self, output: &mut [f32]) {
        let samples = self.tone.by_ref().zip(self.gate.by_ref());
        output
            .iter_mut()
            .zip(samples)
            .for_each(|(output, (tone, gate))| *output = tone * gate * LEVEL);
    }
}

#[cfg(test)]
mod tests {
    use std::f32::consts::TAU;

    use super::{Engine, FADE_SECONDS, FREQUENCY, LEVEL};
    use crate::{SampleRate, protocol::Message};

    const BLOCK: usize = 128;

    fn engine(hertz: f32) -> Engine {
        Engine::new(SampleRate::new(hertz).unwrap())
    }

    fn render(engine: &mut Engine, blocks: usize) -> Vec<f32> {
        let mut output = vec![0.0; blocks * BLOCK];
        output
            .chunks_mut(BLOCK)
            .for_each(|block| engine.render(block));
        output
    }

    fn peak(samples: &[f32]) -> f32 {
        samples
            .iter()
            .fold(0.0, |peak, sample| peak.max(sample.abs()))
    }

    #[test]
    fn is_silent_until_played() {
        assert_eq!(peak(&render(&mut engine(48_000.0), 10)), 0.0);
    }

    #[test]
    fn plays_and_stops() {
        let mut engine = engine(48_000.0);
        engine.handle(Message::Play);
        render(&mut engine, 10);
        assert!((peak(&render(&mut engine, 10)) - LEVEL).abs() < 1e-3);
        engine.handle(Message::Stop);
        render(&mut engine, 10);
        assert_eq!(peak(&render(&mut engine, 10)), 0.0);
    }

    #[test]
    fn starts_and_stops_without_clicks() {
        let mut engine = engine(48_000.0);
        let mut samples = vec![0.0];
        for message in [
            Message::Play,
            Message::Stop,
            Message::Play,
            Message::Play,
            Message::Stop,
            Message::Stop,
        ] {
            engine.handle(message);
            samples.extend(render(&mut engine, 3));
        }
        let steepest_tone = LEVEL * TAU * FREQUENCY / 48_000.0;
        let steepest_fade = LEVEL / (FADE_SECONDS * 48_000.0);
        let jump = samples
            .windows(2)
            .map(|pair| (pair[1] - pair[0]).abs())
            .fold(0.0, f32::max);
        assert!(
            jump <= steepest_tone + steepest_fade + 1e-5,
            "jump of {jump}"
        );
    }

    #[test]
    fn stays_in_range_at_extreme_sample_rates_and_block_sizes() {
        for hertz in [3_000.0, 768_000.0] {
            let mut engine = engine(hertz);
            engine.handle(Message::Play);
            engine.render(&mut []);
            engine.render(&mut [0.0]);
            // The engine must overwrite whatever the buffer held before.
            let mut output = vec![f32::NAN; 100_000];
            engine.render(&mut output);
            assert!(output.iter().all(|sample| sample.abs() <= LEVEL + 1e-6));
        }
    }

    #[test]
    fn does_not_allocate() {
        let mut engine = engine(48_000.0);
        let mut output = [0.0; BLOCK];
        let allocations = allocation_counter::measure(|| {
            for message in [Message::Play, Message::Stop] {
                engine.handle(message);
                (0..100).for_each(|_| engine.render(&mut output));
            }
        });
        assert_eq!(allocations.count_total, 0);
    }
}
