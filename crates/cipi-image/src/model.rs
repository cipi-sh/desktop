//! Brings the model that finds the subject, once.

use std::path::Path;
use std::time::Duration;

use cipi_core::network::ResolvedProxy;
use sha2::{Digest, Sha256};

use crate::ImageError;

/// Where a model is, and how to tell that it is that one.
#[derive(Debug, Clone, Copy)]
pub struct Model {
    /// Its file.
    pub name: &'static str,
    /// Where it is downloaded from.
    pub url: &'static str,
    /// SHA-256.
    pub sum: &'static str,
    /// Bytes.
    pub size: u64,
}

/// U²-Net, small (Qin and others, 2020, Apache 2.0), as published by rembg.
pub const MODEL: Model = Model {
    name: "u2netp.onnx",
    url: "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx",
    sum: "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8",
    size: 4_574_861,
};

/// Downloads `model` into `folder`, if it is not there, and returns its bytes.
/// `told` hears how many have arrived.
///
/// # Errors
///
/// When it does not arrive, or it is not what it should be.
pub async fn bring(
    model: &Model,
    folder: &Path,
    proxy: &ResolvedProxy,
    mut told: impl FnMut(u64) + Send,
) -> Result<Vec<u8>, ImageError> {
    let at = folder.join(model.name);
    if let Ok(file) = std::fs::read(&at) {
        if is(model, &file) {
            return Ok(file);
        }
    }
    let trouble = |e: reqwest::Error| ImageError::Download(e.without_url().to_string());
    let builder = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30));
    let client = cipi_remote::through(builder, proxy)
        .and_then(reqwest::ClientBuilder::build)
        .map_err(trouble)?;
    let mut answer = client
        .get(model.url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(trouble)?;
    let mut file = Vec::new();
    while let Some(part) = answer.chunk().await.map_err(trouble)? {
        file.extend(part);
        let arrived = u64::try_from(file.len()).unwrap_or(u64::MAX);
        if arrived > model.size {
            break;
        }
        told(arrived);
    }
    if !is(model, &file) {
        return Err(ImageError::Download(
            "what arrived is not what was asked for. A proxy may have answered in its place."
                .to_owned(),
        ));
    }
    let keep = |e: std::io::Error| ImageError::Download(format!("it cannot be kept: {e}"));
    std::fs::create_dir_all(folder).map_err(keep)?;
    let half = at.with_extension("part");
    std::fs::write(&half, &file).map_err(keep)?;
    std::fs::rename(&half, &at).map_err(keep)?;
    Ok(file)
}

fn is(model: &Model, file: &[u8]) -> bool {
    hex::encode(Sha256::digest(file)) == model.sum
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    async fn serve(body: &'static [u8]) -> &'static str {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/model", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let mut asked = [0; 1024];
                let _ = stream.read(&mut asked).await;
                let head = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(head.as_bytes()).await;
                let _ = stream.write_all(body).await;
            }
        });
        Box::leak(url.into_boxed_str())
    }
    fn none() -> ResolvedProxy {
        ResolvedProxy::off()
    }

    #[tokio::test]
    async fn brings_it_once_and_only_if_it_is_that_one() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("models");
        let mut model = Model {
            name: "a.onnx",
            url: serve(b"hello").await,
            sum: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
            size: 5,
        };
        let mut heard = Vec::new();
        let got = bring(&model, &folder, &none(), |n| heard.push(n))
            .await
            .unwrap();
        assert_eq!(
            (got.as_slice(), heard.last()),
            (b"hello".as_slice(), Some(&5))
        );
        // From the disk.
        model.url = "http://127.0.0.1:1/";
        assert_eq!(
            bring(&model, &folder, &none(), |_| {}).await.unwrap(),
            b"hello"
        );
        // Something else in its place is brought again, and refused.
        std::fs::write(folder.join("a.onnx"), "other").unwrap();
        model.url = serve(b"<html>sign in").await;
        assert!(matches!(
            bring(&model, &folder, &none(), |_| {}).await,
            Err(ImageError::Download(_))
        ));
    }
}
