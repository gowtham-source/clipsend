use std::{fs, path::PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use uuid::Uuid;

const IDENTITY_FILE: &str = "identity.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceIdentity {
    pub id: String,
    pub name: String,
}

impl DeviceIdentity {
    pub fn new<S: Into<String>>(name: S) -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            name: name.into(),
        }
    }
}

pub struct IdentityStore {
    pub identity: DeviceIdentity,
    pub path: PathBuf,
}

pub fn load_or_create(app: &AppHandle) -> Result<IdentityStore> {
    let config_dir = app
        .path()
        .app_config_dir()
        .context("failed to resolve app config directory")?;

    if !config_dir.exists() {
        fs::create_dir_all(&config_dir).context("failed to create app config directory")?;
    }

    let identity_path = config_dir.join(IDENTITY_FILE);

    if identity_path.exists() {
        let bytes = fs::read(&identity_path).context("failed to read identity file")?;
        let identity: DeviceIdentity =
            serde_json::from_slice(&bytes).context("failed to parse identity file")?;
        Ok(IdentityStore {
            identity,
            path: identity_path,
        })
    } else {
        let default_name = default_device_name();
        let identity = DeviceIdentity::new(default_name);
        save_identity(&identity_path, &identity)?;
        Ok(IdentityStore {
            identity,
            path: identity_path,
        })
    }
}

pub fn save_identity(path: &PathBuf, identity: &DeviceIdentity) -> Result<()> {
    let bytes = serde_json::to_vec_pretty(identity).context("failed to serialize identity")?;
    fs::write(path, bytes).context("failed to persist identity")
}

fn default_device_name() -> String {
    let hostname = whoami::hostname();
    if hostname.trim().is_empty() {
        format!("clipsend-{}", &Uuid::new_v4().to_string()[..8])
    } else {
        hostname
    }
}
