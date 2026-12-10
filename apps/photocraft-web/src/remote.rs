//! Opening a document from a link and saving it back: `?open=<url>&save=<url>&name=<file>`.
//!
//! A host app (for example a creative studio that stores designs on its server) opens the
//! editor with two URLs it issued, usually signed and expiring: `open` answers a GET with the
//! document's bytes, `save` takes a `multipart/form-data` POST with the edited file in the
//! field `file`. The document opens named `name` with that name as its location, so File › Save
//! sends it to `save` instead of downloading it; Save As under another name still downloads.
//!
//! Both URLs must be on the editor's own origin: a crafted link can't make the editor upload a
//! document somewhere else, and requests carry no credentials beyond what that origin issued.
//! A successful save may answer `{"data": {"editor_save_url": "…"}}` to name the URL for the
//! next save (a host that versions documents signs each link for one revision).

#[cfg(target_arch = "wasm32")]
use std::sync::{Arc, Mutex};

/// A parsed `?open=…&save=…&name=…` link.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RemoteLink {
    pub open: String,
    pub save: Option<String>,
    /// File name the document opens under: its location for File › Save.
    pub name: String,
}

/// Reads the link from a query string's decoded `(key, value)` pairs. `Ok(None)` when the page
/// was opened without `open`; an error when the link is unusable (another origin, a bad name).
pub fn parse(pairs: &[(String, String)], origin: &str) -> Result<Option<RemoteLink>, String> {
    let get = |k: &str| pairs.iter().find(|(key, _)| key == k).map(|(_, v)| v.trim().to_string()).filter(|v| !v.is_empty());
    let Some(open) = get("open") else { return Ok(None) };
    let same_origin = |url: &str| !origin.is_empty() && url.strip_prefix(origin).is_some_and(|rest| rest.starts_with('/'));
    if !same_origin(&open) {
        return Err("the document link must be on this editor's own site".into());
    }
    let save = get("save");
    if save.as_deref().is_some_and(|s| !same_origin(s)) {
        return Err("the save link must be on this editor's own site".into());
    }
    let name = get("name").unwrap_or_else(|| "document.pcraft".into());
    let plain = !name.is_empty() && name.len() <= 120 && !name.contains(['/', '\\']) && !name.starts_with('.');
    if !plain {
        return Err(format!("not a file name: {name}"));
    }
    Ok(Some(RemoteLink { open, save, name }))
}

/// Whether a write to `path` is the linked document's save.
pub fn is_save_target(link: &RemoteLink, path: &str) -> bool {
    link.save.is_some() && std::path::Path::new(path).file_name().is_some_and(|n| n.to_string_lossy() == link.name)
}

/// The URL for the next save, when a save's JSON reply names one.
pub fn next_save_url(reply: &str, origin: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(reply).ok()?;
    let url = v.pointer("/data/editor_save_url")?.as_str()?;
    url.strip_prefix(origin).is_some_and(|rest| rest.starts_with('/')).then(|| url.to_string())
}

/// The save URL in use, replaced after each save that names the next one.
#[cfg(target_arch = "wasm32")]
pub type SaveUrl = Arc<Mutex<Option<String>>>;

#[cfg(target_arch = "wasm32")]
pub use web::{fetch_into, status, upload};

#[cfg(target_arch = "wasm32")]
mod web {
    use super::{RemoteLink, SaveUrl, next_save_url};
    use photocraft_ui_egui::Inbox;
    use wasm_bindgen::JsCast as _;
    use wasm_bindgen_futures::JsFuture;

    fn js(e: wasm_bindgen::JsValue) -> String {
        e.as_string().unwrap_or_else(|| format!("{e:?}"))
    }

    fn origin() -> String {
        web_sys::window().and_then(|w| w.location().origin().ok()).unwrap_or_default()
    }

    /// A small status line over the canvas ("Saving…", "Saved", errors). Errors stay until
    /// clicked; other messages fade after a few seconds.
    pub fn status(text: &str, error: bool) {
        let Some(document) = web_sys::window().and_then(|w| w.document()) else { return };
        let el = match document.get_element_by_id("photocraft_remote") {
            Some(el) => el,
            None => {
                let Ok(el) = document.create_element("div") else { return };
                el.set_id("photocraft_remote");
                let _ = el.set_attribute("role", "status");
                if let Some(body) = document.body() {
                    let _ = body.append_child(&el);
                }
                let hide = wasm_bindgen::closure::Closure::<dyn FnMut()>::new({
                    let el = el.clone();
                    move || {
                        let _ = el.set_attribute("hidden", "");
                    }
                });
                let _ = el.add_event_listener_with_callback("click", hide.as_ref().unchecked_ref());
                hide.forget();
                el
            }
        };
        el.set_text_content(Some(text));
        let _ = el.set_attribute("data-error", if error { "1" } else { "0" });
        let _ = el.remove_attribute("hidden");
        if !error {
            let el2 = el.clone();
            let shown = text.to_string();
            let fade = wasm_bindgen::closure::Closure::once_into_js(move || {
                if el2.text_content().as_deref() == Some(shown.as_str()) {
                    let _ = el2.set_attribute("hidden", "");
                }
            });
            if let Some(w) = web_sys::window() {
                let _ = w.set_timeout_with_callback_and_timeout_and_arguments_0(fade.unchecked_ref(), 4000);
            }
        }
    }

    async fn request(method: &str, url: &str, body: Option<&wasm_bindgen::JsValue>) -> Result<web_sys::Response, String> {
        let init = web_sys::RequestInit::new();
        init.set_method(method);
        init.set_credentials(web_sys::RequestCredentials::SameOrigin);
        if let Some(b) = body {
            init.set_body(b);
        }
        let req = web_sys::Request::new_with_str_and_init(url, &init).map_err(js)?;
        let window = web_sys::window().ok_or("no window")?;
        let resp: web_sys::Response = JsFuture::from(window.fetch_with_request(&req)).await.map_err(js)?.dyn_into().map_err(js)?;
        Ok(resp)
    }

