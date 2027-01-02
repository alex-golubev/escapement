/// Frames per second, within the range that browsers support.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SampleRate(f32);

impl SampleRate {
    #[must_use]
    pub fn new(hertz: f32) -> Option<Self> {
        (3_000.0..=768_000.0)
            .contains(&hertz)
            .then_some(Self(hertz))
    }

    pub(crate) fn hertz(self) -> f32 {
        self.0
    }
}

#[cfg(test)]
mod tests {
    use super::SampleRate;

    #[test]
    fn accepts_common_rates() {
        assert!(
            [8_000.0, 44_100.0, 48_000.0, 192_000.0]
                .into_iter()
                .all(|hertz| SampleRate::new(hertz).is_some())
        );
    }

    #[test]
    fn rejects_unusable_rates() {
        let rates = [
            0.0,
            -48_000.0,
            f32::MIN_POSITIVE,
            f32::MAX,
            f32::INFINITY,
            f32::NEG_INFINITY,
            f32::NAN,
        ];
        assert!(
            rates
                .into_iter()
                .all(|hertz| SampleRate::new(hertz).is_none())
        );
    }
}
