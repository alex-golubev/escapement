use crate::SampleRate;

/// A value that takes a fixed time to reach its target, which prevents clicks. A new target
/// starts from the current value, so frequent changes join into one smooth movement.
#[derive(Debug)]
pub struct Ramp {
    value: f32,
    target: f32,
    step: f32,
    /// Frames until the target is reached.
    remaining: f32,
    duration: f32,
}

impl Ramp {
    pub fn new(value: f32, seconds: f32, sample_rate: SampleRate) -> Self {
        Self {
            value,
            target: value,
            step: 0.0,
            remaining: 0.0,
            duration: (seconds * sample_rate.hertz()).max(1.0),
        }
    }

    pub fn value(&self) -> f32 {
        self.value
    }

    /// Repeating the current target does not start the movement again.
    pub fn move_to(&mut self, target: f32) {
        if self.target.total_cmp(&target).is_ne() {
            self.target = target;
            self.step = (target - self.value) / self.duration;
            self.remaining = self.duration;
        }
    }

    /// Goes to the target at once.
    pub fn finish(&mut self) {
        self.value = self.target;
        self.remaining = 0.0;
    }
}

impl Iterator for Ramp {
    type Item = f32;

    fn next(&mut self) -> Option<f32> {
        self.remaining = (self.remaining - 1.0).max(0.0);
        // Counting back from the target reaches it exactly.
        self.value = self.target - self.step * self.remaining;
        Some(self.value)
    }
}

#[cfg(test)]
mod tests {
    use super::Ramp;
    use crate::SampleRate;

    /// Takes four frames.
    fn ramp() -> Ramp {
        Ramp::new(0.0, 0.0005, SampleRate::new(8_000.0).unwrap())
    }

    fn take(ramp: &mut Ramp, frames: usize) -> Vec<f32> {
        ramp.take(frames).collect()
    }

    #[test]
    fn reaches_any_target_in_the_same_time() {
        let mut ramp = ramp();
        ramp.move_to(1.0);
        assert_eq!(take(&mut ramp, 5), [0.25, 0.5, 0.75, 1.0, 1.0]);
        ramp.move_to(0.5);
        assert_eq!(take(&mut ramp, 5), [0.875, 0.75, 0.625, 0.5, 0.5]);
    }

    #[test]
    fn turns_around_without_a_jump() {
        let mut ramp = ramp();
        ramp.move_to(1.0);
        assert_eq!(take(&mut ramp, 2), [0.25, 0.5]);
        ramp.move_to(0.0);
        assert_eq!(take(&mut ramp, 5), [0.375, 0.25, 0.125, 0.0, 0.0]);
    }

    #[test]
    fn ignores_a_repeated_target() {
        let mut ramp = ramp();
        let values = (0..5).flat_map(|_| {
            ramp.move_to(1.0);
            take(&mut ramp, 1)
        });
        assert_eq!(values.collect::<Vec<_>>(), [0.25, 0.5, 0.75, 1.0, 1.0]);
    }

    #[test]
    fn finishes_when_asked() {
        let mut ramp = ramp();
        ramp.move_to(1.0);
        ramp.finish();
        assert_eq!(ramp.value(), 1.0);
        assert_eq!(take(&mut ramp, 2), [1.0, 1.0]);
    }

    #[test]
    fn needs_at_least_one_frame() {
        let mut ramp = Ramp::new(0.0, 0.0, SampleRate::new(8_000.0).unwrap());
        ramp.move_to(1.0);
        assert_eq!(take(&mut ramp, 2), [1.0, 1.0]);
    }

    #[test]
    fn never_pauses_while_targets_keep_coming() {
        let mut ramp = ramp();
        let values = [0.1, 0.2, 0.3, 0.4, 0.5].into_iter().flat_map(|target| {
            ramp.move_to(target);
            take(&mut ramp, 3)
        });
        let values = values.collect::<Vec<_>>();
        assert!(
            values.windows(2).all(|pair| pair[1] > pair[0]),
            "{values:?}"
        );
    }
}
