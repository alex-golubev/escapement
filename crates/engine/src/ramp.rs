use crate::SampleRate;

/// A value that moves to its target at a limited speed, which prevents clicks.
#[derive(Debug)]
pub struct Ramp {
    value: f32,
    target: f32,
    step: f32,
}

impl Ramp {
    /// Starts at zero. `speed` is the largest change per second.
    pub fn new(speed: f32, sample_rate: SampleRate) -> Self {
        Self {
            value: 0.0,
            target: 0.0,
            step: speed / sample_rate.hertz(),
        }
    }

    pub fn set_target(&mut self, target: f32) {
        self.target = target;
    }
}

impl Iterator for Ramp {
    type Item = f32;

    fn next(&mut self) -> Option<f32> {
        self.value += (self.target - self.value).clamp(-self.step, self.step);
        Some(self.value)
    }
}

#[cfg(test)]
mod tests {
    use super::Ramp;
    use crate::SampleRate;

    fn ramp() -> Ramp {
        // A step of 0.25 per sample.
        Ramp::new(2_000.0, SampleRate::new(8_000.0).unwrap())
    }

    #[test]
    fn moves_to_the_target_and_stays_there() {
        let mut ramp = ramp();
        ramp.set_target(1.0);
        assert_eq!(
            ramp.by_ref().take(6).collect::<Vec<_>>(),
            [0.25, 0.5, 0.75, 1.0, 1.0, 1.0]
        );
        ramp.set_target(0.4);
        assert_eq!(
            ramp.by_ref().take(4).collect::<Vec<_>>(),
            [0.75, 0.5, 0.4, 0.4]
        );
    }

    #[test]
    fn turns_around_without_a_jump() {
        let mut ramp = ramp();
        ramp.set_target(1.0);
        assert_eq!(ramp.by_ref().take(2).last(), Some(0.5));
        ramp.set_target(0.0);
        assert_eq!(ramp.by_ref().take(3).collect::<Vec<_>>(), [0.25, 0.0, 0.0]);
    }
}
