use std::f32::consts::TAU;

use crate::SampleRate;

/// An endless sine wave.
#[derive(Debug)]
pub struct Oscillator {
    /// Position within the cycle, from 0 to 1.
    phase: f32,
    step: f32,
}

impl Oscillator {
    pub fn new(frequency: f32, sample_rate: SampleRate) -> Self {
        Self {
            phase: 0.0,
            step: frequency / sample_rate.hertz(),
        }
    }
}

impl Iterator for Oscillator {
    type Item = f32;

    fn next(&mut self) -> Option<f32> {
        let sample = (self.phase * TAU).sin();
        self.phase = (self.phase + self.step).fract();
        Some(sample)
    }
}

#[cfg(test)]
mod tests {
    use super::Oscillator;
    use crate::SampleRate;

    fn second(frequency: f32, hertz: u16) -> Vec<f32> {
        let sample_rate = SampleRate::new(f32::from(hertz)).unwrap();
        Oscillator::new(frequency, sample_rate)
            .take(hertz.into())
            .collect()
    }

    #[test]
    fn follows_a_sine_wave() {
        let expected = [
            0.0,
            0.707_106_77,
            1.0,
            0.707_106_77,
            0.0,
            -0.707_106_77,
            -1.0,
            -0.707_106_77,
        ];
        let samples = second(1_000.0, 8_000);
        assert!(
            samples
                .iter()
                .zip(expected.iter().cycle())
                .all(|(sample, expected)| (sample - expected).abs() < 1e-3)
        );
    }

    #[test]
    fn keeps_its_frequency_and_range() {
        let samples = second(440.0, 48_000);
        let cycles = samples
            .windows(2)
            .filter(|pair| pair[0] < 0.0 && pair[1] >= 0.0)
            .count();
        assert!((439..=440).contains(&cycles), "{cycles} cycles");
        assert!(samples.iter().all(|sample| sample.abs() <= 1.0));
    }
}
