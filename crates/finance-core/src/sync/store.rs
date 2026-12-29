//! Transporte: un repositorio git local (sin copia de trabajo) y el privado de la persona.
use super::merge::{Doc, Row};
use crate::{db, error::{AppError, Result}};
use git2::{build::TreeUpdateBuilder, Cred, Direction, ErrorClass, ErrorCode, FetchOptions, FileMode, ObjectType, Oid, ProxyOptions, PushOptions, RemoteCallbacks, Repository, Signature};
use serde_json::{json, Value};
use std::{cell::{Cell, RefCell}, path::Path, sync::Once};

const HEAD: &str = "refs/heads/main";
const THEIRS: &str = "refs/remotes/origin/main";
const OUT: &str = "refs/finance-desk/outgoing";
const META: &str = "finance-desk.json";
const FORMAT: &str = "finance-desk-sync";
const README: &str = "# Datos de Finance Desk\n\nEste repositorio lo mantiene Finance Desk para sincronizar tus datos entre tus equipos.\nContiene información financiera personal: mantenlo privado y no edites los archivos a mano.\n";

/// Repositorio de destino y su credencial. El token solo vive en memoria.
pub struct Remote {
    pub url: String,
    pub token: String,
}

fn net_error(e: git2::Error) -> AppError {
    let m = e.message().to_lowercase();
    if e.code() == ErrorCode::Auth || m.contains("401") || m.contains("authentication") || m.contains("credentials") {
        return AppError::new("credentials", "GitHub rechazó el token. Puede haber caducado o no tener acceso a este repositorio");
    }
    if m.contains("403") {
        return AppError::new("credentials", "El token no permite escribir en este repositorio. Necesita el permiso «Contents: Read and write»");
    }
    if m.contains("404") || m.contains("not found") {
        return AppError::new("credentials", "No se encontró el repositorio. Revisa el nombre y que el token tenga acceso a él");
    }
    if matches!(e.class(), ErrorClass::Net | ErrorClass::Http | ErrorClass::Ssl | ErrorClass::Os) {
        return AppError::new("offline", "No se pudo conectar con GitHub. Tus cambios siguen guardados en este equipo");
    }
    AppError::new("sync", format!("Git no pudo completar la operación: {}", e.message()))
}
fn local_error(e: git2::Error) -> AppError {
    AppError::new("sync", format!("No se pudo usar la copia local de sincronización: {}", e.message()))
}

fn callbacks(token: &str) -> RemoteCallbacks<'_> {
    let mut cb = RemoteCallbacks::new();
    let tried = Cell::new(false);
    cb.credentials(move |_, _, _| {
        // Si el servidor vuelve a preguntar es que rechazó el token: no insistir.
        if tried.replace(true) {
            return Err(git2::Error::new(ErrorCode::Auth, ErrorClass::Http, "credentials rejected"));
        }
        Cred::userpass_plaintext("x-access-token", token)
    });
    cb
}
fn proxy<'a>() -> ProxyOptions<'a> {
    let mut p = ProxyOptions::new();
    p.auto();
    p
}

pub enum Push {
    Done,
    /// El otro equipo subió algo entre la descarga y la subida.
    Behind,
}

pub struct Store(Repository);

impl Store {
    pub fn open(dir: &Path) -> Result<Self> {
        static SETUP: Once = Once::new();
        // SAFETY: son ajustes globales de libgit2 que se fijan una vez, antes de cualquier uso.
        SETUP.call_once(|| unsafe {
            let _ = git2::opts::set_server_connect_timeout_in_milliseconds(15_000);
            let _ = git2::opts::set_server_timeout_in_milliseconds(60_000);
        });
        let r = if dir.join("HEAD").exists() { Repository::open_bare(dir) } else { Repository::init_bare(dir) };
        Ok(Self(r.map_err(local_error)?))
    }

    /// Se conecta sin identificarse: si el servidor lo permite, cualquiera puede leer los datos.
    pub fn ensure_private(&self, remote: &Remote) -> Result<()> {
        let asked = Cell::new(false);
        let mut cb = RemoteCallbacks::new();
        cb.credentials(|_, _, _| {
            asked.set(true);
            Err(git2::Error::new(ErrorCode::Auth, ErrorClass::Http, "anonymous"))
        });
        let mut r = self.0.remote_anonymous(&remote.url).map_err(local_error)?;
        let result = r.connect_auth(Direction::Fetch, Some(cb), Some(proxy())).map(|_| ());
        match result {
            Ok(()) => Err(AppError::new("public", "Ese repositorio es público: cualquiera podría leer tus finanzas. Hazlo privado en GitHub y vuelve a intentarlo")),
            Err(_) if asked.get() => Ok(()),
            Err(e) => Err(net_error(e)),
        }
    }

    pub fn fetch(&self, remote: &Remote) -> Result<Option<Oid>> {
        let mut r = self.0.remote_anonymous(&remote.url).map_err(local_error)?;
        let exists = {
            let c = r.connect_auth(Direction::Fetch, Some(callbacks(&remote.token)), Some(proxy())).map_err(net_error)?;
            let found = c.list().map_err(net_error)?.iter().any(|h| h.name() == HEAD);
            found
        };
        if !exists {
            return Ok(None);
        }
        let mut o = FetchOptions::new();
        o.remote_callbacks(callbacks(&remote.token)).proxy_options(proxy()).download_tags(git2::AutotagOption::None);
        r.fetch(&[format!("+{HEAD}:{THEIRS}")], Some(&mut o), None).map_err(net_error)?;
        Ok(Some(self.0.refname_to_id(THEIRS).map_err(local_error)?))
    }

