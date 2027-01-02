//! What the computer is doing, and for whom.

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;
use sysinfo::{
    CpuRefreshKind, Disks, MemoryRefreshKind, Pid, ProcessRefreshKind, ProcessesToUpdate,
    RefreshKind, System, UpdateKind,
};

/// A measure of the computer.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Sample {
    /// When, in milliseconds since 1970.
    pub at: i64,
    /// How busy it is, of 100.
    pub cpu: f32,
    /// Memory in use, in bytes.
    pub memory: u64,
}

/// What a group of processes takes.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Taken {
    /// What it is: `PHP 8.4`, `MySQL`, the program of a site.
    pub name: String,
    /// The site it works for, when it is one.
    pub site: Option<String>,
    /// `php`, `service`, `site` or `cipi`.
    pub kind: &'static str,
    /// How many processes.
    pub processes: u32,
    /// Of one processor, in hundredths: two that are full are 200.
    pub cpu: f32,
    /// Memory, in bytes.
    pub memory: u64,
    /// Since when the oldest runs, in milliseconds since 1970.
    pub since: i64,
}

/// The computer, and what Cipi and the sites take of it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct View {
    /// How many processors.
    pub cores: usize,
    /// The memory there is, in bytes.
    pub memory: u64,
    /// The disk the sites are on: its size, and what is free.
    pub disk: Option<(u64, u64)>,
    /// The last measures, the oldest first.
    pub samples: Vec<Sample>,
    /// Who takes what, the most memory first.
    pub taken: Vec<Taken>,
}

/// Where things are, to know whose a process is.
#[derive(Debug, Clone, Default)]
pub struct Places {
    /// The data folder of Cipi: what runs from there is its own.
    pub data: PathBuf,
    /// The sites: name and folder.
    pub sites: Vec<(String, PathBuf)>,
}

/// The name of what runs, the site it works for, and its kind.
type Owner = (String, Option<String>, &'static str);

/// Measures kept: an hour of one every five seconds.
const KEPT: usize = 720;

/// Looks at the computer, and remembers how it was.
pub struct Machine {
    system: System,
    samples: VecDeque<Sample>,
    looked: Option<Instant>,
}

impl std::fmt::Debug for Machine {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Machine")
            .field("samples", &self.samples.len())
            .finish_non_exhaustive()
    }
}

impl Default for Machine {
    fn default() -> Self {
        let what = RefreshKind::nothing()
            .with_cpu(CpuRefreshKind::nothing().with_cpu_usage())
            .with_memory(MemoryRefreshKind::nothing().with_ram());
        Self {
            system: System::new_with_specifics(what),
            samples: VecDeque::new(),
            looked: None,
        }
    }
}

impl Machine {
    /// Measures now. How busy a processor is can only be said between two
    /// looks, so the first time waits a moment.
    pub fn look(&mut self, places: &Places) -> View {
        if self.looked.is_none() {
            self.refresh();
            std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        }
        let soon = self
            .looked
            .is_some_and(|at| at.elapsed() < sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
        if !soon || self.samples.is_empty() {
            self.refresh();
            let now = SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .unwrap_or(Duration::ZERO);
            self.samples.push_back(Sample {
                at: i64::try_from(now.as_millis()).unwrap_or(0),
                cpu: self.system.global_cpu_usage(),
                memory: self.system.used_memory(),
            });
            while self.samples.len() > KEPT {
                self.samples.pop_front();
            }
            self.looked = Some(Instant::now());
        }
        View {
            cores: self.system.cpus().len(),
            memory: self.system.total_memory(),
            disk: disk_of(&places.data),
            samples: self.samples.iter().copied().collect(),
            taken: self.taken(places),
        }
    }

    fn refresh(&mut self) {
        self.system.refresh_cpu_usage();
        self.system.refresh_memory();
        self.system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing()
                .with_cpu()
                .with_memory()
                .with_exe(UpdateKind::OnlyIfNotSet)
                .with_cmd(UpdateKind::OnlyIfNotSet)
                .with_cwd(UpdateKind::OnlyIfNotSet),
        );
    }

