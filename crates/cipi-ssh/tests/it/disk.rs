//! An SFTP server over a real folder, as OpenSSH's behaves.

use std::collections::HashMap;
use std::fs::{self, File, Metadata, OpenOptions};
use std::io::ErrorKind;
use std::os::unix::fs::{FileExt, MetadataExt, PermissionsExt};
use std::path::PathBuf;

use russh_sftp::extensions::POSIX_RENAME;
use russh_sftp::protocol::{
    Attrs, Data, File as Named, FileAttributes, Handle, Name, OpenFlags, Packet, SftpHandle,
    SftpString, Status, StatusCode, Version,
};
use russh_sftp::server::StatusReply;

enum Open {
    File(File),
    Folder(Option<Vec<Named>>),
}

pub struct Disk {
    home: PathBuf,
    open: HashMap<Vec<u8>, Open>,
    next: u32,
}

type Reply<T> = Result<T, StatusReply>;

fn failure(error: std::io::Error) -> StatusReply {
    match error.kind() {
        ErrorKind::NotFound => StatusCode::NoSuchFile,
        ErrorKind::PermissionDenied => StatusCode::PermissionDenied,
        _ => StatusCode::Failure,
    }
    .into()
}

fn fine(id: u32) -> Status {
    Status {
        id,
        status_code: StatusCode::Ok,
        error_message: "Ok".into(),
        language_tag: "en".into(),
    }
}

fn attributes(meta: &Metadata) -> FileAttributes {
    FileAttributes {
        size: Some(meta.size()),
        uid: Some(meta.uid()),
        gid: Some(meta.gid()),
        permissions: Some(meta.mode()),
        atime: u32::try_from(meta.atime()).ok(),
        mtime: u32::try_from(meta.mtime()).ok(),
        ..FileAttributes::empty()
    }
}

impl Disk {
    pub fn new(home: PathBuf) -> Self {
        Self {
            home,
            open: HashMap::new(),
            next: 0,
        }
    }

    fn at(&self, path: SftpString) -> PathBuf {
        self.home
            .join(String::from_utf8(path.into_bytes()).unwrap())
    }

    fn keep(&mut self, id: u32, open: Open) -> Handle {
        self.next += 1;
        let name = self.next.to_string();
        self.open.insert(name.clone().into_bytes(), open);
        Handle {
            id,
            handle: SftpHandle::from(&name),
        }
    }

    fn file(&self, handle: &SftpHandle) -> Reply<&File> {
        match self.open.get(handle.as_bytes()) {
            Some(Open::File(file)) => Ok(file),
            _ => Err(StatusCode::Failure.into()),
        }
    }
}

impl russh_sftp::server::Handler for Disk {
    type Error = StatusReply;

    fn unimplemented(&self) -> StatusReply {
        StatusCode::OpUnsupported.into()
    }

    async fn init(&mut self, _: u32, _: HashMap<String, String>) -> Reply<Version> {
        let mut version = Version::new();
        version
            .extensions
            .insert(POSIX_RENAME.to_owned(), "1".to_owned());
        Ok(version)
    }

    async fn open(
        &mut self,
        id: u32,
        filename: SftpString,
        flags: OpenFlags,
        attrs: FileAttributes,
    ) -> Reply<Handle> {
        let path = self.at(filename);
        let mut options = OpenOptions::new();
        options
            .read(flags.contains(OpenFlags::READ))
            .write(flags.contains(OpenFlags::WRITE))
            .truncate(flags.contains(OpenFlags::TRUNCATE));
        if flags.contains(OpenFlags::EXCLUDE) {
            options.create_new(true);
        } else {
            options.create(flags.contains(OpenFlags::CREATE));
        }
        let file = options.open(&path).map_err(failure)?;
        if let Some(mode) = attrs.permissions {
            file.set_permissions(fs::Permissions::from_mode(mode))
                .map_err(failure)?;
        }
        Ok(self.keep(id, Open::File(file)))
    }

    async fn close(&mut self, id: u32, handle: SftpHandle) -> Reply<Status> {
        self.open.remove(handle.as_bytes());
        Ok(fine(id))
    }

    async fn read(&mut self, id: u32, handle: SftpHandle, offset: u64, len: u32) -> Reply<Data> {
        let mut data = vec![0; (len as usize).min(20_000)];
        let read = self
            .file(&handle)?
            .read_at(&mut data, offset)
            .map_err(failure)?;
        if read == 0 {
            return Err(StatusCode::Eof.into());
        }
        data.truncate(read);
        Ok(Data { id, data })
    }

