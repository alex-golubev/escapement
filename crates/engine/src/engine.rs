use crate::{
    SampleRate,
    oscillator::Oscillator,
    protocol::Message,
    ramp::Ramp,
    volume::{InvalidVolume, Volume},
};

const FREQUENCY: f32 = 440.0;
const LEVEL: f32 = 0.2;
const FADE_SECONDS: f32 = 0.01;
/// Longer than the time between two pointer events, so that dragging a fader sounds smooth.
const VOLUME_SECONDS: f32 = 0.02;

/// Plays a steady tone.
#[derive(Debug)]
pub struct Engine {
    tone: Oscillator,
    /// 1 while playing, 0 while stopped.
    gate: Ramp,
    volume: Ramp,
}

impl Engine {
    #[must_use]
    pub fn new(sample_rate: SampleRate) -> Self {
        Self {
            tone: Oscillator::new(FREQUENCY, sample_rate),
            gate: Ramp::new(0.0, FADE_SECONDS, sample_rate),
            volume: Ramp::new(Volume::UNITY.multiplier(), VOLUME_SECONDS, sample_rate),
        }
    }

    /// # Errors
    ///
    /// Returns an error and changes nothing if the volume is out of range.
    pub fn handle(&mut self, message: Message) -> Result<(), InvalidVolume> {
        match message {
            Message::Play => self.gate.move_to(1.0),
            Message::Stop => self.gate.move_to(0.0),
            Message::SetVolume { volume } => {
                self.volume.move_to(Volume::try_from(volume)?.multiplier());
            }
        }
        if self.gate.value() == 0.0 {
            // Nothing is heard, and playback must not start at an old volume.
            self.volume.finish();
        }
        Ok(())
    }

    /// Fills one block. Runs in the audio callback, so it must not allocate or panic.
    pub fn render(&mut self, output: &mut [f32]) {
        let gains = self.gate.by_ref().zip(self.volume.by_ref());
        let samples = self.tone.by_ref().zip(gains);
        output
            .iter_mut()
            .zip(samples)
            .for_each(|(output, (tone, (gate, volume)))| *output = tone * gate * volume * LEVEL);
    }
}

#[cfg(test)]
mod tests {
    use std::f32::consts::TAU;

    use super::{Engine, FREQUENCY, LEVEL};
    use crate::{
        SampleRate,
        protocol::Message::{self, Play, SetVolume, Stop},
        volume::InvalidVolume,
    };

    const BLOCK: usize = 128;

    fn engine(hertz: f32) -> Engine {
        Engine::new(SampleRate::new(hertz).unwrap())
    }

