use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};

use anyhow::{Context, Result};
use rusqlite::{params, Connection};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct TransferRecord {
    pub id: i64,
    pub transfer_id: String,
    pub direction: String,
    pub peer_id: Option<String>,
    pub peer_name: Option<String>,
    pub address: Option<String>,
    pub payload_kind: String,
    pub file_name: Option<String>,
    pub mime_type: Option<String>,
    pub size: Option<i64>,
    pub text_preview: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone)]
pub struct InsertTransferRecord {
    pub transfer_id: String,
    pub direction: String,
    pub peer_id: Option<String>,
    pub peer_name: Option<String>,
    pub address: Option<String>,
    pub payload_kind: String,
    pub file_name: Option<String>,
    pub mime_type: Option<String>,
    pub size: Option<i64>,
    pub text_preview: Option<String>,
    pub created_at: i64,
}

#[derive(Clone)]
pub struct HistoryStore {
    conn: Arc<Mutex<Connection>>,
}

impl HistoryStore {
    pub fn new(path: PathBuf) -> Result<Self> {
        let conn = Connection::open(path).context("failed to open history database")?;
        init_schema(&conn)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn insert(&self, record: InsertTransferRecord) -> Result<()> {
        let conn = self.conn.lock().expect("history mutex poisoned");
        conn.execute(
            "INSERT INTO transfers (
                transfer_id,
                direction,
                peer_id,
                peer_name,
                address,
                payload_kind,
                file_name,
                mime_type,
                size,
                text_preview,
                created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                record.transfer_id,
                record.direction,
                record.peer_id,
                record.peer_name,
                record.address,
                record.payload_kind,
                record.file_name,
                record.mime_type,
                record.size,
                record.text_preview,
                record.created_at,
            ],
        )?;
        Ok(())
    }

    pub fn list_recent(&self, limit: i64, offset: i64) -> Result<Vec<TransferRecord>> {
        let conn = self.conn.lock().expect("history mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT
                id,
                transfer_id,
                direction,
                peer_id,
                peer_name,
                address,
                payload_kind,
                file_name,
                mime_type,
                size,
                text_preview,
                created_at
            FROM transfers
            ORDER BY created_at DESC
            LIMIT ?1 OFFSET ?2",
        )?;
        let rows = stmt
            .query_map(params![limit, offset], |row| {
                Ok(TransferRecord {
                    id: row.get(0)?,
                    transfer_id: row.get(1)?,
                    direction: row.get(2)?,
                    peer_id: row.get(3)?,
                    peer_name: row.get(4)?,
                    address: row.get(5)?,
                    payload_kind: row.get(6)?,
                    file_name: row.get(7)?,
                    mime_type: row.get(8)?,
                    size: row.get(9)?,
                    text_preview: row.get(10)?,
                    created_at: row.get(11)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn search(&self, query: &str, limit: i64) -> Result<Vec<TransferRecord>> {
        if query.trim().is_empty() {
            return self.list_recent(limit, 0);
        }

        let conn = self.conn.lock().expect("history mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT
                t.id,
                t.transfer_id,
                t.direction,
                t.peer_id,
                t.peer_name,
                t.address,
                t.payload_kind,
                t.file_name,
                t.mime_type,
                t.size,
                t.text_preview,
                t.created_at
            FROM transfers t
            INNER JOIN transfers_fts fts ON fts.rowid = t.id
            WHERE transfers_fts MATCH ?1
            ORDER BY t.created_at DESC
            LIMIT ?2",
        )?;
        let rows = stmt
            .query_map(params![query, limit], |row| {
                Ok(TransferRecord {
                    id: row.get(0)?,
                    transfer_id: row.get(1)?,
                    direction: row.get(2)?,
                    peer_id: row.get(3)?,
                    peer_name: row.get(4)?,
                    address: row.get(5)?,
                    payload_kind: row.get(6)?,
                    file_name: row.get(7)?,
                    mime_type: row.get(8)?,
                    size: row.get(9)?,
                    text_preview: row.get(10)?,
                    created_at: row.get(11)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }
}

fn init_schema(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS transfers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transfer_id TEXT NOT NULL,
            direction TEXT NOT NULL,
            peer_id TEXT,
            peer_name TEXT,
            address TEXT,
            payload_kind TEXT NOT NULL,
            file_name TEXT,
            mime_type TEXT,
            size INTEGER,
            text_preview TEXT,
            created_at INTEGER NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS transfers_fts USING fts5(text_preview, content='transfers', content_rowid='id');",
    )?;

    conn.execute_batch(
        "CREATE TRIGGER IF NOT EXISTS transfers_ai AFTER INSERT ON transfers BEGIN
            INSERT INTO transfers_fts(rowid, text_preview) VALUES (new.id, new.text_preview);
        END;
        CREATE TRIGGER IF NOT EXISTS transfers_ad AFTER DELETE ON transfers BEGIN
            INSERT INTO transfers_fts(transfers_fts, rowid, text_preview) VALUES('delete', old.id, old.text_preview);
        END;
        CREATE TRIGGER IF NOT EXISTS transfers_au AFTER UPDATE ON transfers BEGIN
            INSERT INTO transfers_fts(transfers_fts, rowid, text_preview) VALUES('delete', old.id, old.text_preview);
            INSERT INTO transfers_fts(rowid, text_preview) VALUES (new.id, new.text_preview);
        END;",
    )?;

    Ok(())
}