    fn taken(&self, places: &Places) -> Vec<Taken> {
        let mut whose: HashMap<Pid, Option<Owner>> = HashMap::new();
        let mut all: HashMap<(String, Option<String>), Taken> = HashMap::new();
        for (pid, process) in self.system.processes() {
            // On Linux a thread is listed beside its process.
            if process.thread_kind().is_some() {
                continue;
            }
            let Some((name, site, kind)) = self.owner(*pid, places, &mut whose, 0) else {
                continue;
            };
            let entry = all.entry((name.clone(), site.clone())).or_insert(Taken {
                name,
                site,
                kind,
                processes: 0,
                cpu: 0.0,
                memory: 0,
                since: i64::MAX,
            });
            entry.processes += 1;
            entry.cpu += process.cpu_usage();
            entry.memory += process.memory();
            let started = i64::try_from(process.start_time()).unwrap_or(0) * 1000;
            entry.since = entry.since.min(started);
        }
        let mut all: Vec<Taken> = all.into_values().collect();
        all.sort_by(|a, b| b.memory.cmp(&a.memory).then_with(|| a.name.cmp(&b.name)));
        all
    }

    /// Whose a process is: by what it runs, by where, or by who started it.
    fn owner(
        &self,
        pid: Pid,
        places: &Places,
        known: &mut HashMap<Pid, Option<Owner>>,
        depth: u8,
    ) -> Option<Owner> {
        if let Some(owner) = known.get(&pid) {
            return owner.clone();
        }
        let process = self.system.process(pid)?;
        let words: Vec<String> = process
            .cmd()
            .iter()
            .map(|w| w.to_string_lossy().into_owned())
            .collect();
        let found = whose(
            &process.name().to_string_lossy(),
            process.exe(),
            &words,
            process.cwd(),
            places,
        )
        .or_else(|| {
            // What a program of a site starts works for it too.
            let parent = process.parent().filter(|_| depth < 6)?;
            self.owner(parent, places, known, depth + 1)
                .filter(|(_, site, _)| site.is_some())
        });
        known.insert(pid, found.clone());
        found
    }
}

/// The services, by the program that is theirs.
const SERVICES: &[(&str, &str)] = &[
    ("mariadbd", "MariaDB"),
    ("mysqld", "MySQL"),
    ("postgres", "PostgreSQL"),
    ("redis-server", "Redis"),
    ("valkey-server", "Redis"),
    ("mongod", "MongoDB"),
    ("meilisearch", "Meilisearch"),
    ("versitygw", "Object storage"),
];

fn whose(
    name: &str,
    exe: Option<&Path>,
    words: &[String],
    cwd: Option<&Path>,
    places: &Places,
) -> Option<Owner> {
    let first = words.first().map_or("", String::as_str);
    let program = exe
        .and_then(Path::file_name)
        .map_or_else(|| name.to_owned(), |n| n.to_string_lossy().into_owned());
    let ours =
        exe.is_some_and(|e| !places.data.as_os_str().is_empty() && e.starts_with(&places.data));
    if program.starts_with("php-fpm") || first.starts_with("php-fpm:") {
        // `php-fpm: pool cipi-8.4`, or `…/php-8.4/sbin/php-fpm`.
        let text = format!(
            "{first} {}",
            exe.map(Path::display)
                .map(|d| d.to_string())
                .unwrap_or_default()
        );
        let version = ["cipi-", "php-"].iter().find_map(|mark| {
            text.split(mark).skip(1).find_map(|rest| {
                let v: String = rest
                    .chars()
                    .take_while(|c| c.is_ascii_digit() || *c == '.')
                    .collect();
                let v = v.trim_end_matches('.').to_owned();
                v.contains('.').then_some(v)
            })
        });
        return (ours || text.contains("cipi-")).then(|| {
            let name = version.map_or_else(|| "PHP".to_owned(), |v| format!("PHP {v}"));
            (name, None, "php")
        });
    }
    if ours {
        if let Some((_, service)) = SERVICES.iter().find(|(p, _)| program == *p) {
            return Some(((*service).to_owned(), None, "service"));
        }
    }
    if matches!(program.as_str(), "cipid" | "cipi-desktop" | "Cipi") {
        return Some(("Cipi".to_owned(), None, "cipi"));
    }
    // A program in the folder of a site, started by Cipi or by hand.
    let site = cwd.and_then(|cwd| {
        places
            .sites
            .iter()
            .filter(|(_, root)| cwd.starts_with(root))
            .max_by_key(|(_, root)| root.as_os_str().len())
    })?;
    // A shell that is only open there takes nothing of note.
    if matches!(
        program.as_str(),
        "bash" | "zsh" | "sh" | "fish" | "login" | "git"
    ) {
        return None;
    }
    Some((says(&program, words), Some(site.0.clone()), "site"))
}

