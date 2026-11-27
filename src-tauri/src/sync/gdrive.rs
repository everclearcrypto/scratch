//! Google Drive sync (scope `drive.file`: Scratch can only see files it
//! created). Everything lives in one visible folder, "Scratch Sync":
//!   device-<id>.json.gz   appProperties {scratchKind: device, deviceId, deviceName, libraryId}
//!   <sha256>.<ext>        appProperties {scratchKind: att, libraryId, file}
//!
//! Sign-in is the OAuth "installed app" flow: the browser opens Google's page,
//! Google redirects to a one-shot listener on 127.0.0.1, and the code is
//! exchanged with PKCE. The refresh token is kept in Windows Credential Manager.

use std::collections::HashSet;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use base64::Engine;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::provider::{Provider, RemoteDevice};
use crate::attachments::is_valid_name;

const AUTH: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const API: &str = "https://www.googleapis.com/drive/v3";
const UPLOAD: &str = "https://www.googleapis.com/upload/drive/v3";
const SCOPE: &str = "https://www.googleapis.com/auth/drive.file openid email";
const KEYRING_SERVICE: &str = "Scratch Sync";

fn agent() -> ureq::Agent {
    // Error statuses come back as responses so Google's explanation can be read.
    ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(60)))
        .http_status_as_error(false)
        .build()
        .into()
}

type Resp = ureq::http::Response<ureq::Body>;

trait Checked {
    /// Network failure or an error status → a message that says what to do.
    fn checked(self) -> Result<Resp, String>;
}

impl Checked for Result<Resp, ureq::Error> {
    fn checked(self) -> Result<Resp, String> {
        let mut r = self.map_err(|e| format!("Can't reach Google Drive: {e}"))?;
        let code = r.status().as_u16();
        if code < 400 {
            return Ok(r);
        }
        let body = r.body_mut().read_to_string().unwrap_or_default();
        Err(google_error(code, &body))
    }
}

/// Turn Google's error JSON into advice. Drive API errors look like
/// {"error":{"message","errors":[{"reason"}],"details":[{"reason","metadata"}]}};
/// the token endpoint uses {"error":"invalid_grant","error_description"}.
fn google_error(code: u16, body: &str) -> String {
    let v: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let mut reasons: Vec<String> = Vec::new();
    if let Some(s) = v["error"].as_str() {
        reasons.push(s.to_string());
    }
    for r in v["error"]["errors"].as_array().into_iter().flatten().chain(v["error"]["details"].as_array().into_iter().flatten()) {
        if let Some(s) = r["reason"].as_str() {
            reasons.push(s.to_string());
        }
    }
    let message = v["error"]["message"].as_str().or(v["error_description"].as_str()).unwrap_or("").trim().to_string();
    let has = |k: &str| reasons.iter().any(|r| r.eq_ignore_ascii_case(k));
    let project = v["error"]["details"]
        .as_array()
        .into_iter()
        .flatten()
        .find_map(|d| d["metadata"]["consumer"].as_str().map(|c| c.trim_start_matches("projects/").to_string()));

    if has("ACCESS_TOKEN_SCOPE_INSUFFICIENT") || has("insufficientPermissions") || has("insufficientScopes") {
        "Google Drive access wasn't allowed. In Settings → Sync click Disconnect, then Connect again and tick the box for Google Drive files on Google's page.".into()
    } else if has("SERVICE_DISABLED") || has("accessNotConfigured") {
        format!(
            "The Google Drive API is off for the Cloud project this client belongs to{}. Enable it in that project (APIs & Services → Library), wait a few minutes, then Sync now.",
            project.map(|p| format!(" (project number {p})")).unwrap_or_default()
        )
    } else if has("invalid_client") || has("unauthorized_client") {
        "Google didn't accept the Client ID or secret. Check they're from a \"Desktop app\" client and paste them again.".into()
    } else if has("invalid_grant") || code == 401 {
        "Google sign-in expired or was removed. Disconnect and connect again in Settings → Sync.".into()
    } else if code == 429 || has("rateLimitExceeded") || has("userRateLimitExceeded") {
        "Google Drive is busy (rate limit). Scratch will try again shortly.".into()
    } else if message.is_empty() {
        format!("Google Drive error {code}")
    } else {
        format!("Google Drive error {code}: {message}")
    }
}

