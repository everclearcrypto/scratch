//! Optional Tesseract assets. Downloads use fixed upstream releases and hashes
//! compiled into Scratch. The renderer gets only verified worker/model bytes.

use std::fs::{self, File};
use std::io::{self, Read};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{State, ipc::Response};

use crate::{AppState, attachments, fsutil::atomic_write};

const PACK_DIR: &str = "ocr/tesseract-6";
const MODEL_BASE: &str = "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/65727574dfcd264acbb0c3e07860e4e9e9b22185/";
const MAX_IMAGE: u64 = 32 * 1024 * 1024;
static INSTALL_LOCK: Mutex<()> = Mutex::new(());

struct Asset {
    file: &'static str,
    bytes: u64,
    sha256: &'static str,
}

const ENGINE: [(&str, Asset); 2] = [
    (
        "https://cdn.jsdelivr.net/npm/tesseract.js-core@6.0.0/tesseract-core-lstm.wasm.js",
        Asset {
            file: "tesseract-core-lstm.wasm.js",
            bytes: 3_954_181,
            sha256: "775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687",
        },
    ),
    (
        "https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/worker.min.js",
        Asset {
            file: "worker.min.js",
            bytes: 111_162,
            sha256: "38645599043239c0eb6db08a6504a92dcdc292200535f3e9339cd77c4443b842",
        },
    ),
];

struct Language {
    code: &'static str,
    name: &'static str,
    model: Asset,
}

const LANGUAGES: [Language; 5] = [
    Language {
        code: "eng",
        name: "English",
        model: Asset {
            file: "eng.traineddata",
            bytes: 4_113_088,
            sha256: "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",
        },
    },
    Language {
        code: "fra",
        name: "French",
        model: Asset {
            file: "fra.traineddata",
            bytes: 1_130_365,
            sha256: "ced037562e8c80c13122dece28dd477d399af80911a28791a66a63ac1e3445ca",
        },
    },
    Language {
        code: "deu",
        name: "German",
        model: Asset {
            file: "deu.traineddata",
            bytes: 1_525_436,
            sha256: "19d219bbb6672c869d20a9636c6816a81eb9a71796cb93ebe0cb1530e2cdb22d",
        },
    },
    Language {
        code: "jpn",
        name: "Japanese",
        model: Asset {
            file: "jpn.traineddata",
            bytes: 2_471_260,
            sha256: "1f5de9236d2e85f5fdf4b3c500f2d4926f8d9449f28f5394472d9e8d83b91b4d",
        },
    },
    Language {
        code: "spa",
        name: "Spanish",
        model: Asset {
            file: "spa.traineddata",
            bytes: 2_294_433,
            sha256: "6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464",
        },
    },
];

impl Asset {
    fn verify(&self, bytes: &[u8]) -> Result<(), String> {
        let digest: String = Sha256::digest(bytes)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        if bytes.len() as u64 != self.bytes || digest != self.sha256 {
            return Err(format!("{} failed its integrity check.", self.file));
        }
        Ok(())
    }

    fn read(&self, dir: &Path) -> Result<Vec<u8>, String> {
        let mut bytes = Vec::new();
        File::open(dir.join(self.file))
            .and_then(|file| file.take(self.bytes + 1).read_to_end(&mut bytes))
            .map_err(|e| format!("Could not read {}: {e}", self.file))?;
        self.verify(&bytes)?;
        Ok(bytes)
    }