    /// Último estado común con el repositorio, si `theirs` desciende de él.
    pub fn base(&self, theirs: Option<Oid>) -> Option<Oid> {
        let base = self.0.refname_to_id(HEAD).ok()?;
        let theirs = theirs?;
        (theirs == base || self.0.graph_descendant_of(theirs, base).unwrap_or(false)).then_some(base)
    }
    pub fn set_base(&self, id: Oid) -> Result<()> {
        self.0.reference(HEAD, id, true, "sync").map(|_| ()).map_err(local_error)
    }

    /// Lee los datos de un commit. `None`: el repositorio todavía no tiene datos de Finance Desk.
    pub fn read(&self, id: Oid) -> Result<Option<Doc>> {
        let bad = |m: &str| AppError::new("sync", m.to_string());
        let tree = self.0.find_commit(id).and_then(|c| c.tree()).map_err(local_error)?;
        let blob = |path: &str| -> Result<Option<Value>> {
            let Ok(e) = tree.get_path(Path::new(path)) else { return Ok(None) };
            let b = self.0.find_blob(e.id()).map_err(local_error)?;
            serde_json::from_slice(b.content()).map(Some).map_err(|_| bad(&format!("El archivo «{path}» del repositorio está dañado")))
        };
        let Some(meta) = blob(META)? else {
            let other = tree.iter().any(|e| !matches!(e.name().unwrap_or("").to_lowercase().split('.').next(), Some("readme" | "license" | "")));
            return if other { Err(bad("Ese repositorio ya contiene otros archivos. Usa uno vacío y exclusivo para tus datos")) } else { Ok(None) };
        };
        if meta["format"] != FORMAT {
            return Err(bad("El repositorio no contiene datos de Finance Desk"));
        }
        if !meta["schema_version"].as_i64().is_some_and(|n| (1..=db::schema_version()).contains(&n)) {
            return Err(bad("Tu otro equipo usa una versión más reciente de Finance Desk. Actualiza este antes de sincronizar"));
        }
        let mut doc = Doc::new();
        for (t, pk) in super::TABLES {
            let rows = blob(&format!("data/{t}.json"))?.ok_or_else(|| bad(&format!("Falta «{t}» en el repositorio")))?;
            let mut out = std::collections::BTreeMap::new();
            for r in rows.as_array().ok_or_else(|| bad(&format!("«{t}» no tiene el formato esperado")))? {
                let r: &Row = r.as_object().ok_or_else(|| bad(&format!("«{t}» contiene un registro no válido")))?;
                let id = r.get(*pk).and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or_else(|| bad(&format!("«{t}» contiene un registro sin identificador")))?;
                if super::is_shared(t, id) {
                    out.insert(id.to_string(), r.clone());
                }
            }
            doc.insert(t.to_string(), out);
        }
        Ok(Some(doc))
    }

    pub fn commit(&self, doc: &Doc, parent: Option<Oid>, device: &str) -> Result<Oid> {
        let r = &self.0;
        let write = || -> std::result::Result<Oid, git2::Error> {
            let parent = parent.map(|p| r.find_commit(p)).transpose()?;
            let start = match &parent {
                Some(p) => p.tree()?,
                None => r.find_tree(r.treebuilder(None)?.write()?)?,
            };
            let mut b = TreeUpdateBuilder::new();
            let json = |v: &Value| serde_json::to_vec_pretty(v).map(|mut v| { v.push(b'\n'); v }).map_err(|e| git2::Error::from_str(&e.to_string()));
            b.upsert(META, r.blob(&json(&json!({ "format": FORMAT, "schema_version": db::schema_version() }))?)?, FileMode::Blob);
            if start.get_name("README.md").is_none_or(|e| e.kind() != Some(ObjectType::Blob)) {
                b.upsert("README.md", r.blob(README.as_bytes())?, FileMode::Blob);
            }
            for (t, rows) in doc {
                b.upsert(format!("data/{t}.json"), r.blob(&json(&rows.values().cloned().map(Value::Object).collect())?)?, FileMode::Blob);
            }
            let tree = r.find_tree(b.create_updated(r, &start)?)?;
            let who = Signature::now("Finance Desk", "finance-desk@localhost")?;
            r.commit(None, &who, &who, &format!("Sincronización desde {device}"), &tree, &parent.iter().collect::<Vec<_>>())
        };
        write().map_err(local_error)
    }

    pub fn push(&self, remote: &Remote, id: Oid) -> Result<Push> {
        self.0.reference(OUT, id, true, "sync").map_err(local_error)?;
        let refused = RefCell::new(None::<String>);
        let result = {
            let mut cb = callbacks(&remote.token);
            cb.push_update_reference(|_, status| {
                *refused.borrow_mut() = status.map(str::to_string);
                Ok(())
            });
            let mut o = PushOptions::new();
            o.remote_callbacks(cb).proxy_options(proxy());
            let mut r = self.0.remote_anonymous(&remote.url).map_err(local_error)?;
            let result = r.push(&[format!("{OUT}:{HEAD}")], Some(&mut o));
            result
        };
        match (result, refused.into_inner()) {
            (Ok(()), None) => Ok(Push::Done),
            (Err(e), _) if e.code() == ErrorCode::NotFastForward => Ok(Push::Behind),
            (Err(e), _) => Err(net_error(e)),
            (Ok(()), Some(m)) if m.contains("fast") || m.contains("fetch first") || m.contains("lock") || m.contains("stale") => Ok(Push::Behind),
            (Ok(()), Some(m)) => Err(AppError::new("sync", format!("GitHub rechazó los cambios: {m}"))),
        }
    }
}