fn enc(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn b64url(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn random(n: usize) -> Result<Vec<u8>, String> {
    let mut v = vec![0u8; n];
    getrandom::fill(&mut v).map_err(|e| e.to_string())?;
    Ok(v)
}

pub fn keyring_entry(library_id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, &format!("{library_id}:google")).map_err(|e| e.to_string())
}

pub struct Connected {
    pub email: String,
    pub refresh_token: String,
}

/// Run the browser sign-in. `open` launches the system browser.
pub fn sign_in(client_id: &str, client_secret: &str, open: impl Fn(&str) -> Result<(), String>) -> Result<Connected, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect = format!("http://127.0.0.1:{port}");
    let verifier = b64url(&random(32)?);
    let challenge = b64url(&Sha256::digest(verifier.as_bytes()));
    let state = b64url(&random(16)?);
    let url = format!(
        "{AUTH}?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={challenge}&code_challenge_method=S256&access_type=offline&prompt=consent&state={state}",
        enc(client_id),
        enc(&redirect),
        enc(SCOPE)
    );
    open(&url)?;

    // Wait (up to 5 minutes) for Google to redirect back with the code.
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(300);
    let (mut stream, _) = loop {
        match listener.accept() {
            Ok(s) => break s,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                if Instant::now() > deadline {
                    return Err("Sign-in timed out. Try Connect again.".into());
                }
                std::thread::sleep(Duration::from_millis(150));
            }
            Err(e) => return Err(e.to_string()),
        }
    };
    stream.set_nonblocking(false).ok();
    let mut line = String::new();
    BufReader::new(&stream).read_line(&mut line).map_err(|e| e.to_string())?;
    let query = line.split_whitespace().nth(1).and_then(|p| p.split_once('?')).map(|(_, q)| q.to_string()).unwrap_or_default();
    let param = |k: &str| {
        query.split('&').find_map(|kv| kv.split_once('=').filter(|(a, _)| *a == k).map(|(_, v)| v.replace('+', " ")))
    };
    let ok = param("code").is_some() && param("state").as_deref() == Some(state.as_str());
    let body = if ok {
        "<h2 style='font-family:sans-serif'>Scratch is connected to Google Drive.</h2><p style='font-family:sans-serif'>You can close this tab.</p>"
    } else {
        "<h2 style='font-family:sans-serif'>Sign-in didn't complete.</h2><p style='font-family:sans-serif'>Go back to Scratch and try again.</p>"
    };
    let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    if let Some(err) = param("error") {
        return Err(format!("Google sign-in was cancelled ({err})"));
    }
    if !ok {
        return Err("Sign-in response wasn't valid. Try again.".into());
    }
    let code = urldecode(&param("code").unwrap());

    let resp: Value = serde_json::from_str(
        &agent()
            .post(TOKEN)
            .send_form([
                ("code", code.as_str()),
                ("client_id", client_id),
                ("client_secret", client_secret),
                ("redirect_uri", redirect.as_str()),
                ("grant_type", "authorization_code"),
                ("code_verifier", verifier.as_str()),
            ])
            .checked()?
            .body_mut()
            .read_to_string()
            .map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    // Google's consent page lets people untick individual permissions; without
    // Drive every later request fails, so say so now instead of at first sync.
    if let Some(granted) = resp["scope"].as_str() {
        if !granted.split_whitespace().any(|s| s == "https://www.googleapis.com/auth/drive.file") {
            return Err("Google Drive access wasn't allowed. Click Connect again and tick the box for Google Drive files on Google's page.".into());
        }
    }
    let refresh_token = resp["refresh_token"].as_str().ok_or("Google didn't return a refresh token")?.to_string();
    let email = resp["id_token"]
        .as_str()
        .and_then(|t| t.split('.').nth(1))
        .and_then(|p| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(p.trim_end_matches('=')).ok())
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .and_then(|v| v["email"].as_str().map(String::from))
        .unwrap_or_else(|| "Google account".into());
    Ok(Connected { email, refresh_token })
}

fn urldecode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(b) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub struct GDrive {
    client_id: String,
    client_secret: String,
    refresh_token: String,
    library_id: String,
    account: String,
    agent: ureq::Agent,
    access: Mutex<Option<(String, Instant)>>,
    folder: Mutex<Option<String>>,
}

impl GDrive {
    pub fn new(client_id: &str, client_secret: &str, refresh_token: &str, library_id: &str, account: &str) -> Self {
        GDrive {
            client_id: client_id.into(),
            client_secret: client_secret.into(),
            refresh_token: refresh_token.into(),
            library_id: library_id.into(),
            account: account.into(),
            agent: agent(),
            access: Mutex::new(None),
            folder: Mutex::new(None),
        }
    }

