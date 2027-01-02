//! How a browser and a program it starts write to each other: the length in
//! four bytes, in the order of this processor, then that much JSON. The socket
//! between that program and the app carries the same.

use std::io::{self, Read, Write};

/// A browser takes no more than this from the program.
pub const MOST: usize = 1024 * 1024;

/// Reads one message. `None` when the other side is gone.
pub fn read(from: &mut impl Read) -> io::Result<Option<Vec<u8>>> {
    let mut length = [0_u8; 4];
    match from.read_exact(&mut length) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        Err(e) => return Err(e),
    }
    let length = u32::from_ne_bytes(length) as usize;
    if length > MOST {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "a message is too long",
        ));
    }
    let mut text = vec![0_u8; length];
    from.read_exact(&mut text)?;
    Ok(Some(text))
}

/// Writes one message.
pub fn write(to: &mut impl Write, text: &[u8]) -> io::Result<()> {
    let length = u32::try_from(text.len())
        .ok()
        .filter(|_| text.len() <= MOST)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "a message is too long"))?;
    to.write_all(&length.to_ne_bytes())?;
    to.write_all(text)?;
    to.flush()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn what_is_written_is_read() {
        let mut pipe = Vec::new();
        write(&mut pipe, br#"{"op":"state"}"#).unwrap();
        write(&mut pipe, b"{}").unwrap();
        let mut from = pipe.as_slice();
        assert_eq!(read(&mut from).unwrap().unwrap(), br#"{"op":"state"}"#);
        assert_eq!(read(&mut from).unwrap().unwrap(), b"{}");
        assert!(read(&mut from).unwrap().is_none());
    }

    #[test]
    fn what_is_too_long_is_refused() {
        let length = u32::try_from(MOST + 1).unwrap().to_ne_bytes();
        assert!(read(&mut length.as_slice()).is_err());
        assert!(write(&mut Vec::new(), &vec![b' '; MOST + 1]).is_err());
    }
}
