//! Tells a subject from its background, on this computer.
//!
//! The model is U²-Net, in its small version: it looks at the picture at 320
//! pixels a side and says how much each one belongs to the subject. What it
//! says is then made to follow the edges that are really in the picture.

use std::sync::Arc;

use tract_onnx::prelude::*;

use crate::{scale, ImageError, Picture};

const SIDE: u32 = 320;
/// How the model was taught to see colours.
const MEAN: [f32; 3] = [0.485, 0.456, 0.406];
const SPREAD: [f32; 3] = [0.229, 0.224, 0.225];
/// Where edges are looked for: a larger picture takes longer and shows no more.
const WORK: u32 = 800;
/// How far from where the model says an edge can be, at that size.
const REACH: usize = 7;
/// How flat a surface has to be to have no edge in it.
const FLAT: f32 = 1e-3;

type Plan = Arc<TypedRunnableModel>;

/// The model, ready to be used.
#[derive(Clone)]
pub struct Cutter(Plan);

impl Cutter {
    /// From the file of the model.
    ///
    /// # Errors
    ///
    /// When it is not a model this can run.
    pub fn load(mut file: &[u8]) -> Result<Self, ImageError> {
        let side = i64::from(SIDE);
        tract_onnx::onnx()
            .model_for_read(&mut file)
            .and_then(|m| m.with_input_fact(0, f32::fact([1, 3, side, side]).into()))
            .and_then(InferenceModelExt::into_optimized)
            .and_then(IntoRunnable::into_runnable)
            .map(Self)
            .map_err(|e| ImageError::Model(e.to_string()))
    }

    /// How much each pixel belongs to the subject, from 0 to 255.
    ///
    /// # Errors
    ///
    /// When the model does not answer.
    pub fn cut(&self, picture: &Picture) -> Result<Vec<u8>, ImageError> {
        let found = self.ask(&scale(picture, SIDE, SIDE)?)?;
        let (width, height) = picture.size();
        let long = width.max(height).max(WORK);
        let fit = |s: u32| (s * WORK / long).max(1);
        let small = scale(picture, fit(width), fit(height))?;
        let (w, h) = (wide(fit(width)), wide(fit(height)));
        let guess = stretch(&found, (wide(SIDE), wide(SIDE)), (w, h));
        let (slope, base) = follow(&lights(&small), &guess, w);
        let to = (wide(width), wide(height));
        let slope = stretch(&slope, (w, h), to);
        let base = stretch(&base, (w, h), to);
        Ok(lights(picture)
            .iter()
            .zip(slope.iter().zip(&base))
            .map(|(light, (slope, base))| byte((slope * light + base - 0.08) / 0.84))
            .collect())
    }

    /// What the model says, from 0 to 1, for a picture of its size.
    fn ask(&self, picture: &Picture) -> Result<Vec<f32>, ImageError> {
        let trouble = |e: TractError| ImageError::Model(e.to_string());
        let mut planes = [Vec::new(), Vec::new(), Vec::new()];
        for [red, green, blue, alpha] in picture.pixels() {
            for ((plane, value), (mean, spread)) in planes
                .iter_mut()
                .zip([red, green, blue])
                .zip(MEAN.iter().zip(SPREAD))
            {
                // What is transparent already is as good as white.
                let over = 1.0 - (1.0 - f32::from(value) / 255.0) * f32::from(alpha) / 255.0;
                plane.push((over - mean) / spread);
            }
        }
        let side = wide(SIDE);
        let input = Tensor::from_shape(&[1, 3, side, side], &planes.concat()).map_err(trouble)?;
        let out = self.0.run(tvec!(input.into())).map_err(trouble)?;
        let first = out
            .first()
            .ok_or_else(|| ImageError::Model("no answer".to_owned()))?;
        let view = first.to_plain_array_view::<f32>().map_err(trouble)?;
        let (low, high) = view
            .iter()
            .fold((f32::MAX, f32::MIN), |(l, h), v| (l.min(*v), h.max(*v)));
        let range = (high - low).max(1e-6);
        let found: Vec<f32> = view.iter().map(|v| (v - low) / range).collect();
        if found.len() == side * side {
            Ok(found)
        } else {
            Err(ImageError::Model("not a picture".to_owned()))
        }
    }
}

fn wide(side: u32) -> usize {
    usize::try_from(side).unwrap_or(usize::MAX)
}

#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn byte(value: f32) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

/// How light each pixel is, from 0 to 1.
fn lights(picture: &Picture) -> Vec<f32> {
    picture
        .pixels()
        .map(|[r, g, b, _]| {
            (0.299 * f32::from(r) + 0.587 * f32::from(g) + 0.114 * f32::from(b)) / 255.0
        })
        .collect()
}

/// Makes `guess` change where `guide` does (a guided filter: He, Sun and Tang,
/// 2010). Returned as what to multiply the guide by and what to add, so that it
/// can be followed at a larger size than it was worked out at.
fn follow(guide: &[f32], guess: &[f32], width: usize) -> (Vec<f32>, Vec<f32>) {
    let around = |values: Vec<f32>| average(&values, width);
    let times = |a: &[f32], b: &[f32]| a.iter().zip(b).map(|(a, b)| a * b).collect::<Vec<_>>();
    let light = around(guide.to_vec());
    let mean = around(guess.to_vec());
    let both = around(times(guide, guess));
    let square = around(times(guide, guide));
    let slope: Vec<f32> = light
        .iter()
        .zip(&mean)
        .zip(both.iter().zip(&square))
        .map(|((light, mean), (both, square))| {
            (both - light * mean) / (square - light * light + FLAT)
        })
        .collect();
    let base = slope
        .iter()
        .zip(light.iter().zip(&mean))
        .map(|(slope, (light, mean))| mean - slope * light)
        .collect();
    (around(slope), around(base))
}

