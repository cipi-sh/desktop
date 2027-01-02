//! Pixels as a file, as small as the format allows.

use std::collections::HashSet;

use jpeg_encoder::{ColorType, SamplingFactor};
use rgb::FromSlice;
use serde::{Deserialize, Serialize};

use crate::{scale, ImageError, Picture};

/// What a picture is saved as.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    /// Sharp, with transparency: for drawings and screens.
    Png,
    /// For photos, where nothing newer is read.
    Jpeg,
    /// Smaller than both, and read by every browser.
    Webp,
    /// The smallest, and the slowest to make.
    Avif,
    /// The icon of a site, at three sizes.
    Ico,
}

/// How to save a picture.
#[derive(Debug, Clone, Deserialize)]
pub struct Ask {
    /// The kind of file.
    pub format: Format,
    /// From 1 to 100. At 100, PNG and WebP keep every pixel as it is.
    pub quality: u8,
    /// Another size.
    #[serde(default)]
    pub size: Option<(u32, u32)>,
    /// What is behind, in a format that has no transparency.
    #[serde(default = "white")]
    pub behind: [u8; 3],
}

fn white() -> [u8; 3] {
    [255, 255, 255]
}

/// The sides of the icons in an `.ico`.
const ICONS: [u32; 3] = [16, 32, 48];
/// Above this, AVIF is made in a quicker way: it takes seconds, for a hair.
const LARGE: u64 = 2_000_000;
/// The file of a picture.
///
/// # Errors
///
/// When the format does not take a picture this large, or its encoder gives up.
pub fn encode(picture: &Picture, ask: &Ask) -> Result<Vec<u8>, ImageError> {
    let scaled = match ask.size {
        Some((width, height)) if (width, height) != picture.size() => {
            Some(scale(picture, width, height)?)
        }
        _ => None,
    };
    let picture = scaled.as_ref().unwrap_or(picture);
    let quality = ask.quality.clamp(1, 100);
    match ask.format {
        Format::Jpeg => jpeg(picture, quality, ask.behind),
        Format::Webp => webp(picture, quality),
        Format::Avif => avif(picture, quality),
        Format::Png => png(picture, quality),
        Format::Ico => ico(picture),
    }
}

fn jpeg(picture: &Picture, quality: u8, behind: [u8; 3]) -> Result<Vec<u8>, ImageError> {
    let (Ok(width), Ok(height)) = (u16::try_from(picture.width), u16::try_from(picture.height))
    else {
        return Err(ImageError::TooLarge(
            "A JPEG has at most 65,535 pixels a side.",
        ));
    };
    let mut flat = Vec::with_capacity(picture.data.len() / 4 * 3);
    for [red, green, blue, alpha] in picture.pixels() {
        let over = |above: u8, below: u8| {
            let alpha = u32::from(alpha);
            let sum = u32::from(above) * alpha + u32::from(below) * (255 - alpha);
            u8::try_from((sum + 127) / 255).unwrap_or(255)
        };
        let [r, g, b] = behind;
        flat.extend([over(red, r), over(green, g), over(blue, b)]);
    }
    let mut out = Vec::new();
    let mut encoder = jpeg_encoder::Encoder::new(&mut out, quality);
    encoder.set_progressive(true);
    encoder.set_optimized_huffman_tables(true);
    encoder.set_sampling_factor(if quality >= 90 {
        SamplingFactor::F_1_1
    } else {
        SamplingFactor::F_2_2
    });
    encoder
        .encode(&flat, width, height, ColorType::Rgb)
        .map_err(|e| ImageError::Encoder(e.to_string()))?;
    Ok(out)
}

fn webp(picture: &Picture, quality: u8) -> Result<Vec<u8>, ImageError> {
    if picture.width > 16_383 || picture.height > 16_383 {
        return Err(ImageError::TooLarge(
            "A WebP has at most 16,383 pixels a side. Make the picture smaller, or choose another format.",
        ));
    }
    let encoder = webp::Encoder::from_rgba(&picture.data, picture.width, picture.height);
    let out = encoder
        .encode_simple(quality == 100, f32::from(quality))
        .map_err(|e| ImageError::Encoder(format!("{e:?}")))?;
    Ok(out.to_vec())
}

fn avif(picture: &Picture, quality: u8) -> Result<Vec<u8>, ImageError> {
    let (Ok(width), Ok(height)) = (
        usize::try_from(picture.width),
        usize::try_from(picture.height),
    ) else {
        return Err(ImageError::Broken);
    };
    let made = ravif::Encoder::new()
        .with_quality(f32::from(quality))
        .with_alpha_quality(f32::from(quality))
        .with_speed(if is_large(picture) { 9 } else { 7 })
        .encode_rgba(ravif::Img::new(picture.data.as_rgba(), width, height))
        .map_err(|e| ImageError::Encoder(e.to_string()))?;
    Ok(made.avif_file)
}

