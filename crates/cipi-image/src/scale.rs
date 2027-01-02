//! Pictures made smaller or larger.

use fast_image_resize::images::{Image, ImageRef};
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};

use crate::{ImageError, Picture};

/// The picture at another size. What is transparent does not darken the edges.
///
/// # Errors
///
/// When a side is zero.
pub fn scale(picture: &Picture, width: u32, height: u32) -> Result<Picture, ImageError> {
    if (width, height) == picture.size() {
        return Ok(picture.clone());
    }
    if width == 0 || height == 0 {
        return Err(ImageError::Broken);
    }
    let from = ImageRef::new(
        picture.width,
        picture.height,
        &picture.data,
        PixelType::U8x4,
    )
    .map_err(|_| ImageError::Broken)?;
    let mut to = Image::new(width, height, PixelType::U8x4);
    let how = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3));
    Resizer::new()
        .resize(&from, &mut to, &how)
        .map_err(|e| ImageError::Encoder(e.to_string()))?;
    Picture::new(width, height, to.into_vec())
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;

    #[test]
    fn what_is_transparent_does_not_darken_the_edges() {
        // White on a transparent black, which is how most logos are.
        let data: Vec<u8> = (0..64 * 64)
            .flat_map(|i| {
                if i % 64 < 32 {
                    [255, 255, 255, 255]
                } else {
                    [0, 0, 0, 0]
                }
            })
            .collect();
        let small = scale(&Picture::new(64, 64, data).unwrap(), 15, 15).unwrap();
        assert_eq!(small.size(), (15, 15));
        let edge = small.pixels().find(|p| p[3] > 20 && p[3] < 235).unwrap();
        assert!(edge[0] > 240, "{edge:?}");
    }

    #[test]
    fn refuses_nothing() {
        let one = Picture::new(1, 1, vec![0; 4]).unwrap();
        assert!(scale(&one, 0, 4).is_err());
        assert!(Picture::new(2, 2, vec![0; 4]).is_err());
        assert!(Picture::new(0, 2, vec![]).is_err());
    }
}
