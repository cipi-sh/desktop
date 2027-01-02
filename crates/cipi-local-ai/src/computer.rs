//! What this computer is made of, as far as a model cares: the memory its
//! graphics can use, and how fast that memory is read.

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use tokio::process::Command;

/// A gigabyte as the makers of memory count it.
pub const GIB: u64 = 1024 * 1024 * 1024;
/// How long a program that describes the computer may take.
const ASK: Duration = Duration::from_secs(5);

/// Where a model would run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Graphics {
    /// A Mac with an Apple chip: graphics and programs share the memory.
    Shared,
    /// A graphics card with a memory of its own.
    Card,
    /// Nothing that helps: the processor does it all, slowly.
    None,
}

/// A computer, seen by a model.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Computer {
    /// What its maker calls the chip, or the graphics card.
    pub chip: String,
    /// All its memory.
    pub memory: u64,
    /// Where a model would run.
    pub graphics: Graphics,
    /// The memory a model may take, at most.
    pub usable: u64,
    /// How many bytes of that memory are read in a second, when it is known.
    pub bandwidth: Option<u64>,
    /// What is free on the disk of the models.
    pub free: Option<u64>,
}

impl Computer {
    /// This one. `models` is where the models are, or would be.
    pub async fn here(models: &Path) -> Self {
        let free = free_on(models);
        if cfg!(target_os = "macos") {
            let chip = said("sysctl", &["-n", "machdep.cpu.brand_string"]).await;
            let memory = said("sysctl", &["-n", "hw.memsize"]).await;
            let memory = memory.and_then(|m| m.parse().ok()).unwrap_or(0);
            return Self::mac(chip.as_deref().unwrap_or("Mac"), memory, free);
        }
        let memory = tokio::fs::read_to_string("/proc/meminfo")
            .await
            .ok()
            .and_then(|text| total_in(&text))
            .unwrap_or(0);
        let cards = said(
            "nvidia-smi",
            &[
                "--query-gpu=name,memory.total",
                "--format=csv,noheader,nounits",
            ],
        )
        .await;
        let card = cards
            .as_deref()
            .and_then(nvidia_in)
            .or_else(|| amd_in(Path::new("/sys/class/drm")));
        let chip = tokio::fs::read_to_string("/proc/cpuinfo")
            .await
            .ok()
            .and_then(|text| processor_in(&text));
        Self::other(chip.as_deref(), memory, card, free)
    }

    /// A Mac with `chip` and `memory`.
    #[must_use]
    pub fn mac(chip: &str, memory: u64, free: Option<u64>) -> Self {
        let chip = chip.trim();
        if !chip.starts_with("Apple") {
            // Ollama has no use for the graphics of a Mac with an Intel chip.
            return Self::other(Some(chip), memory, None, free);
        }
        // What macOS lets the graphics take, unless somebody raised it: two
        // thirds up to 36 GB, three quarters above. Newer versions give the
        // smaller ones a little more, so this is never too much.
        let usable = if memory <= 36 * GIB {
            memory / 3 * 2
        } else {
            memory / 4 * 3
        };
        Self {
            chip: chip.to_owned(),
            memory,
            graphics: Graphics::Shared,
            usable,
            bandwidth: Some(apple_bandwidth(chip) * 1_000_000_000),
            free,
        }
    }

    /// Any other computer, with the `card` that has the most memory.
    #[must_use]
    pub fn other(
        chip: Option<&str>,
        memory: u64,
        card: Option<(String, u64)>,
        free: Option<u64>,
    ) -> Self {
        match card {
            // With less than this a card holds nothing that is worth it.
            Some((name, own)) if own >= 6 * GIB => Self {
                chip: name,
                memory,
                graphics: Graphics::Card,
                // The desktop is drawn with it too.
                usable: own.saturating_sub(GIB),
                bandwidth: None,
                free,
            },
            _ => Self {
                chip: chip.unwrap_or("This computer").to_owned(),
                memory,
                graphics: Graphics::None,
                usable: memory / 2,
                bandwidth: None,
                free,
            },
        }
    }
}

/// How many GB a second the memory of an Apple chip gives, as Apple publishes
/// it. Where a chip came in two versions this is the slower one.
fn apple_bandwidth(chip: &str) -> u64 {
    let mut words = chip.split_whitespace().skip(1);
    let number: u32 = words
        .next()
        .and_then(|w| w.strip_prefix('M'))
        .and_then(|n| n.parse().ok())
        .unwrap_or(1);
    match (number, words.next().unwrap_or("")) {
        (1, "") => 68,
        (1 | 2, "Pro") => 200,
        (1 | 2, "Max") => 400,
        (2 | 3, "") => 100,
        (3, "Pro") => 150,
        (3, "Max") => 300,
        (4, "") => 120,
        (4, "Pro") => 273,
        (4, "Max") => 410,
        (_, "Pro") => 307,
        (_, "Max") => 460,
        (1..=4, "Ultra") => 800,
        (_, "Ultra") => 1200,
        _ => 153,
    }
}

