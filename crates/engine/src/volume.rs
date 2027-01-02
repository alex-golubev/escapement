/// A multiplier: 0 is silence, 1 keeps the level, 2 adds 6 dB.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Volume(f32);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct InvalidVolume;

impl Volume {
    pub const UNITY: Self = Self(1.0);

    pub fn multiplier(self) -> f32 {
        self.0
    }
}

impl TryFrom<f32> for Volume {
    type Error = InvalidVolume;

    fn try_from(multiplier: f32) -> Result<Self, InvalidVolume> {
        (0.0..=2.0)
            .contains(&multiplier)
            .then_some(Self(multiplier))
            .ok_or(InvalidVolume)
    }
}

#[cfg(test)]
mod tests {
    use super::{InvalidVolume, Volume};

    #[test]
    fn accepts_silence_to_double() {
        assert!(
            [0.0, -0.0, 1.0, 2.0]
                .into_iter()
                .all(|value| Volume::try_from(value).is_ok())
        );
    }

    #[test]
    fn rejects_other_numbers() {
        let values = [
            -0.001,
            2.001,
            f32::MAX,
            f32::INFINITY,
            f32::NEG_INFINITY,
            f32::NAN,
        ];
        assert!(
            values
                .into_iter()
                .all(|value| Volume::try_from(value) == Err(InvalidVolume))
        );
    }
}