fn png(picture: &Picture, quality: u8) -> Result<Vec<u8>, ImageError> {
    if quality == 100 {
        return whole_png(picture);
    }
    if has_few_colours(picture) {
        return whole_png(picture);
    }
    let chosen = palette_png(picture, quality)?;
    // A soft drawing can be smaller with all its colours than with the dots
    // that stand for them. Not a photo, and a large one takes seconds.
    if !is_large(picture) {
        let whole = whole_png(picture)?;
        if whole.len() <= chosen.len() {
            return Ok(whole);
        }
    }
    Ok(chosen)
}

fn is_large(picture: &Picture) -> bool {
    u64::from(picture.width) * u64::from(picture.height) > LARGE
}

/// No more than a palette holds, so that nothing has to be lost.
fn has_few_colours(picture: &Picture) -> bool {
    let mut seen = HashSet::new();
    picture
        .pixels()
        .all(|pixel| !seen.insert(pixel) || seen.len() <= 256)
}

fn whole_png(picture: &Picture) -> Result<Vec<u8>, ImageError> {
    squeeze(picture, oxipng::ColorType::RGBA, picture.data.clone())
}

/// With the colours that stand for all the others, at most 256.
fn palette_png(picture: &Picture, quality: u8) -> Result<Vec<u8>, ImageError> {
    let trouble = |e: quantizr::Error| ImageError::Encoder(format!("{e:?}"));
    let (Ok(width), Ok(height)) = (
        usize::try_from(picture.width),
        usize::try_from(picture.height),
    ) else {
        return Err(ImageError::Broken);
    };
    let image = quantizr::Image::new(&picture.data, width, height).map_err(trouble)?;
    let mut how = quantizr::Options::default();
    how.set_max_colors((i32::from(quality) * 256 / 90).clamp(8, 256))
        .map_err(trouble)?;
    let mut found = quantizr::QuantizeResult::quantize(&image, &how);
    found.set_dithering_level(0.8).map_err(trouble)?;
    let mut places = vec![0; width * height];
    found.remap_image(&image, &mut places).map_err(trouble)?;
    let palette = found.get_palette();
    let count = usize::try_from(palette.count).unwrap_or(0);
    let colours = palette
        .entries
        .iter()
        .take(count)
        .map(|c| oxipng::RGBA8::new(c.r, c.g, c.b, c.a))
        .collect();
    squeeze(
        picture,
        oxipng::ColorType::Indexed { palette: colours },
        places,
    )
}

fn squeeze(
    picture: &Picture,
    kind: oxipng::ColorType,
    data: Vec<u8>,
) -> Result<Vec<u8>, ImageError> {
    let trouble = |e: oxipng::PngError| ImageError::Encoder(e.to_string());
    oxipng::RawImage::new(
        picture.width,
        picture.height,
        kind,
        oxipng::BitDepth::Eight,
        data,
    )
    .and_then(|raw| {
        raw.create_optimized_png(&oxipng::Options::from_preset(
            u8::from(!is_large(picture)) + 1,
        ))
    })
    .map_err(trouble)
}

/// The icon of a site: the same picture at the sizes browsers ask for.
fn ico(picture: &Picture) -> Result<Vec<u8>, ImageError> {
    let icons = ICONS
        .iter()
        .map(|side| Ok((*side, whole_png(&square(picture, *side)?)?)))
        .collect::<Result<Vec<_>, ImageError>>()?;
    let count = u16::try_from(icons.len()).map_err(|_| ImageError::Broken)?;
    let mut out = vec![0, 0, 1, 0];
    out.extend(count.to_le_bytes());
    let mut at = 6 + 16 * u32::from(count);
    for (side, file) in &icons {
        let side = u8::try_from(*side).unwrap_or(0);
        let length = u32::try_from(file.len()).map_err(|_| ImageError::Broken)?;
        // Width, height, no palette, reserved, one plane, 32 bits a pixel.
        out.extend([side, side, 0, 0, 1, 0, 32, 0]);
        out.extend(length.to_le_bytes());
        out.extend(at.to_le_bytes());
        at += length;
    }
    for (_, file) in &icons {
        out.extend(file);
    }
    Ok(out)
}

/// The whole picture inside a square, with nothing around it.
fn square(picture: &Picture, side: u32) -> Result<Picture, ImageError> {
    let long = picture.width.max(picture.height);
    let fit = |s: u32| {
        u32::try_from(u64::from(s) * u64::from(side) / u64::from(long))
            .unwrap_or(side)
            .max(1)
    };
    let (width, height) = (fit(picture.width), fit(picture.height));
    let small = scale(picture, width, height)?;
    let (left, above) = ((side - width) / 2, (side - height) / 2);
    let mut rows = small.pixels();
    let data = (0..side)
        .flat_map(|y| (0..side).map(move |x| (x, y)))
        .flat_map(|(x, y)| {
            let inside = (left..left + width).contains(&x) && (above..above + height).contains(&y);
            inside.then(|| rows.next()).flatten().unwrap_or([0; 4])
        })
        .collect();
    Picture::new(side, side, data)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::cast_possible_truncation)]
mod tests {
    use super::*;