    fn send(engine: &mut Engine, messages: impl IntoIterator<Item = Message>) {
        messages
            .into_iter()
            .for_each(|message| engine.handle(message).unwrap());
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

    fn assert_peak(samples: &[f32], expected: f32) {
        let peak = peak(samples);
        assert!(
            (peak - expected).abs() < 1e-3,
            "{peak} instead of {expected}"
        );
    }

    /// The largest step between neighbouring samples that is not a click. It allows fades of
    /// 10 ms and longer, whatever the engine uses.
    fn steepest_change(loudest: f32) -> f32 {
        let tone = loudest * TAU * FREQUENCY / 48_000.0;
        let fade = loudest / 480.0;
        tone + fade + 1e-5
    }

    fn largest_jump(samples: &[f32]) -> f32 {
        samples
            .windows(2)
            .map(|pair| (pair[1] - pair[0]).abs())
            .fold(0.0, f32::max)
    }

    #[test]
    fn is_silent_until_played() {
        assert_eq!(peak(&render(&mut engine(48_000.0), 10)), 0.0);
    }

    #[test]
    fn plays_and_stops() {
        let mut engine = engine(48_000.0);
        send(&mut engine, [Play]);
        render(&mut engine, 10);
        assert_peak(&render(&mut engine, 10), LEVEL);
        send(&mut engine, [Stop]);
        render(&mut engine, 10);
        assert_eq!(peak(&render(&mut engine, 10)), 0.0);
    }

    #[test]
    fn changes_the_volume() {
        let mut engine = engine(48_000.0);
        send(&mut engine, [Play]);
        for volume in [2.0, 0.5, 1.0, 0.0] {
            send(&mut engine, [SetVolume { volume }]);
            render(&mut engine, 10);
            assert_peak(&render(&mut engine, 10), LEVEL * volume);
        }
    }

    #[test]
    fn starts_at_the_volume_set_while_stopped() {
        let mut engine = engine(48_000.0);
        send(&mut engine, [SetVolume { volume: 0.1 }, Play]);
        assert!(peak(&render(&mut engine, 20)) <= LEVEL * 0.1);
        send(&mut engine, [Stop]);
        render(&mut engine, 10);
        send(&mut engine, [Play, SetVolume { volume: 0.0 }]);
        assert_eq!(peak(&render(&mut engine, 20)), 0.0);
    }

    #[test]
    fn starts_at_the_volume_set_just_before() {
        let mut engine = engine(48_000.0);
        send(&mut engine, [SetVolume { volume: 2.0 }, Play]);
        render(&mut engine, 10);
        send(&mut engine, [Stop]);
        render(&mut engine, 2);
        // The fade to silence ends before the volume gets to its new value.
        send(&mut engine, [SetVolume { volume: 0.0 }]);
        render(&mut engine, 2);
        send(&mut engine, [Play]);
        assert_eq!(peak(&render(&mut engine, 10)), 0.0);
    }

    #[test]
    fn keeps_the_volume_when_a_new_one_is_invalid() {
        let mut engine = engine(48_000.0);
        send(&mut engine, [Play]);
        assert_eq!(
            engine.handle(SetVolume { volume: f32::NAN }),
            Err(InvalidVolume)
        );
        render(&mut engine, 10);
        assert_peak(&render(&mut engine, 10), LEVEL);
    }

    #[test]
    fn starts_and_stops_without_clicks() {
        let mut engine = engine(48_000.0);
        let samples = [Play, Stop, Play, Play, Stop, Stop]
            .into_iter()
            .flat_map(|message| {
                send(&mut engine, [message]);
                render(&mut engine, 3)
            });
        let jump = largest_jump(&[0.0].into_iter().chain(samples).collect::<Vec<_>>());
        assert!(jump <= steepest_change(LEVEL), "jump of {jump}");
    }

    #[test]
    fn moves_the_volume_without_clicks() {
        let mut engine = engine(48_000.0);
        send(&mut engine, [Play]);
        render(&mut engine, 10);
        // A slow drag, one value per screen frame, then jumps between both ends.
        let drag = (0..=20_u8).map(|step| f32::from(step) / 10.0);
        let samples = drag.chain([0.0, 2.0, 0.0, 2.0]).flat_map(|volume| {
            send(&mut engine, [SetVolume { volume }]);
            render(&mut engine, 6)
        });
        let jump = largest_jump(&samples.collect::<Vec<_>>());
        assert!(jump <= steepest_change(LEVEL * 2.0), "jump of {jump}");
    }

    #[test]
    fn stays_in_range_at_extreme_sample_rates_and_block_sizes() {
        for hertz in [3_000.0, 768_000.0] {
            let mut engine = engine(hertz);
            send(&mut engine, [Play]);
            engine.render(&mut []);
            engine.render(&mut [0.0]);
            send(&mut engine, [SetVolume { volume: 2.0 }]);
            // The engine must overwrite whatever the buffer held before.
            let mut output = vec![f32::NAN; 100_000];
            engine.render(&mut output);
            assert!(
                output
                    .iter()
                    .all(|sample| sample.abs() <= LEVEL * 2.0 + 1e-6)
            );
            assert_peak(&output[90_000..], LEVEL * 2.0);
        }
    }

    #[test]
    fn does_not_allocate() {
        let mut engine = engine(48_000.0);
        let mut output = [0.0; BLOCK];
        let allocations = allocation_counter::measure(|| {
            for message in [
                Play,
                SetVolume { volume: 0.5 },
                SetVolume { volume: f32::NAN },
                Stop,
            ] {
                let _ = engine.handle(message);
                (0..100).for_each(|_| engine.render(&mut output));
            }
        });
        assert_eq!(allocations.count_total, 0);
    }
}
