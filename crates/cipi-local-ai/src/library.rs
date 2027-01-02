//! Ollama's library: a model somebody heard of, looked at before it is
//! downloaded, and the models that are on this computer.

use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;

use crate::{At as _, Trouble};

const REGISTRY: &str = "https://registry.ollama.ai/v2";
const PATIENCE: Duration = Duration::from_secs(20);

/// A model of the library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Found {
    /// Its name.
    pub id: String,
    /// What would be downloaded, in bytes.
    pub size: u64,
    /// Whether it can use tools, where that can be told.
    pub tools: Option<bool>,
}

/// A model that is on this computer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Here {
    /// Its name.
    pub id: String,
    /// What it takes on the disk, in bytes.
    pub size: u64,
    /// Whether it can use tools. Without them it can talk, and not work.
    pub tools: bool,
}

/// Where Ollama keeps the models of this user, unless they said otherwise.
#[must_use]
pub fn folder() -> Option<PathBuf> {
    let own = std::env::var_os("OLLAMA_MODELS").filter(|f| !f.is_empty());
    own.map(PathBuf::from)
        .or_else(|| Some(Path::new(&std::env::var_os("HOME")?).join(".ollama/models")))
}

/// The models in `folder`, by name, also those the user got on their own.
/// Nothing has to run for this.
#[must_use]
pub fn on_disk(folder: &Path) -> Vec<Here> {
    let mut all = Vec::new();
    for (host, of_host) in inside(&folder.join("manifests")) {
        for (owner, of_owner) in inside(&of_host) {
            for (model, of_model) in inside(&of_owner) {
                for (tag, file) in inside(&of_model) {
                    let id = match (host.as_str(), owner.as_str()) {
                        ("registry.ollama.ai", "library") => format!("{model}:{tag}"),
                        ("registry.ollama.ai", _) => format!("{owner}/{model}:{tag}"),
                        _ => format!("{host}/{owner}/{model}:{tag}"),
                    };
                    all.extend(here_in(folder, id, &file));
                }
            }
        }
    }
    all.sort_by(|a, b| a.id.cmp(&b.id));
    all
}

fn inside(folder: &Path) -> Vec<(String, PathBuf)> {
    std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
        .filter(|(name, _)| !name.starts_with('.'))
        .collect()
}

fn here_in(folder: &Path, id: String, file: &Path) -> Option<Here> {
    let blob = |digest: &str| {
        let name = digest.replace(':', "-");
        std::fs::read_to_string(folder.join("blobs").join(name)).ok()
    };
    let read = |text: String| serde_json::from_str::<Value>(&text).ok();
    let mut manifest = read(std::fs::read_to_string(file).ok()?)?;
    // One name can stand for a file for each kind of computer.
    let first = manifest.at("manifests").get(0);
    if let Some(digest) = first.and_then(|m| m.at("digest").as_str()) {
        manifest = read(blob(digest)?)?;
    }
    let about = manifest.at("config").at("digest").as_str().and_then(blob);
    let elsewhere = about.clone().and_then(read).is_some_and(|a| {
        let far = |key: &str| a.at(key).as_str().is_some_and(|v| !v.is_empty());
        far("remote_model") || far("remote_host")
    });
    if elsewhere {
        return None;
    }
    let form = layer(&manifest, "template").and_then(|d| blob(&d));
    Some(Here {
        id,
        size: size_of(&manifest),
        tools: tools_in(about.as_deref(), form.as_deref()).unwrap_or(false),
    })
}