/// The first line a program writes, if it is here and answers.
async fn said(program: &str, args: &[&str]) -> Option<String> {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let out = tokio::time::timeout(ASK, command.output())
        .await
        .ok()?
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    (out.status.success() && !text.is_empty()).then_some(text)
}

fn total_in(meminfo: &str) -> Option<u64> {
    let line = meminfo.lines().find_map(|l| l.strip_prefix("MemTotal:"))?;
    let kib: u64 = line.split_whitespace().next()?.parse().ok()?;
    Some(kib * 1024)
}

fn processor_in(cpuinfo: &str) -> Option<String> {
    let line = cpuinfo.lines().find(|l| l.starts_with("model name"))?;
    let name = line.split_once(':')?.1.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

/// The card with the most memory in what `nvidia-smi` lists.
fn nvidia_in(list: &str) -> Option<(String, u64)> {
    list.lines()
        .filter_map(|line| {
            let (name, mib) = line.rsplit_once(',')?;
            let mib: u64 = mib.trim().parse().ok()?;
            Some((name.trim().to_owned(), mib * 1024 * 1024))
        })
        .max_by_key(|(_, own)| *own)
}

/// The memory of an AMD card, which the system itself knows.
fn amd_in(folder: &Path) -> Option<(String, u64)> {
    std::fs::read_dir(folder)
        .ok()?
        .filter_map(|entry| {
            let own = entry.ok()?.path().join("device/mem_info_vram_total");
            std::fs::read_to_string(own).ok()?.trim().parse().ok()
        })
        .max()
        .map(|own| ("AMD graphics".to_owned(), own))
}

/// What is free where `folder` is, or where it would be.
fn free_on(folder: &Path) -> Option<u64> {
    let there = folder.ancestors().find(|f| f.exists())?;
    let disk = nix::sys::statvfs::statvfs(there).ok()?;
    // Their width depends on the system.
    #[allow(clippy::unnecessary_cast, clippy::cast_lossless)]
    let bytes = (disk.blocks_available() as u64).saturating_mul(disk.fragment_size() as u64);
    Some(bytes)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn a_mac_gives_its_graphics_a_part_of_the_memory() {
        let small = Computer::mac("Apple M4", 16 * GIB, None);
        assert_eq!(small.graphics, Graphics::Shared);
        assert!((10 * GIB..11 * GIB).contains(&small.usable));
        assert_eq!(small.bandwidth, Some(120_000_000_000));
        let large = Computer::mac("Apple M5 Max", 128 * GIB, None);
        assert_eq!(large.usable, 96 * GIB);
        assert_eq!(large.bandwidth, Some(460_000_000_000));
        // One that is not out yet is not slower than the last one known.
        let next = Computer::mac("Apple M7 Pro", 64 * GIB, None);
        assert_eq!(next.bandwidth, Some(307_000_000_000));
    }

    #[test]
    fn a_mac_with_an_intel_chip_has_only_its_processor() {
        let old = Computer::mac("Intel(R) Core(TM) i7-9750H CPU", 16 * GIB, None);
        assert_eq!(old.graphics, Graphics::None);
        assert_eq!(old.usable, 8 * GIB);
    }

    #[test]
    fn the_largest_card_counts_and_a_small_one_does_not() {
        let list = "NVIDIA GeForce GT 1030, 2048\nNVIDIA GeForce RTX 4090, 24564\n";
        let card = nvidia_in(list).unwrap();
        assert_eq!(card.0, "NVIDIA GeForce RTX 4090");
        let with = Computer::other(Some("Ryzen"), 64 * GIB, Some(card), None);
        assert_eq!(with.graphics, Graphics::Card);
        assert!(with.usable > 22 * GIB && with.usable < 24 * GIB);
        let without = Computer::other(
            Some("Ryzen"),
            64 * GIB,
            nvidia_in("NVIDIA GeForce GT 1030, 2048"),
            None,
        );
        assert_eq!(without.graphics, Graphics::None);
        assert_eq!(without.chip, "Ryzen");
        assert_eq!(nvidia_in("No devices were found"), None);
    }

    #[test]
    fn what_linux_says_of_itself_is_read() {
        assert_eq!(
            total_in("MemTotal:       16384 kB\nMemFree: 1 kB"),
            Some(16 * 1024 * 1024)
        );
        assert_eq!(
            processor_in("processor\t: 0\nmodel name\t: AMD Ryzen 9\n").as_deref(),
            Some("AMD Ryzen 9")
        );
    }

    #[tokio::test]
    async fn this_computer_is_described() {
        let folder = tempfile::tempdir().unwrap();
        let here = Computer::here(&folder.path().join("not/yet")).await;
        assert!(here.memory > GIB / 4 && here.usable > 0);
        assert!(here.free.is_some_and(|f| f > 0));
        assert!(!here.chip.is_empty());
    }
}
