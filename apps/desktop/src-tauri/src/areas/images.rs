//! What the image editor asks for: pictures of this computer and of the sites,
//! files in every format, and a subject without its background. Nothing of a
//! picture leaves the computer; `cipi_image` does the work.

use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use cipi_image::{Ask, Cutter, Found, ImageError, Picture, MODEL};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Mutex;

use super::{blocking, site_env, site_files, toolbox, Areas};
use crate::error::GuiError;

/// How much of what finds the subject has arrived.
const ARRIVING: &str = "images-arriving";
/// A file larger than this is not a picture for a site.
const MOST: u64 = 200 * 1024 * 1024;

/// Ready after the first picture: reading the model takes a moment.
static CUTTER: LazyLock<Mutex<Option<Cutter>>> = LazyLock::new(Mutex::default);

fn err(code: &str, message: impl Into<String>) -> GuiError {
    GuiError::daemon(code, message)
}

impl From<ImageError> for GuiError {
    fn from(e: ImageError) -> Self {
        let code = match &e {
            ImageError::TooLarge(_) => "too_large",
            ImageError::Download(_) => "download",
            ImageError::Broken | ImageError::Encoder(_) | ImageError::Model(_) => "image",
        };
        err(code, e.to_string())
    }
}

fn named(path: &Path) -> String {
    path.file_name().map_or_else(
        || path.display().to_string(),
        |n| n.to_string_lossy().into_owned(),
    )
}

/// Only pictures: these commands take any path of the computer.
fn picture(path: &Path) -> Result<(), GuiError> {
    if cipi_image::is_picture(path) {
        Ok(())
    } else {
        Err(err("invalid", format!("{} is not a picture.", named(path))))
    }
}

/// What came with a request: what its bytes are, in the `put` header.
fn parts<T: DeserializeOwned>(request: &Request<'_>) -> Result<(T, Vec<u8>), GuiError> {
    let bad = || err("invalid", "The picture did not arrive whole. Try again.");
    let header = request
        .headers()
        .get("put")
        .and_then(|h| h.to_str().ok())
        .and_then(site_files::decoded)
        .ok_or_else(bad)?;
    let what = serde_json::from_str(&header).map_err(|_| bad())?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err(bad());
    };
    Ok((what, bytes.clone()))
}

/// The pictures in a place, and whether there are more than can be shown.
#[derive(Debug, Default, Serialize)]
pub struct Looked {
    pictures: Vec<Found>,
    more: bool,
}

#[tauri::command]
pub async fn images_in_site(site: String) -> Result<Looked, GuiError> {
    let root = site_env::find(&site).await?.root().to_path_buf();
    blocking(move || {
        let (pictures, more) = cipi_image::look(&root);
        Ok(Looked { pictures, more })
    })
    .await
}

/// What was dropped or chosen: pictures, and those inside folders.
#[tauri::command]
pub async fn images_look(paths: Vec<PathBuf>) -> Result<Looked, GuiError> {
    blocking(move || {
        let mut all = Looked::default();
        for path in paths {
            let (found, more) = cipi_image::look(&path);
            all.more |= more;
            all.pictures.extend(found.into_iter().map(|f| Found {
                path: if path.is_dir() {
                    path.join(&f.path).to_string_lossy().into_owned()
                } else {
                    f.path
                },
                ..f
            }));
        }
        Ok(all)
    })
    .await
}

#[tauri::command]
pub async fn images_read(path: PathBuf) -> Result<Response, GuiError> {
    blocking(move || {
        picture(&path)?;
        let trouble = |e: std::io::Error| {
            err(
                "unreadable",
                format!("{} cannot be read: {e}", named(&path)),
            )
        };
        if std::fs::metadata(&path).map_err(trouble)?.len() > MOST {
            return Err(err("too_large", "This picture is over 200 MB."));
        }
        Ok(Response::new(std::fs::read(&path).map_err(trouble)?))
    })
    .await
}

#[derive(Deserialize)]
struct Put {
    path: PathBuf,
    /// Take the place of a file that is there.
    replace: bool,
}

/// Saves a picture where the user said. It is written beside it first, so that
/// the old one is there until the new one is whole.
#[tauri::command]
pub async fn images_write(request: Request<'_>) -> Result<(), GuiError> {
    let (Put { path, replace }, bytes) = parts(&request)?;
    blocking(move || write(&path, replace, &bytes)).await
}