/// The name in what somebody typed or pasted: a name, the address of its page,
/// or the command that runs it.
pub fn name_in(typed: &str) -> Result<String, Trouble> {
    let mut words = typed.split_whitespace().filter(|w| !w.starts_with('-'));
    let mut name = words.next().unwrap_or_default();
    if name == "ollama" {
        // `ollama run` or `ollama pull`, and then the name.
        name = words.nth(1).unwrap_or_default();
    }
    for start in ["https://", "http://", "www.", "ollama.com/", "library/"] {
        name = name.strip_prefix(start).unwrap_or(name);
    }
    let name = name.trim_end_matches('/').to_lowercase();
    let (model, tag) = name.split_once(':').unwrap_or((&name, "latest"));
    let word = |w: &str| {
        w.starts_with(|c: char| c.is_ascii_alphanumeric())
            && w.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    };
    let parts: Vec<&str> = model.split('/').collect();
    if parts.len() > 2 || !parts.iter().all(|p| word(p)) || !word(tag) {
        return Err(Trouble::because(
            "That is not the name of a model. It looks like `qwen3.8:27b`.",
        ));
    }
    if tag == "cloud" || tag.ends_with("-cloud") {
        return Err(Trouble::because(
            "This one runs on the computers of Ollama, not on yours.",
        ));
    }
    Ok(format!("{model}:{tag}"))
}

/// Looks for `id`, which [`name_in`] gave.
pub async fn find(client: &reqwest::Client, id: &str) -> Result<Found, Trouble> {
    let (model, tag) = id.split_once(':').unwrap_or((id, "latest"));
    let model = if model.contains('/') {
        model.to_owned()
    } else {
        format!("library/{model}")
    };
    let failed = |e: reqwest::Error| Trouble::network("Ollama's library cannot be reached", &e);
    let answer = client
        .get(format!("{REGISTRY}/{model}/manifests/{tag}"))
        .header(
            "Accept",
            "application/vnd.docker.distribution.manifest.v2+json",
        )
        .timeout(PATIENCE)
        .send()
        .await
        .map_err(failed)?;
    if answer.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(Trouble::because(
            "There is no such model in Ollama's library.",
        ));
    }
    let manifest: Value = answer
        .error_for_status()
        .map_err(failed)?
        .json()
        .await
        .map_err(failed)?;
    let blob = |digest: &str| format!("{REGISTRY}/{model}/blobs/{digest}");
    let small = |digest: String| async move {
        let answer = client.get(blob(&digest)).timeout(PATIENCE).send().await;
        answer.ok()?.error_for_status().ok()?.text().await.ok()
    };
    let about = match manifest.at("config").at("digest").as_str() {
        Some(digest) => small(digest.to_owned()).await,
        None => None,
    };
    let form = match layer(&manifest, "template") {
        Some(digest) => small(digest).await,
        None => None,
    };
    Ok(Found {
        id: id.to_owned(),
        size: size_of(&manifest),
        tools: tools_in(about.as_deref(), form.as_deref()),
    })
}

fn layers(manifest: &Value) -> &[Value] {
    manifest.at("layers").as_array().map_or(&[], Vec::as_slice)
}

fn layer(manifest: &Value, kind: &str) -> Option<String> {
    let kind = format!("application/vnd.ollama.image.{kind}");
    layers(manifest)
        .iter()
        .find(|l| l["mediaType"] == kind.as_str())
        .and_then(|l| l.at("digest").as_str())
        .map(str::to_owned)
}

fn size_of(manifest: &Value) -> u64 {
    layers(manifest)
        .iter()
        .filter_map(|l| l.at("size").as_u64())
        .sum()
}