    fn token(&self) -> Result<String, String> {
        if let Some((t, exp)) = self.access.lock().unwrap().as_ref() {
            if Instant::now() < *exp {
                return Ok(t.clone());
            }
        }
        let v: Value = serde_json::from_str(
            &self
                .agent
                .post(TOKEN)
                .send_form([
                    ("client_id", self.client_id.as_str()),
                    ("client_secret", self.client_secret.as_str()),
                    ("refresh_token", self.refresh_token.as_str()),
                    ("grant_type", "refresh_token"),
                ])
                .checked()?
                .body_mut()
                .read_to_string()
                .map_err(|e| e.to_string())?,
        )
        .map_err(|e| e.to_string())?;
        let t = v["access_token"].as_str().ok_or("no access token")?.to_string();
        let ttl = v["expires_in"].as_u64().unwrap_or(3000).saturating_sub(120);
        *self.access.lock().unwrap() = Some((t.clone(), Instant::now() + Duration::from_secs(ttl)));
        Ok(t)
    }

    fn get_json(&self, url: &str) -> Result<Value, String> {
        let s = self
            .agent
            .get(url)
            .header("Authorization", &format!("Bearer {}", self.token()?))
            .call()
            .checked()?
            .body_mut()
            .read_to_string()
            .map_err(|e| e.to_string())?;
        serde_json::from_str(&s).map_err(|e| e.to_string())
    }

    /// All files matching a Drive query (follows paging).
    fn list(&self, q: &str) -> Result<Vec<Value>, String> {
        let mut out = Vec::new();
        let mut page = String::new();
        loop {
            let url = format!(
                "{API}/files?q={}&spaces=drive&pageSize=1000&fields={}{}",
                enc(q),
                enc("nextPageToken,files(id,name,md5Checksum,modifiedTime,appProperties)"),
                if page.is_empty() { String::new() } else { format!("&pageToken={}", enc(&page)) }
            );
            let v = self.get_json(&url)?;
            out.extend(v["files"].as_array().cloned().unwrap_or_default());
            match v["nextPageToken"].as_str() {
                Some(p) => page = p.to_string(),
                None => return Ok(out),
            }
        }
    }

    fn folder_id(&self) -> Result<String, String> {
        if let Some(id) = self.folder.lock().unwrap().clone() {
            return Ok(id);
        }
        let q = "mimeType='application/vnd.google-apps.folder' and appProperties has { key='scratchKind' and value='root' } and trashed=false";
        let id = match self.list(q)?.first().and_then(|f| f["id"].as_str()) {
            Some(id) => id.to_string(),
            None => {
                let body = json!({"name": "Scratch Sync", "mimeType": "application/vnd.google-apps.folder", "appProperties": {"scratchKind": "root"}});
                let s = self
                    .agent
                    .post(&format!("{API}/files?fields=id"))
                    .header("Authorization", &format!("Bearer {}", self.token()?))
                    .header("Content-Type", "application/json")
                    .send(body.to_string().as_bytes())
                    .checked()?
                    .body_mut()
                    .read_to_string()
                    .map_err(|e| e.to_string())?;
                serde_json::from_str::<Value>(&s).map_err(|e| e.to_string())?["id"].as_str().ok_or("folder not created")?.to_string()
            }
        };
        *self.folder.lock().unwrap() = Some(id.clone());
        Ok(id)
    }

    fn query(&self, kind: &str) -> Result<Vec<Value>, String> {
        let folder = self.folder_id()?;
        let lib = self.library_id.replace('\'', "");
        self.list(&format!(
            "'{folder}' in parents and appProperties has {{ key='scratchKind' and value='{kind}' }} and appProperties has {{ key='libraryId' and value='{lib}' }} and trashed=false"
        ))
    }

    fn download(&self, file_id: &str) -> Result<Vec<u8>, String> {
        self.agent
            .get(&format!("{API}/files/{}?alt=media", enc(file_id)))
            .header("Authorization", &format!("Bearer {}", self.token()?))
            .call()
            .checked()?
            .body_mut()
            .with_config()
            .limit(500 * 1024 * 1024)
            .read_to_vec()
            .map_err(|e| e.to_string())
    }

    fn create(&self, name: &str, props: Value, bytes: &[u8]) -> Result<(), String> {
        let folder = self.folder_id()?;
        let meta = json!({"name": name, "parents": [folder], "appProperties": props});
        let boundary = format!("scratch{}", b64url(&random(9)?));
        let mut body = Vec::with_capacity(bytes.len() + 512);
        write!(body, "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{boundary}\r\nContent-Type: application/octet-stream\r\n\r\n")
            .map_err(|e| e.to_string())?;
        body.extend_from_slice(bytes);
        write!(body, "\r\n--{boundary}--").map_err(|e| e.to_string())?;
        self.agent
            .post(&format!("{UPLOAD}/files?uploadType=multipart&fields=id"))
            .header("Authorization", &format!("Bearer {}", self.token()?))
            .header("Content-Type", &format!("multipart/related; boundary={boundary}"))
            .send(&body[..])
            .checked()?;
        Ok(())
    }
}

