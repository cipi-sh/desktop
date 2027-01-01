//! What the image editor needs beyond what a web page can do by itself: files
//! as small as they can be in every format, pictures found in a folder, and a
//! subject cut out of its background.
//!
//! Pictures arrive as pixels. The page opens them, since it reads more formats
//! than any library here, and draws what the user does to them.

mod cut;
mod encode;
mod find;
mod model;
mod scale;

pub use cut::Cutter;
pub use encode::{encode, Ask, Format};
pub use find::{is_picture, look, Found};
pub use model::{bring, Model, MODEL};
pub use scale::scale;

/// The pixels of a picture, four bytes each: red, green, blue and how opaque.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Picture {
    width: u32,
    height: u32,
    data: Vec<u8>,
}

impl Picture {
    /// `data` has to be as long as the sides say.
    ///
    /// # Errors
    ///
    /// When it is not, or a side is zero.
    pub fn new(width: u32, height: u32, data: Vec<u8>) -> Result<Self, ImageError> {
        let expected = u64::from(width) * u64::from(height) * 4;
        if expected == 0 || u64::try_from(data.len()).ok() != Some(expected) {
            return Err(ImageError::Broken);
        }
        Ok(Self {
            width,
            height,
            data,
        })
    }

    /// Width and height.
    #[must_use]
    pub fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    /// Red, green, blue and how opaque, for each one.
    fn pixels(&self) -> impl Iterator<Item = [u8; 4]> + '_ {
        self.data
            .chunks_exact(4)
            .filter_map(|p| <[u8; 4]>::try_from(p).ok())
    }
}

/// Why a picture was not made.
#[derive(Debug, thiserror::Error)]
pub enum ImageError {
    /// The pixels are not as many as they were said to be.
    #[error("The picture did not arrive whole. Try again.")]
    Broken,
    /// A format that has a limit.
    #[error("{0}")]
    TooLarge(&'static str),
    /// An encoder gave up.
    #[error("The picture could not be saved in this format: {0}")]
    Encoder(String),
    /// The model that finds the subject does not work here.
    #[error("The background could not be told from the subject: {0}")]
    Model(String),
    /// The model did not arrive, or is not the one expected.
    #[error("What finds the subject could not be downloaded: {0}")]
    Download(String),
}