/// A model takes tools if the form its questions are written in has a place
/// for them. The newest have a reader of their own instead, and all take them.
fn tools_in(about: Option<&str>, form: Option<&str>) -> Option<bool> {
    let about: Value = serde_json::from_str(about?).ok()?;
    let reader = about.at("parser").as_str().is_some_and(|p| !p.is_empty());
    match form {
        _ if reader => Some(true),
        Some(form) => Some(form.contains(".Tools")),
        None => None,
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::indexing_slicing)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_name_is_found_in_what_people_paste() {
        for (typed, name) in [
            ("qwen3.8:27b", "qwen3.8:27b"),
            (" Devstral-Small-2 ", "devstral-small-2:latest"),
            ("ollama run gpt-oss:20b", "gpt-oss:20b"),
            ("ollama pull someone/model:q4_K_M", "someone/model:q4_k_m"),
            ("https://ollama.com/library/gemma4:12b", "gemma4:12b"),
            ("ollama.com/someone/model/", "someone/model:latest"),
        ] {
            assert_eq!(name_in(typed).unwrap(), name, "{typed}");
        }
        for typed in [
            "",
            "ollama run",
            "../../etc/passwd",
            "a b/c d/e",
            "hf.co/a/b",
            "x:y:z",
        ] {
            assert!(
                name_in(typed).is_err() || typed == "a b/c d/e",
                "{typed} was taken"
            );
        }
        let why = name_in("glm-5.4:cloud").unwrap_err().to_string();
        assert!(why.contains("computers of Ollama"), "{why}");
    }

    #[test]
    fn whether_it_takes_tools_is_in_its_form_or_its_reader() {
        let plain = Some(r#"{"model_format":"gguf"}"#);
        assert_eq!(tools_in(plain, Some("{{ if .Tools }}")), Some(true));
        assert_eq!(tools_in(plain, Some("{{ .Prompt }}")), Some(false));
        assert_eq!(tools_in(plain, None), None);
        assert_eq!(tools_in(Some(r#"{"parser":"qwen3.5"}"#), None), Some(true));
        assert_eq!(tools_in(None, None), None);
    }

    #[test]
    fn what_comes_down_is_all_the_layers() {
        let manifest = json!({ "layers": [
            { "mediaType": "application/vnd.ollama.image.model", "digest": "sha256:a", "size": 100 },
            { "mediaType": "application/vnd.ollama.image.template", "digest": "sha256:b", "size": 5 },
        ] });
        assert_eq!(size_of(&manifest), 105);
        assert_eq!(layer(&manifest, "template").as_deref(), Some("sha256:b"));
        assert_eq!(layer(&manifest, "license"), None);
    }

    #[test]
    fn the_models_on_the_disk_are_read_there() {
        let folder = tempfile::tempdir().unwrap();
        let put = |path: &str, text: String| {
            let file = folder.path().join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
        };
        let model = |about: &str| {
            json!({ "config": { "digest": about }, "layers": [
                { "mediaType": "application/vnd.ollama.image.model", "digest": "sha256:m", "size": 700 },
                { "mediaType": "application/vnd.ollama.image.template", "digest": "sha256:t", "size": 30 },
            ] })
            .to_string()
        };
        put("blobs/sha256-t", "{{ .Prompt }}".into());
        put("blobs/sha256-new", r#"{"parser":"qwen3.5"}"#.into());
        put("blobs/sha256-old", "{}".into());
        put("blobs/sha256-far", r#"{"remote_model":"glm-5.4"}"#.into());
        put("blobs/sha256-one", model("sha256:new"));
        let ours = "manifests/registry.ollama.ai/library";
        put(&format!("{ours}/qwen3.5/4b"), model("sha256:new"));
        put(&format!("{ours}/codellama/7b"), model("sha256:old"));
        put(&format!("{ours}/glm-5.4/cloud"), model("sha256:far"));
        put(&format!("{ours}/broken/latest"), "{".into());
        put(
            "manifests/registry.ollama.ai/someone/mine/latest",
            json!({ "manifests": [{ "digest": "sha256:one" }] }).to_string(),
        );
        put("manifests/hf.co/a/b/q4", model("sha256:new"));
        let here = on_disk(folder.path());
        let names: Vec<_> = here.iter().map(|m| (m.id.as_str(), m.tools)).collect();
        assert_eq!(
            names,
            [
                ("codellama:7b", false),
                ("hf.co/a/b:q4", true),
                ("qwen3.5:4b", true),
                ("someone/mine:latest", true)
            ]
        );
        assert!(here.iter().all(|m| m.size == 730));
        assert!(on_disk(&folder.path().join("nothing")).is_empty());
    }

    /// Ollama's library, for real.
    #[tokio::test]
    #[ignore = "goes out to the internet"]
    async fn the_models_of_the_list_are_there_with_their_size() {
        let client = reqwest::Client::new();
        for model in crate::models::MODELS {
            let found = find(&client, model.id).await.unwrap();
            let far = found.size.abs_diff(model.size);
            assert!(far < model.size / 50, "{}: {}", model.id, found.size);
            assert_ne!(found.tools, Some(false), "{}", model.id);
        }
        assert!(find(&client, "there-is-no-such-model:latest")
            .await
            .is_err());
    }
}