/// What a program does, in the words it was started with: `php artisan
/// queue:work`, `vite`.
fn says(program: &str, words: &[String]) -> String {
    let short = |w: &str| w.rsplit('/').next().unwrap_or(w).to_owned();
    let mut rest = words.iter().skip(1).filter(|w| !w.starts_with('-'));
    match rest.next().map(|w| short(w)) {
        Some(script) if script == "artisan" || script == "console" => match rest.next() {
            Some(command) => format!("{script} {command}"),
            None => script,
        },
        Some(script)
            if matches!(
                program,
                "node" | "bun" | "deno" | "python3" | "python" | "ruby"
            ) =>
        {
            script
                .trim_end_matches(".js")
                .trim_end_matches(".mjs")
                .to_owned()
        }
        _ => program.to_owned(),
    }
}

/// The disk a folder is on.
fn disk_of(folder: &Path) -> Option<(u64, u64)> {
    let disks = Disks::new_with_refreshed_list();
    disks
        .iter()
        .filter(|d| folder.starts_with(d.mount_point()))
        .max_by_key(|d| d.mount_point().as_os_str().len())
        .map(|d| (d.total_space(), d.available_space()))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]
mod tests {
    use super::*;

    fn places() -> Places {
        Places {
            data: PathBuf::from("/data/cipi"),
            sites: vec![
                ("shop".to_owned(), PathBuf::from("/srv/shop")),
                ("docs".to_owned(), PathBuf::from("/srv/shop/docs")),
            ],
        }
    }

    fn owner(exe: &str, words: &[&str], cwd: &str) -> Option<Owner> {
        let words: Vec<String> = words.iter().map(|w| (*w).to_owned()).collect();
        whose(
            "x",
            Some(Path::new(exe)),
            &words,
            Some(Path::new(cwd)),
            &places(),
        )
    }

    #[test]
    fn knows_whose_a_process_is() {
        let php = owner(
            "/data/cipi/php/php-8.4/sbin/php-fpm",
            &["php-fpm: pool cipi-8.4"],
            "/",
        );
        assert_eq!(php, Some(("PHP 8.4".to_owned(), None, "php")));
        let db = owner(
            "/data/cipi/services/mariadb/bin/mariadbd",
            &["mariadbd"],
            "/",
        );
        assert_eq!(db.unwrap().0, "MariaDB");
        // Somebody else's.
        assert_eq!(owner("/usr/sbin/mysqld", &["mysqld"], "/"), None);
        assert_eq!(
            owner("/usr/sbin/php-fpm8.3", &["php-fpm: pool www"], "/"),
            None
        );
        let worker = owner(
            "/data/cipi/php/php-8.4/bin/php",
            &["php", "/srv/shop/artisan", "queue:work", "--tries=3"],
            "/srv/shop",
        );
        assert_eq!(
            worker,
            Some((
                "artisan queue:work".to_owned(),
                Some("shop".to_owned()),
                "site"
            ))
        );
        let vite = owner(
            "/opt/node/bin/node",
            &["node", "/srv/shop/docs/node_modules/.bin/vite"],
            "/srv/shop/docs",
        );
        assert_eq!(
            vite,
            Some(("vite".to_owned(), Some("docs".to_owned()), "site"))
        );
        assert_eq!(owner("/bin/zsh", &["-zsh"], "/srv/shop"), None);
    }

    #[test]
    fn measures_this_computer() {
        let mut machine = Machine::default();
        let me = std::env::current_dir().unwrap();
        let places = Places {
            data: PathBuf::from("/"),
            sites: vec![("me".to_owned(), me)],
        };
        let view = machine.look(&places);
        assert!(view.cores > 0 && view.memory > 0);
        assert_eq!(view.samples.len(), 1);
        let mine = view.taken.iter().find(|t| t.site.as_deref() == Some("me"));
        assert!(mine.is_some_and(|t| t.memory > 0 && t.since > 0));
    }
}