impl Provider for GDrive {
    fn list_devices(&self) -> Result<Vec<RemoteDevice>, String> {
        Ok(self
            .query("device")?
            .into_iter()
            .filter_map(|f| {
                Some(RemoteDevice {
                    id: f["appProperties"]["deviceId"].as_str()?.to_string(),
                    tag: f["md5Checksum"].as_str().or(f["modifiedTime"].as_str()).unwrap_or("").to_string(),
                    handle: f["id"].as_str()?.to_string(),
                })
            })
            .collect())
    }

    fn download_device(&self, d: &RemoteDevice) -> Result<Vec<u8>, String> {
        self.download(&d.handle)
    }

    fn upload_device(&self, device_id: &str, device_name: &str, bytes: &[u8]) -> Result<(), String> {
        let existing = self.list_devices()?.into_iter().find(|d| d.id == device_id);
        match existing {
            Some(d) => {
                self.agent
                    .patch(&format!("{UPLOAD}/files/{}?uploadType=media", enc(&d.handle)))
                    .header("Authorization", &format!("Bearer {}", self.token()?))
                    .header("Content-Type", "application/gzip")
                    .send(bytes)
                    .checked()?;
                Ok(())
            }
            None => self.create(
                &format!("device-{device_id}.json.gz"),
                json!({"scratchKind": "device", "deviceId": device_id, "deviceName": device_name, "libraryId": self.library_id}),
                bytes,
            ),
        }
    }

    fn list_attachments(&self) -> Result<HashSet<String>, String> {
        Ok(self
            .query("att")?
            .into_iter()
            .filter_map(|f| f["appProperties"]["file"].as_str().map(String::from))
            .filter(|n| is_valid_name(n))
            .collect())
    }

    fn download_attachment(&self, name: &str) -> Result<Vec<u8>, String> {
        let id = self
            .query("att")?
            .into_iter()
            .find(|f| f["appProperties"]["file"].as_str() == Some(name))
            .and_then(|f| f["id"].as_str().map(String::from))
            .ok_or_else(|| format!("{name} is not in Google Drive yet"))?;
        self.download(&id)
    }

    fn upload_attachment(&self, name: &str, bytes: &[u8]) -> Result<(), String> {
        if !is_valid_name(name) {
            return Err("bad attachment name".into());
        }
        self.create(name, json!({"scratchKind": "att", "libraryId": self.library_id, "file": name}), bytes)
    }

    fn describe(&self) -> String {
        format!("Google Drive ({})", self.account)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explains_google_errors() {
        let scope = r#"{"error":{"code":403,"message":"Request had insufficient authentication scopes.","errors":[{"reason":"insufficientPermissions"}],"status":"PERMISSION_DENIED","details":[{"@type":"type.googleapis.com/google.rpc.ErrorInfo","reason":"ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}"#;
        assert!(google_error(403, scope).contains("tick the box"));
        let off = r#"{"error":{"code":403,"message":"Google Drive API has not been used in project 123 before or it is disabled.","errors":[{"reason":"accessNotConfigured"}],"details":[{"reason":"SERVICE_DISABLED","metadata":{"consumer":"projects/123"}}]}}"#;
        let m = google_error(403, off);
        assert!(m.contains("API is off") && m.contains("123"), "{m}");
        assert!(google_error(400, r#"{"error":"invalid_grant","error_description":"Token has been expired or revoked."}"#).contains("expired"));
        assert!(google_error(401, r#"{"error":"invalid_client"}"#).contains("Client ID"));
        assert_eq!(google_error(500, "<html>"), "Google Drive error 500");
        assert_eq!(google_error(403, r#"{"error":{"message":"Something else"}}"#), "Google Drive error 403: Something else");
    }

    #[test]
    fn encodes_and_decodes_urls() {
        assert_eq!(enc("a b&c=d/é"), "a%20b%26c%3Dd%2F%C3%A9");
        assert_eq!(urldecode("4%2F0Ab_x%3D"), "4/0Ab_x=");
    }

    #[test]
    fn pkce_challenge_is_base64url_sha256() {
        // RFC 7636 appendix B example.
        let challenge = b64url(&Sha256::digest(b"dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"));
        assert_eq!(challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }
}