/// The average around each value.
fn average(values: &[f32], width: usize) -> Vec<f32> {
    let height = values.len() / width.max(1);
    let across = turned(&along(values, width), width);
    turned(&along(&across, height), height)
}

/// The average on each row, `REACH` values on each side.
fn along(values: &[f32], width: usize) -> Vec<f32> {
    let mut out = Vec::with_capacity(values.len());
    for row in values.chunks(width.max(1)) {
        let mut sum = 0.0;
        let sums: Vec<f32> = std::iter::once(0.0)
            .chain(row.iter().map(|v| {
                sum += v;
                sum
            }))
            .collect();
        let end = std::iter::repeat_n(sum, REACH + 1);
        let start = std::iter::repeat_n(0.0, REACH);
        let upto = sums.iter().skip(REACH + 1).copied().chain(end);
        let from = start.chain(sums.iter().copied());
        out.extend(
            upto.zip(from)
                .take(row.len())
                .enumerate()
                .map(|(i, (upto, from))| {
                    let many = (i + REACH + 1).min(row.len()) - i.saturating_sub(REACH);
                    (upto - from) / small(many)
                }),
        );
    }
    out
}

/// Rows as columns.
fn turned(values: &[f32], width: usize) -> Vec<f32> {
    let width = width.max(1);
    (0..width)
        .flat_map(|x| values.iter().skip(x).step_by(width).copied())
        .collect()
}

#[allow(clippy::cast_precision_loss)]
fn small(n: usize) -> f32 {
    n as f32
}

/// Values at another size, with a straight line between each two.
fn stretch(values: &[f32], from: (usize, usize), to: (usize, usize)) -> Vec<f32> {
    let columns = places(from.0, to.0);
    let rows = places(from.1, to.1);
    let mut out = Vec::with_capacity(to.0 * to.1);
    for (y, below, down) in rows {
        for (x, next, right) in &columns {
            let at = |x: usize, y: usize| values.get(y * from.0 + x).copied().unwrap_or(0.0);
            let above = at(*x, y) * (1.0 - right) + at(*next, y) * right;
            let under = at(*x, below) * (1.0 - right) + at(*next, below) * right;
            out.push(above * (1.0 - down) + under * down);
        }
    }
    out
}

/// For each place of the new side, the two of the old one it is between.
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
fn places(from: usize, to: usize) -> Vec<(usize, usize, f32)> {
    let last = from.saturating_sub(1);
    (0..to)
        .map(|i| {
            let at = ((small(i) + 0.5) * small(from) / small(to) - 0.5).clamp(0.0, small(last));
            let whole = at.floor();
            let first = whole as usize;
            (first, (first + 1).min(last), at - whole)
        })
        .collect()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn averages_what_is_around() {
        let flat = average(&[0.5; 40 * 30], 40);
        assert!(flat.iter().all(|v| (v - 0.5).abs() < 1e-5));
        let mut one = vec![0.0; 40 * 30];
        *one.get_mut(15 * 40 + 20).unwrap() = 225.0;
        let spread = average(&one, 40);
        assert!((spread.get(15 * 40 + 20).unwrap() - 1.0).abs() < 1e-4);
        assert!((spread.get(8 * 40 + 13).unwrap() - 1.0).abs() < 1e-4);
        assert!(spread.get(7 * 40 + 13).unwrap().abs() < 1e-4);
    }

    #[test]
    fn stretches_in_a_straight_line() {
        let wide = stretch(&[0.0, 1.0, 0.0, 1.0], (2, 2), (4, 4));
        let first: Vec<f32> = wide.iter().take(4).copied().collect();
        assert_eq!(first, [0.0, 0.25, 0.75, 1.0]);
    }

    #[test]
    fn follows_the_edges_of_the_picture() {
        // The picture changes at 60; the model said, more or less, at 64.
        let guide: Vec<f32> = (0..100 * 40)
            .map(|i| if i % 100 < 60 { 0.9 } else { 0.1 })
            .collect();
        let guess: Vec<f32> = (0..100 * 40)
            .map(|i| 1.0 - ((small(i % 100) - 60.0) / 8.0).clamp(0.0, 1.0))
            .collect();
        let (slope, base) = follow(&guide, &guess, 100);
        let at = |x: usize| {
            let i = 20 * 100 + x;
            slope.get(i).unwrap() * guide.get(i).unwrap() + base.get(i).unwrap()
        };
        let told = |x: usize| guess.get(x).copied().unwrap();
        assert!(at(58) > 0.9, "{}", at(58));
        assert!(at(58) - at(62) > 1.5 * (told(58) - told(62)), "{}", at(62));
    }

    #[test]
    fn refuses_what_is_not_a_model() {
        assert!(matches!(Cutter::load(b"<html>"), Err(ImageError::Model(_))));
    }
}
