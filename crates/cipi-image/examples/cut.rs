//! `cargo run -p cipi-image --example cut -- model.onnx in.jpg out.png`
#![allow(clippy::unwrap_used, clippy::print_stdout, missing_docs)]
use std::time::Instant;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [model, from, to] = args.as_slice() else {
        return println!("model, from, to");
    };
    let cutter = cipi_image::Cutter::load(&std::fs::read(model).unwrap()).unwrap();
    let mut picture = image::open(from).unwrap().to_rgba8();
    let (w, h) = picture.dimensions();
    let start = Instant::now();
    let mask = cutter
        .cut(&cipi_image::Picture::new(w, h, picture.as_raw().clone()).unwrap())
        .unwrap();
    println!("{w}x{h} in {:?}", start.elapsed());
    for (pixel, alpha) in picture.pixels_mut().zip(mask) {
        pixel.0[3] = alpha;
    }
    picture.save(to).unwrap();
}