fn write(path: &Path, replace: bool, bytes: &[u8]) -> Result<(), GuiError> {
    picture(path)?;
    if !replace && path.exists() {
        return Err(err(
            "exists",
            format!("There is already a {}.", named(path)),
        ));
    }
    let trouble = |e: std::io::Error| {
        err(
            "unwritable",
            format!("{} cannot be saved: {e}", named(path)),
        )
    };
    let half = path.with_file_name(format!(".{}.part", named(path)));
    std::fs::write(&half, bytes)
        .and_then(|()| std::fs::rename(&half, path))
        .map_err(|e| {
            let _ = std::fs::remove_file(&half);
            trouble(e)
        })
}

#[tauri::command]
pub async fn images_trash(path: PathBuf) -> Result<(), GuiError> {
    blocking(move || {
        picture(&path)?;
        trash::delete(&path).map_err(|e| {
            err(
                "internal",
                format!("{} stays where it is: {e}", named(&path)),
            )
        })
    })
    .await
}

#[derive(Deserialize)]
struct Pixels {
    width: u32,
    height: u32,
}

#[derive(Deserialize)]
struct Encode {
    #[serde(flatten)]
    pixels: Pixels,
    #[serde(flatten)]
    ask: Ask,
}

/// Pixels as a file.
#[tauri::command]
pub async fn images_encode(request: Request<'_>) -> Result<Response, GuiError> {
    let (Encode { pixels, ask }, bytes) = parts(&request)?;
    blocking(move || {
        let picture = Picture::new(pixels.width, pixels.height, bytes)?;
        Ok(Response::new(cipi_image::encode(&picture, &ask)?))
    })
    .await
}

fn folder(app: &AppHandle) -> PathBuf {
    app.state::<Areas>().dir.join("images")
}

/// What finds the subject: whether it is here, and how large it is.
#[derive(Serialize)]
pub struct Finder {
    ready: bool,
    size: u64,
}

#[tauri::command]
pub fn images_finder(app: AppHandle) -> Finder {
    Finder {
        ready: folder(&app).join(MODEL.name).is_file(),
        size: MODEL.size,
    }
}

/// How much each pixel belongs to the subject. The first time it downloads
/// what finds it.
#[tauri::command]
pub async fn images_cut(app: AppHandle, request: Request<'_>) -> Result<Response, GuiError> {
    let (Pixels { width, height }, bytes) = parts(&request)?;
    let picture = Picture::new(width, height, bytes)?;
    let mut kept = CUTTER.lock().await;
    let cutter = if let Some(cutter) = kept.as_ref() {
        cutter.clone()
    } else {
        let (proxy, _) = toolbox::surroundings().await?;
        let told = {
            let app = app.clone();
            let mut last = 0;
            move |arrived: u64| {
                // Some forty times, not one for each packet.
                if arrived - last > MODEL.size / 40 || arrived == MODEL.size {
                    last = arrived;
                    let _ = app.emit(ARRIVING, (arrived, MODEL.size));
                }
            }
        };
        let file = cipi_image::bring(&MODEL, &folder(&app), &proxy, told).await?;
        let cutter = blocking(move || Ok(Cutter::load(&file)?)).await?;
        kept.insert(cutter).clone()
    };
    drop(kept);
    blocking(move || Ok(Response::new(cutter.cut(&picture)?))).await
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn takes_only_pictures_and_asks_before_replacing() {
        let dir = std::env::temp_dir().join(format!("cipi-images-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let at = dir.join("a.webp");
        write(&at, false, b"one").unwrap();
        assert_eq!(write(&at, false, b"two").unwrap_err().code, "exists");
        write(&at, true, b"two").unwrap();
        assert_eq!(std::fs::read(&at).unwrap(), b"two");
        assert_eq!(
            write(&dir.join(".bashrc"), true, b"x").unwrap_err().code,
            "invalid"
        );
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reads_what_to_make() {
        let ask: Encode = serde_json::from_str(
            r#"{"width":4,"height":3,"format":"webp","quality":80,"size":[2,1]}"#,
        )
        .unwrap();
        assert_eq!((ask.pixels.width, ask.ask.size), (4, Some((2, 1))));
    }
}
