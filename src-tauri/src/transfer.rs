use sha2::{Digest, Sha256};
use std::{collections::HashMap, io::Write, path::Path, sync::Mutex};
use tauri::{
    ipc::{InvokeBody, Request},
    Manager, State,
};
use tempfile::NamedTempFile;

#[derive(Default)]
pub struct Transfers(Mutex<HashMap<String, Stream>>);

struct Stream {
    remaining: u64,
    hash: Sha256,
    output: Option<NamedTempFile>,
}

impl Stream {
    fn new(size: u64, directory: Option<&Path>) -> Result<Self, String> {
        let output = directory
            .map(NamedTempFile::new_in)
            .transpose()
            .map_err(|e| e.to_string())?;
        Ok(Self {
            remaining: size,
            hash: Sha256::new(),
            output,
        })
    }
    fn push(&mut self, data: &[u8]) -> Result<(), String> {
        if data.len() > 2 * 1024 * 1024 || data.len() as u64 > self.remaining {
            return Err("Invalid chunk size".into());
        }
        if let Some(file) = &mut self.output {
            file.write_all(data).map_err(|e| e.to_string())?;
        }
        self.hash.update(data);
        self.remaining -= data.len() as u64;
        Ok(())
    }
    fn complete(self) -> Result<String, String> {
        if self.remaining != 0 {
            return Err("Incomplete transfer".into());
        }
        let hash = format!("{:x}", self.hash.finalize());
        if let Some(file) = self.output {
            file.as_file().sync_all().map_err(|e| e.to_string())?;
            let dir = file.path().parent().ok_or("Missing destination")?;
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|e| e.to_string())?
                .as_millis();
            let path = dir.join(format!("Relic-{stamp}-{}.ndjson", &hash[..12]));
            file.persist_noclobber(&path).map_err(|e| e.to_string())?;
            return Ok(path.to_string_lossy().into_owned());
        }
        Ok(hash)
    }
}

#[tauri::command]
pub async fn begin(
    app: tauri::AppHandle,
    transfers: State<'_, Transfers>,
    id: String,
    size: u64,
    backup: bool,
) -> Result<(), String> {
    let destination = if backup {
        let profile = app.state::<super::Profile>();
        Some(match &profile.0 {
            Some(dir) => dir.clone(),
            None => app.path().download_dir().map_err(|e| e.to_string())?,
        })
    } else {
        None
    };
    let mut streams = transfers.0.lock().map_err(|e| e.to_string())?;
    if id.len() != 36 || streams.len() >= 8 || streams.contains_key(&id) {
        return Err("Invalid or busy transfer".into());
    }
    streams.insert(id, Stream::new(size, destination.as_deref())?);
    Ok(())
}

#[tauri::command]
pub async fn append(transfers: State<'_, Transfers>, request: Request<'_>) -> Result<(), String> {
    let id = request
        .headers()
        .get("x-relic-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing transfer")?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Expected binary".into());
    };
    let mut streams = transfers.0.lock().map_err(|e| e.to_string())?;
    streams.get_mut(id).ok_or("Unknown transfer")?.push(data)
}

#[tauri::command]
pub async fn finish(transfers: State<'_, Transfers>, id: String) -> Result<String, String> {
    let stream = transfers
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&id)
        .ok_or("Unknown transfer")?;
    tauri::async_runtime::spawn_blocking(move || stream.complete())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn cancel(transfers: State<Transfers>, id: String) -> Result<(), String> {
    transfers.0.lock().map_err(|e| e.to_string())?.remove(&id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_digest_across_chunks() {
        let mut s = Stream::new(3, None).unwrap();
        s.push(b"a").unwrap();
        s.push(b"bc").unwrap();
        assert_eq!(
            s.complete().unwrap(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }
    #[test]
    fn aborted_exports_never_publish() {
        let dir = tempfile::tempdir().unwrap();
        for n in 0..1000 {
            let mut s = Stream::new(10, Some(dir.path())).unwrap();
            s.push(&[0; 10][..n % 10]).unwrap();
            assert!(s.complete().is_err());
        }
        assert_eq!(dir.path().read_dir().unwrap().count(), 0);
    }
    #[test]
    fn exact_bytes_published_and_overrun_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = Stream::new(3, Some(dir.path())).unwrap();
        assert!(s.push(b"abcd").is_err());
        s.push(b"abc").unwrap();
        assert_eq!(std::fs::read(s.complete().unwrap()).unwrap(), b"abc");
    }
}