    fn install(&self, dir: &Path, url: &str, agent: &ureq::Agent) -> Result<(), String> {
        if self.read(dir).is_ok() {
            return Ok(());
        }
        let bytes = agent
            .get(url)
            .call()
            .and_then(|mut response| {
                response
                    .body_mut()
                    .with_config()
                    .limit(self.bytes + 1)
                    .read_to_vec()
            })
            .map_err(|e| format!("Could not download {}: {e}", self.file))?;
        self.verify(&bytes)?;
        atomic_write(&dir.join(self.file), &bytes)
            .map_err(|e| format!("Could not install {}: {e}", self.file))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_changed_ocr_assets_even_when_the_size_matches() {
        let asset = Asset {
            file: "fixture",
            bytes: 3,
            sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        };
        assert!(asset.verify(b"abc").is_ok());
        assert!(asset.verify(b"abd").is_err());
        assert!(asset.verify(b"abc\n").is_err());
        assert!(language("../eng").is_err());
    }
}

fn language(code: &str) -> Result<&'static Language, String> {
    LANGUAGES
        .iter()
        .find(|lang| lang.code == code)
        .ok_or_else(|| "Unknown OCR language.".into())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrLanguage {
    code: &'static str,
    name: &'static str,
    installed: bool,
    download_bytes: u64,
}

fn installed_languages(dir: &Path) -> Vec<OcrLanguage> {
    let missing_engine: u64 = ENGINE
        .iter()
        .filter(|(_, asset)| asset.read(dir).is_err())
        .map(|(_, asset)| asset.bytes)
        .sum();
    LANGUAGES
        .iter()
        .map(|lang| {
            let missing_model = if lang.model.read(dir).is_ok() {
                0
            } else {
                lang.model.bytes
            };
            let download_bytes = missing_engine + missing_model;
            OcrLanguage {
                code: lang.code,
                name: lang.name,
                installed: download_bytes == 0,
                download_bytes,
            }
        })
        .collect()
}

#[tauri::command]
pub async fn ocr_languages(state: State<'_, AppState>) -> Result<Vec<OcrLanguage>, String> {
    let dir = state.data_dir.join(PACK_DIR);
    tauri::async_runtime::spawn_blocking(move || installed_languages(&dir))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn install_ocr(
    state: State<'_, AppState>,
    language: String,
) -> Result<Vec<OcrLanguage>, String> {
    let dir = state.data_dir.join(PACK_DIR);
    let lang = self::language(&language)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = INSTALL_LOCK.lock().map_err(|e| e.to_string())?;
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(45)))
            .build()
            .into();
        for (url, asset) in &ENGINE {
            asset.install(&dir, url, &agent)?;
        }
        lang.model
            .install(&dir, &format!("{MODEL_BASE}{}", lang.model.file), &agent)?;
        Ok(installed_languages(&dir))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn remove_asset(dir: &Path, asset: &Asset) -> Result<(), String> {
    match fs::remove_file(dir.join(asset.file)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not remove {}: {e}", asset.file)),
    }
}

#[tauri::command]
pub async fn remove_ocr(
    state: State<'_, AppState>,
    language: String,
) -> Result<Vec<OcrLanguage>, String> {
    let dir = state.data_dir.join(PACK_DIR);
    let lang = self::language(&language)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = INSTALL_LOCK.lock().map_err(|e| e.to_string())?;
        remove_asset(&dir, &lang.model)?;
        if !LANGUAGES
            .iter()
            .any(|lang| dir.join(lang.model.file).is_file())
        {
            for (_, asset) in &ENGINE {
                remove_asset(&dir, asset)?;
            }
        }
        Ok(installed_languages(&dir))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_ocr_asset(state: State<'_, AppState>, asset: String) -> Result<Response, String> {
    let dir = state.data_dir.join(PACK_DIR);
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = if asset == "engine" {
            let mut engine = ENGINE[0].1.read(&dir)?;
            // Load the core into the worker's scope. It contains the WASM bytes,
            // so Tesseract never needs a separate script import or network fetch.
            engine.extend_from_slice(b"\n;\n");
            engine.extend(ENGINE[1].1.read(&dir)?);
            engine
        } else {
            language(&asset)?.model.read(&dir)?
        };
        Ok(Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_ocr_image(
    state: State<'_, AppState>,
    file: String,
    library_id: String,
) -> Result<Response, String> {
    if !attachments::is_image_name(&file) {
        return Err("OCR needs an image saved in Scratch.".into());
    }
    let path = {
        let library = state.library.read().map_err(|e| e.to_string())?;
        if library.0 != library_id {
            return Err("The library changed. Open the image again to scan it.".into());
        }
        library.1.join("attachments").join(file)
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut bytes = Vec::new();
        File::open(path)
            .and_then(|file| file.take(MAX_IMAGE + 1).read_to_end(&mut bytes))
            .map_err(|e| format!("Could not read this image: {e}"))?;
        if bytes.len() as u64 > MAX_IMAGE {
            return Err("OCR supports image files up to 32 MB.".into());
        }
        Ok(Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}