    async fn message(resp: &web_sys::Response) -> String {
        let text = match resp.text() {
            Ok(p) => JsFuture::from(p).await.ok().and_then(|v| v.as_string()).unwrap_or_default(),
            Err(_) => String::new(),
        };
        serde_json::from_str::<serde_json::Value>(&text)
            .ok()
            .and_then(|v| v.get("message").and_then(|m| m.as_str()).map(str::to_string))
            .filter(|m| !m.is_empty())
            .unwrap_or_else(|| format!("HTTP {}", resp.status()))
    }

    /// Downloads the linked document and delivers it to the app to open under `link.name`.
    pub fn fetch_into(link: RemoteLink, inbox: Inbox, ctx: egui::Context) {
        status(&format!("Opening {}…", link.name), false);
        wasm_bindgen_futures::spawn_local(async move {
            let result = async {
                let resp = request("GET", &link.open, None).await?;
                if !resp.ok() {
                    return Err(message(&resp).await);
                }
                let buf = JsFuture::from(resp.array_buffer().map_err(js)?).await.map_err(js)?;
                Ok(js_sys::Uint8Array::new(&buf).to_vec())
            }
            .await;
            match result {
                Ok(bytes) => {
                    inbox.lock().unwrap_or_else(|e| e.into_inner()).push((link.name.clone(), bytes));
                    status(&format!("Opened {}", link.name), false);
                    ctx.request_repaint();
                }
                Err(e) => status(&format!("Couldn't open {}: {e}", link.name), true),
            }
        });
    }

    /// Sends a File › Save of the linked document to the save URL.
    pub fn upload(name: String, bytes: Vec<u8>, save: SaveUrl) {
        let Some(url) = save.lock().unwrap_or_else(|e| e.into_inner()).clone() else { return };
        status(&format!("Saving {name}…"), false);
        wasm_bindgen_futures::spawn_local(async move {
            let result = async {
                let parts = js_sys::Array::of1(&js_sys::Uint8Array::from(bytes.as_slice()));
                let opts = web_sys::BlobPropertyBag::new();
                opts.set_type("application/octet-stream");
                let blob = web_sys::Blob::new_with_u8_array_sequence_and_options(&parts, &opts).map_err(js)?;
                let form = web_sys::FormData::new().map_err(js)?;
                form.append_with_blob_and_filename("file", &blob, &name).map_err(js)?;
                let resp = request("POST", &url, Some(form.as_ref())).await?;
                if !resp.ok() {
                    return Err(message(&resp).await);
                }
                let text = JsFuture::from(resp.text().map_err(js)?).await.map_err(js)?.as_string().unwrap_or_default();
                Ok(next_save_url(&text, &origin()))
            }
            .await;
            match result {
                Ok(next) => {
                    if let Some(next) = next {
                        *save.lock().unwrap_or_else(|e| e.into_inner()) = Some(next);
                    }
                    status(&format!("Saved {name}"), false);
                }
                Err(e) => status(&format!("Not saved — {e}. Use File › Save As to keep a copy."), true),
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGIN: &str = "https://app.example.com";

    fn pairs(v: &[(&str, &str)]) -> Vec<(String, String)> {
        v.iter().map(|(k, v)| ((*k).to_string(), (*v).to_string())).collect()
    }

    #[test]
    fn a_link_on_the_editors_origin_opens_and_saves_under_its_name() {
        let link = parse(
            &pairs(&[
                ("open", "https://app.example.com/api/d/1/editor/0?signature=a"),
                ("save", "https://app.example.com/api/d/1/editor/0/7?signature=b"),
                ("name", "design-1.pcraft"),
            ]),
            ORIGIN,
        )
        .unwrap()
        .unwrap();
        assert_eq!(link.name, "design-1.pcraft");
        assert!(is_save_target(&link, "design-1.pcraft"));
        assert!(!is_save_target(&link, "design-1.psd"), "Save As under another name downloads");
        assert_eq!(parse(&pairs(&[("cpu", "")]), ORIGIN).unwrap(), None);
    }

    #[test]
    fn links_elsewhere_and_odd_names_are_refused() {
        for bad in [
            pairs(&[("open", "https://evil.example/doc")]),
            pairs(&[("open", "https://app.example.com.evil.example/doc")]),
            pairs(&[("open", "https://app.example.com/doc"), ("save", "https://evil.example/upload")]),
            pairs(&[("open", "https://app.example.com/doc"), ("name", "../x.pcraft")]),
            pairs(&[("open", "https://app.example.com/doc"), ("name", ".pcraft")]),
        ] {
            assert!(parse(&bad, ORIGIN).is_err(), "{bad:?}");
        }
        // Without a save link nothing is uploaded: File › Save downloads as usual.
        let view = parse(&pairs(&[("open", "https://app.example.com/doc")]), ORIGIN).unwrap().unwrap();
        assert!(!is_save_target(&view, "document.pcraft"));
    }

    #[test]
    fn the_next_save_url_comes_from_the_reply_when_on_the_same_origin() {
        let reply = r#"{"success":true,"data":{"editor_save_url":"https://app.example.com/api/d/1/editor/1/7?signature=c"}}"#;
        assert_eq!(next_save_url(reply, ORIGIN).as_deref(), Some("https://app.example.com/api/d/1/editor/1/7?signature=c"));
        assert_eq!(next_save_url(r#"{"data":{"editor_save_url":"https://evil.example/x"}}"#, ORIGIN), None);
        assert_eq!(next_save_url("not json", ORIGIN), None);
    }
}