    async fn write(
        &mut self,
        id: u32,
        handle: SftpHandle,
        offset: u64,
        data: Vec<u8>,
    ) -> Reply<Status> {
        self.file(&handle)?
            .write_all_at(&data, offset)
            .map_err(failure)?;
        Ok(fine(id))
    }

    async fn lstat(&mut self, id: u32, path: SftpString) -> Reply<Attrs> {
        let meta = fs::symlink_metadata(self.at(path)).map_err(failure)?;
        Ok(Attrs {
            id,
            attrs: attributes(&meta),
        })
    }

    async fn stat(&mut self, id: u32, path: SftpString) -> Reply<Attrs> {
        let meta = fs::metadata(self.at(path)).map_err(failure)?;
        Ok(Attrs {
            id,
            attrs: attributes(&meta),
        })
    }

    async fn fstat(&mut self, id: u32, handle: SftpHandle) -> Reply<Attrs> {
        let meta = self.file(&handle)?.metadata().map_err(failure)?;
        Ok(Attrs {
            id,
            attrs: attributes(&meta),
        })
    }

    async fn setstat(&mut self, id: u32, path: SftpString, attrs: FileAttributes) -> Reply<Status> {
        if let Some(mode) = attrs.permissions {
            fs::set_permissions(self.at(path), fs::Permissions::from_mode(mode))
                .map_err(failure)?;
        }
        Ok(fine(id))
    }

    async fn opendir(&mut self, id: u32, path: SftpString) -> Reply<Handle> {
        let mut found = Vec::new();
        for entry in fs::read_dir(self.at(path)).map_err(failure)? {
            let entry = entry.map_err(failure)?;
            let meta = entry.metadata().map_err(failure)?;
            let mut named = Named::new(entry.file_name().into_string().unwrap(), attributes(&meta));
            named.longname = "-rw-r--r--    1 deploy   www-data        0 Nov 27 10:12 x".into();
            found.push(named);
        }
        found.push(Named::dummy("."));
        found.push(Named::dummy(".."));
        found.push(Named::dummy("../../escape"));
        Ok(self.keep(id, Open::Folder(Some(found))))
    }

    async fn readdir(&mut self, id: u32, handle: SftpHandle) -> Reply<Name> {
        match self.open.get_mut(handle.as_bytes()) {
            Some(Open::Folder(names)) => names
                .take()
                .map(|files| Name { id, files })
                .ok_or_else(|| StatusCode::Eof.into()),
            _ => Err(StatusCode::Failure.into()),
        }
    }

    async fn remove(&mut self, id: u32, path: SftpString) -> Reply<Status> {
        fs::remove_file(self.at(path)).map_err(failure)?;
        Ok(fine(id))
    }

    async fn mkdir(&mut self, id: u32, path: SftpString, _: FileAttributes) -> Reply<Status> {
        fs::create_dir(self.at(path)).map_err(failure)?;
        Ok(fine(id))
    }

    async fn rmdir(&mut self, id: u32, path: SftpString) -> Reply<Status> {
        fs::remove_dir(self.at(path)).map_err(failure)?;
        Ok(fine(id))
    }

    async fn realpath(&mut self, id: u32, path: SftpString) -> Reply<Name> {
        let path = self.at(path).canonicalize().map_err(failure)?;
        Ok(Name {
            id,
            files: vec![Named::dummy(path.into_os_string().into_string().unwrap())],
        })
    }

    async fn rename(&mut self, id: u32, old: SftpString, new: SftpString) -> Reply<Status> {
        let new = self.at(new);
        if new.exists() {
            return Err(StatusCode::Failure.into());
        }
        fs::rename(self.at(old), new).map_err(failure)?;
        Ok(fine(id))
    }

    async fn readlink(&mut self, id: u32, path: SftpString) -> Reply<Name> {
        let target = fs::read_link(self.at(path)).map_err(failure)?;
        Ok(Name {
            id,
            files: vec![Named::dummy(target.into_os_string().into_string().unwrap())],
        })
    }

    async fn extended(&mut self, id: u32, request: String, data: Vec<u8>) -> Reply<Packet> {
        if request != POSIX_RENAME {
            return Err(self.unimplemented());
        }
        let mut words = Vec::new();
        let mut rest = data.as_slice();
        while let Some((length, after)) = rest.split_first_chunk::<4>() {
            let (word, after) = after.split_at(u32::from_be_bytes(*length) as usize);
            words.push(self.home.join(std::str::from_utf8(word).unwrap()));
            rest = after;
        }
        fs::rename(&words[0], &words[1]).map_err(failure)?;
        Ok(Packet::Status(fine(id)))
    }
}