    /// A picture with the grain of a photo, and a transparent corner.
    fn photo(width: u32, height: u32) -> Picture {
        let data = (0..height)
            .flat_map(|y| (0..width).map(move |x| (x, y)))
            .flat_map(|(x, y)| {
                let grain = f64::from((x * 7919 + y * 104_729).wrapping_mul(2_654_435_761) >> 28);
                let wave =
                    (f64::from(x) / 9.0).sin() * 40.0 + (f64::from(y) / 7.0).cos() * 40.0 + grain;
                #[allow(clippy::cast_sign_loss)]
                let light = (128.0 + wave) as u8;
                let alpha = if x < 20 && y < 20 { 0 } else { 255 };
                [
                    light,
                    (x * 255 / width) as u8,
                    (y * 255 / height) as u8,
                    alpha,
                ]
            })
            .collect();
        Picture::new(width, height, data).unwrap()
    }
    fn ask(format: Format, quality: u8) -> Ask {
        Ask {
            format,
            quality,
            size: None,
            behind: [255, 0, 0],
        }
    }
    fn open(bytes: &[u8]) -> image::RgbaImage {
        image::load_from_memory(bytes).unwrap().to_rgba8()
    }
    fn close(a: image::Rgba<u8>, b: [u8; 4], by: i32) -> bool {
        a.0.iter()
            .zip(b)
            .all(|(a, b)| (i32::from(*a) - i32::from(b)).abs() <= by)
    }

    #[test]
    fn keeps_every_pixel_when_asked() {
        let from = photo(120, 80);
        for format in [Format::Png, Format::Webp] {
            let back = open(&encode(&from, &ask(format, 100)).unwrap());
            assert_eq!(back.dimensions(), (120, 80));
            let same = back
                .pixels()
                .zip(from.pixels())
                .all(|(a, b)| a.0 == b || b[3] == 0);
            assert!(same, "{format:?}");
        }
    }

    #[test]
    fn is_smaller_with_less_quality() {
        let from = photo(300, 200);
        for format in [Format::Png, Format::Webp, Format::Jpeg, Format::Avif] {
            let size = |quality| encode(&from, &ask(format, quality)).unwrap().len();
            assert!(size(30) < size(95), "{format:?}");
        }
    }

    #[test]
    fn a_jpeg_has_a_colour_behind() {
        let back = open(&encode(&photo(120, 80), &ask(Format::Jpeg, 90)).unwrap());
        assert!(close(*back.get_pixel(6, 6), [255, 0, 0, 255], 12));
    }

    #[test]
    fn a_palette_looks_the_same_and_keeps_what_is_transparent() {
        let from = photo(200, 150);
        let file = encode(&from, &ask(Format::Png, 90)).unwrap();
        assert!(file.len() < encode(&from, &ask(Format::Png, 100)).unwrap().len());
        let back = open(&file);
        assert_eq!(back.get_pixel(4, 4).0[3], 0);
        let far = back
            .pixels()
            .zip(from.pixels())
            .filter(|(a, b)| !close(**a, *b, 40) && b[3] > 0)
            .count();
        assert!(far < 300, "{far}");
    }

    #[test]
    fn a_drawing_stays_as_it_is() {
        let data = (0..100 * 100)
            .flat_map(|i| {
                if i % 100 < 50 {
                    [200, 30, 40, 255]
                } else {
                    [0, 0, 0, 0]
                }
            })
            .collect();
        let from = Picture::new(100, 100, data).unwrap();
        let file = encode(&from, &ask(Format::Png, 60)).unwrap();
        assert!(file.len() < 300, "{}", file.len());
        assert_eq!(open(&file).get_pixel(10, 10).0, [200, 30, 40, 255]);
    }

    #[test]
    fn changes_the_size() {
        let mut how = ask(Format::Webp, 80);
        how.size = Some((60, 40));
        let back = open(&encode(&photo(120, 80), &how).unwrap());
        assert_eq!(back.dimensions(), (60, 40));
    }

    #[test]
    fn an_icon_has_three_sizes() {
        let file = encode(&photo(200, 100), &ask(Format::Ico, 90)).unwrap();
        assert_eq!(file.get(..6).unwrap(), [0, 0, 1, 0, 3, 0]);
        let second = file.get(6 + 16..6 + 32).unwrap();
        assert_eq!(second.first(), Some(&32));
        let number = |at: usize| {
            u32::from_le_bytes(second.get(at..at + 4).unwrap().try_into().unwrap()) as usize
        };
        let png = open(file.get(number(12)..number(12) + number(8)).unwrap());
        assert_eq!(png.dimensions(), (32, 32));
        // Wider than it is high: what is above is empty.
        assert_eq!(png.get_pixel(16, 2).0[3], 0);
        assert_eq!(png.get_pixel(20, 16).0[3], 255);
    }

    #[test]
    fn says_when_it_is_too_large() {
        let long = Picture::new(70_000, 1, vec![0; 280_000]).unwrap();
        for format in [Format::Jpeg, Format::Webp] {
            assert!(matches!(
                encode(&long, &ask(format, 80)),
                Err(ImageError::TooLarge(_))
            ));
        }
    }
}
