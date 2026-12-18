//! DNS-pinned remote media & webpage preview fetcher for Relic Desktop.
//!
//! Runs inside Rust and is exposed only through Tauri IPC (`capture_url`),
//! keeping the WebView CSP locked to `connect-src 'self' ipc: http://ipc.localhost`.
//! Supports direct images, OpenGraph/Twitter previews, and >512 KB SPA pages
//! such as Pinterest `pin.it` short links by reading a bounded 512 KB HTML prefix.

use crate::net_guard::{is_private_or_reserved_ip, validate_remote_url_syntax};
use base64::Engine;
use futures_util::StreamExt;
use reqwest::redirect::Policy;
use serde::Serialize;
use std::net::{IpAddr, SocketAddr};
use std::time::Duration;
use tokio::net::lookup_host;
use url::Url;

pub const MAX_IMAGE_BYTES: usize = 12 * 1024 * 1024;
pub const MAX_HTML_BYTES: usize = 512 * 1024;
pub const MAX_REDIRECTS: usize = 6;
const FETCH_TIMEOUT_SECS: u64 = 10;
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureUrlResponse {
    pub resolution: String,
    pub final_url: String,
    pub mime_type: Option<String>,
    pub bytes_base64: Option<String>,
    pub image_url: Option<String>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub site_name: Option<String>,
    pub author: Option<String>,
    pub theme_color: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct HtmlPreviewMeta {
    pub title: Option<String>,
    pub description: Option<String>,
    pub site_name: Option<String>,
    pub author: Option<String>,
    pub theme_color: Option<String>,
    pub image_url: Option<String>,
}

async fn resolve_and_pin_public_host(url: &Url) -> Result<(String, IpAddr), String> {
    let host_raw = url
        .host_str()
        .ok_or_else(|| "Link is missing a host.".to_string())?;
    let bare = host_raw
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(host_raw)
        .to_string();

    if let Ok(ip) = bare.parse::<IpAddr>() {
        if is_private_or_reserved_ip(ip) {
            return Err("Private or reserved IP addresses cannot be fetched.".to_string());
        }
        return Ok((bare, ip));
    }

    let port = url.port_or_known_default().unwrap_or(443);
    let addrs: Vec<SocketAddr> = lookup_host((bare.as_str(), port))
        .await
        .map_err(|_| "Could not reach host.".to_string())?
        .collect();
    if addrs.is_empty() {
        return Err("Could not resolve host address.".to_string());
    }
    for addr in &addrs {
        if is_private_or_reserved_ip(addr.ip()) {
            return Err("Host resolves to a private or reserved network address.".to_string());
        }
    }
    Ok((bare, addrs[0].ip()))
}

async fn safe_validated_get(
    raw_url: &str,
    accept_header: &str,
) -> Result<(reqwest::Response, Url), String> {
    let mut current = raw_url.to_string();

    for _hop in 0..=MAX_REDIRECTS {
        let parsed = validate_remote_url_syntax(&current)?;
        let (host_key, pinned_ip) = resolve_and_pin_public_host(&parsed).await?;

        let mut builder = reqwest::Client::builder()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(FETCH_TIMEOUT_SECS))
            .user_agent(USER_AGENT);
        if host_key.parse::<IpAddr>().is_err() {
            builder = builder.resolve_to_addrs(&host_key, &[SocketAddr::new(pinned_ip, 0)]);
        }
        let client = builder
            .build()
            .map_err(|_| "Could not initialize HTTP client.".to_string())?;

        let response = client
            .get(parsed.as_str())
            .header(reqwest::header::ACCEPT, accept_header)
            .header(reqwest::header::ACCEPT_ENCODING, "identity")
            .send()
            .await
            .map_err(|_| "Could not reach the remote server.".to_string())?;

        let status = response.status();
        if status.is_redirection() {
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or_else(|| "Remote server sent an empty redirect.".to_string())?;
            let next_url = parsed
                .join(location)
                .map_err(|_| "Remote server sent an invalid redirect.".to_string())?;
            current = next_url.to_string();
            continue;
        }
        if !status.is_success() {
            return Err(format!("Remote server returned HTTP {}.", status.as_u16()));
        }
        return Ok((response, parsed));
    }

    Err("Too many redirects while fetching link.".to_string())
}

async fn read_stream_with_limit(
    response: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, String> {
    if let Some(len) = response.content_length() {
        if len as usize > max_bytes {
            return Err(format!("Payload exceeds {} byte limit.", max_bytes));
        }
    }
    let mut out = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let bytes = chunk.map_err(|_| "Interrupted while reading remote media.".to_string())?;
        if out.len().saturating_add(bytes.len()) > max_bytes {
            return Err(format!("Payload exceeds {} byte limit.", max_bytes));
        }
        out.extend_from_slice(&bytes);
    }
    Ok(out)
}

async fn read_stream_prefix(response: reqwest::Response, max_bytes: usize) -> Vec<u8> {
    let mut out = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(Ok(bytes)) = stream.next().await {
        let remaining = max_bytes.saturating_sub(out.len());
        if remaining == 0 {
            break;
        }
        if bytes.len() >= remaining {
            out.extend_from_slice(&bytes[..remaining]);
            break;
        }
        out.extend_from_slice(&bytes);
    }
    out
}

/// Inspects binary magic bytes (or script-free SVG markup) and returns a safe image MIME.
pub fn detect_safe_image_mime(bytes: &[u8], declared_mime: &str) -> Option<&'static str> {
    if bytes.len() < 4 {
        return None;
    }
    if bytes.len() >= 8 && bytes[0..4] == [0x89, 0x50, 0x4e, 0x47] {
        return Some("image/png");
    }
    if bytes[0..3] == [0xff, 0xd8, 0xff] {
        return Some("image/jpeg");
    }
    if bytes.len() >= 6 && bytes[0..4] == [0x47, 0x49, 0x46, 0x38] {
        return Some("image/gif");
    }
    if bytes.len() >= 12
        && bytes[0..4] == [0x52, 0x49, 0x46, 0x46]
        && bytes[8..12] == [0x57, 0x45, 0x42, 0x50]
    {
        return Some("image/webp");
    }
    if bytes.len() >= 12 && bytes[4..8] == [0x66, 0x74, 0x79, 0x70] {
        let brand = &bytes[8..12];
        if brand == b"avif" || brand == b"avis" || brand == b"mif1" {
            return Some("image/avif");
        }
    }
    if bytes[0..2] == [0x42, 0x4d] {
        return Some("image/bmp");
    }
    if bytes[0..4] == [0x00, 0x00, 0x01, 0x00] {
        return Some("image/x-icon");
    }

    let base_declared = declared_mime
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if base_declared == "image/svg+xml" {
        let head = String::from_utf8_lossy(&bytes[..bytes.len().min(65536)]);
        let trimmed = head.trim_start();
        if !trimmed.starts_with("<svg") && !trimmed.starts_with("<?xml") {
            return None;
        }
        let lower = head.to_ascii_lowercase();
        if lower.contains("<script")
            || lower.contains("<foreignobject")
            || lower.contains("javascript:")
            || has_inline_event_handler(&lower)
        {
            return None;
        }
        return Some("image/svg+xml");
    }
    None
}

fn has_inline_event_handler(lower: &str) -> bool {
    let bytes = lower.as_bytes();
    for i in 0..bytes.len().saturating_sub(4) {
        if bytes[i] == b'o' && bytes[i + 1] == b'n' {
            let prev_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
            if !prev_ok {
                continue;
            }
            let mut j = i + 2;
            while j < bytes.len() && bytes[j].is_ascii_alphabetic() {
                j += 1;
            }
            if j > i + 2 {
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j < bytes.len() && bytes[j] == b'=' {
                    return true;
                }
            }
        }
    }
    false
}

fn decode_html_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}

fn read_html_attr(tag: &str, attr_name: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let needle = attr_name.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut start = 0;

    while let Some(rel) = lower[start..].find(&needle) {
        let idx = start + rel;
        let before_ok = idx == 0 || !bytes[idx - 1].is_ascii_alphanumeric();
        let after_idx = idx + needle.len();
        if before_ok {
            let mut cursor = after_idx;
            while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            if cursor < bytes.len() && bytes[cursor] == b'=' {
                cursor += 1;
                while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                    cursor += 1;
                }
                if cursor < tag.len() {
                    let rest = &tag[cursor..];
                    if let Some(stripped) = rest.strip_prefix('"') {
                        if let Some(end) = stripped.find('"') {
                            return Some(stripped[..end].to_string());
                        }
                    } else if let Some(stripped) = rest.strip_prefix('\'') {
                        if let Some(end) = stripped.find('\'') {
                            return Some(stripped[..end].to_string());
                        }
                    } else {
                        let end = rest
                            .find(|c: char| c.is_ascii_whitespace() || c == '>')
                            .unwrap_or(rest.len());
                        return Some(rest[..end].to_string());
                    }
                }
            }
        }
        start = after_idx;
    }
    None
}

fn collect_tags<'a>(html: &'a str, tag_prefix: &str) -> Vec<&'a str> {
    let lower = html.to_ascii_lowercase();
    let mut tags = Vec::new();
    let mut offset = 0;
    while let Some(pos) = lower[offset..].find(tag_prefix) {
        let start = offset + pos;
        let next_idx = start + tag_prefix.len();
        if let Some(next_ch) = lower.as_bytes().get(next_idx) {
            if next_ch.is_ascii_alphanumeric() {
                offset = next_idx;
                continue;
            }
        }
        if let Some(end_rel) = html[start..].find('>') {
            let end = start + end_rel + 1;
            tags.push(&html[start..end]);
            offset = end;
        } else {
            break;
        }
    }
    tags
}

fn extract_pinimg_fallback(html: &str) -> Option<String> {
    const PREFIX: &str = "https://i.pinimg.com/";
    let mut offset = 0;
    while let Some(rel) = html[offset..].find(PREFIX) {
        let start = offset + rel;
        let tail = &html[start..];
        let end = tail
            .find(|c: char| matches!(c, '"' | '\'' | '<' | '>' | ' ' | '\n' | '\r' | ')'))
            .unwrap_or(tail.len());
        let candidate = &tail[..end];
        let lc = candidate.to_ascii_lowercase();
        let size_ok = lc.contains("/originals/") || lc.contains("/736x/") || lc.contains("/564x/");
        let ext_ok = lc.ends_with(".jpg")
            || lc.ends_with(".jpeg")
            || lc.ends_with(".png")
            || lc.ends_with(".webp")
            || lc.ends_with(".gif");
        if size_ok && ext_ok {
            return Some(candidate.to_string());
        }
        offset = start + PREFIX.len();
    }
    None
}

pub fn extract_html_preview_meta(html: &str, base_url: &Url) -> HtmlPreviewMeta {
    let mut slice_end = html.len().min(260_000);
    while slice_end > 0 && !html.is_char_boundary(slice_end) {
        slice_end -= 1;
    }
    let head = &html[..slice_end];

    let mut og_title: Option<String> = None;
    let mut og_desc: Option<String> = None;
    let mut meta_desc: Option<String> = None;
    let mut og_image: Option<String> = None;
    let mut twitter_image: Option<String> = None;
    let mut site_name: Option<String> = None;
    let mut author: Option<String> = None;
    let mut theme_color: Option<String> = None;

    for tag in collect_tags(head, "<meta") {
        let key = read_html_attr(tag, "property")
            .or_else(|| read_html_attr(tag, "name"))
            .unwrap_or_default()
            .to_ascii_lowercase();
        let Some(content) = read_html_attr(tag, "content") else {
            continue;
        };
        if key.is_empty() || content.trim().is_empty() {
            continue;
        }
        let decoded = decode_html_entities(content.trim());
        match key.as_str() {
            "og:title" | "twitter:title" if og_title.is_none() => og_title = Some(decoded),
            "og:description" | "twitter:description" if og_desc.is_none() => {
                og_desc = Some(decoded)
            }
            "description" if meta_desc.is_none() => meta_desc = Some(decoded),
            "og:image" | "og:image:secure_url" if og_image.is_none() => og_image = Some(decoded),
            "twitter:image" | "twitter:image:src" if twitter_image.is_none() => {
                twitter_image = Some(decoded)
            }
            "og:site_name" | "application-name" if site_name.is_none() => {
                site_name = Some(decoded)
            }
            "author" | "article:author" if author.is_none() => author = Some(decoded),
            "theme-color" if theme_color.is_none() => {
                let c = decoded.trim();
                let valid = c.starts_with('#')
                    && (c.len() == 4 || c.len() == 7)
                    && c[1..].chars().all(|ch| ch.is_ascii_hexdigit());
                if valid {
                    theme_color = Some(c.to_ascii_uppercase());
                }
            }
            _ => {}
        }
    }

    let mut link_image: Option<String> = None;
    if og_image.is_none() && twitter_image.is_none() {
        for tag in collect_tags(head, "<link") {
            let rel = read_html_attr(tag, "rel")
                .unwrap_or_default()
                .to_ascii_lowercase();
            let as_attr = read_html_attr(tag, "as")
                .unwrap_or_default()
                .to_ascii_lowercase();
            let Some(href) = read_html_attr(tag, "href") else {
                continue;
            };
            if rel == "image_src" || (rel == "preload" && as_attr == "image") {
                link_image = Some(decode_html_entities(href.trim()));
                break;
            }
        }
    }

    let pinimg = if og_image.is_none()
        && twitter_image.is_none()
        && link_image.is_none()
        && base_url.as_str().to_ascii_lowercase().contains("pinterest.")
    {
        extract_pinimg_fallback(head)
    } else {
        None
    };

    let title = og_title.or_else(|| {
        let lower = head.to_ascii_lowercase();
        let start = lower.find("<title")?;
        let gt = head[start..].find('>')? + start + 1;
        let end = lower[gt..].find("</title>")? + gt;
        let raw = decode_html_entities(head[gt..end].trim());
        let compact = raw.split_whitespace().collect::<Vec<_>>().join(" ");
        if compact.is_empty() {
            None
        } else {
            Some(compact)
        }
    });

    let raw_image = og_image.or(twitter_image).or(link_image).or(pinimg);
    let image_url = raw_image.and_then(|raw| {
        base_url.join(&raw).ok().and_then(|u| {
            if u.scheme() == "http" || u.scheme() == "https" {
                Some(u.to_string())
            } else {
                None
            }
        })
    });

    HtmlPreviewMeta {
        title: title.map(|s| s.chars().take(140).collect()),
        description: og_desc.or(meta_desc).map(|s| s.chars().take(260).collect()),
        site_name: site_name.map(|s| s.chars().take(80).collect()),
        author: author.map(|s| s.chars().take(80).collect()),
        theme_color,
        image_url,
    }
}

async fn fetch_image_only(url: &str) -> Result<(String, Vec<u8>, String), String> {
    let (res, final_url) = safe_validated_get(
        url,
        "image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.9,*/*;q=0.1",
    )
    .await?;
    let declared = res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let bytes = read_stream_with_limit(res, MAX_IMAGE_BYTES).await?;
    let verified = detect_safe_image_mime(&bytes, &declared)
        .ok_or_else(|| "Unsupported preview image format.".to_string())?;
    Ok((verified.to_string(), bytes, final_url.to_string()))
}

pub async fn fetch_safe_remote_media(raw_url: &str) -> Result<CaptureUrlResponse, String> {
    let (res, final_url) = safe_validated_get(
        raw_url,
        "image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.9,text/html;q=0.7,*/*;q=0.1",
    )
    .await?;

    let content_type = res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let base_type = content_type.split(';').next().unwrap_or("").trim();

    if base_type.starts_with("image/")
        || base_type == "application/octet-stream"
        || base_type.is_empty()
    {
        let bytes = read_stream_with_limit(res, MAX_IMAGE_BYTES).await?;
        let verified = detect_safe_image_mime(&bytes, base_type)
            .ok_or_else(|| "Link did not return a supported image format.".to_string())?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        return Ok(CaptureUrlResponse {
            resolution: "image".to_string(),
            final_url: final_url.to_string(),
            mime_type: Some(verified.to_string()),
            bytes_base64: Some(b64),
            image_url: None,
            title: None,
            description: None,
            site_name: None,
            author: None,
            theme_color: None,
        });
    }

    if base_type == "text/html" || base_type == "application/xhtml+xml" {
        let html_bytes = read_stream_prefix(res, MAX_HTML_BYTES).await;
        let html = String::from_utf8_lossy(&html_bytes);
        let meta = extract_html_preview_meta(&html, &final_url);

        if let Some(img_url) = meta.image_url.as_deref() {
            if let Ok((mime, bytes, resolved_img)) = fetch_image_only(img_url).await {
                let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                return Ok(CaptureUrlResponse {
                    resolution: "webpage-preview".to_string(),
                    final_url: final_url.to_string(),
                    mime_type: Some(mime),
                    bytes_base64: Some(b64),
                    image_url: Some(resolved_img),
                    title: meta.title,
                    description: meta.description,
                    site_name: meta.site_name,
                    author: meta.author,
                    theme_color: meta.theme_color,
                });
            }
        }

        return Ok(CaptureUrlResponse {
            resolution: "webpage-meta".to_string(),
            final_url: final_url.to_string(),
            mime_type: None,
            bytes_base64: None,
            image_url: None,
            title: meta.title,
            description: meta.description,
            site_name: meta.site_name,
            author: meta.author,
            theme_color: meta.theme_color,
        });
    }

    Err("Unsupported link content type.".to_string())
}

#[tauri::command]
pub async fn capture_url(url: String) -> Result<CaptureUrlResponse, String> {
    fetch_safe_remote_media(&url).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_magic_bytes_and_rejects_scripted_svg() {
        assert_eq!(
            detect_safe_image_mime(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], ""),
            Some("image/png")
        );
        assert_eq!(
            detect_safe_image_mime(&[0xff, 0xd8, 0xff, 0xe0], ""),
            Some("image/jpeg")
        );
        let bad_svg = b"<svg onload=\"alert(1)\"><script>x()</script></svg>";
        assert_eq!(detect_safe_image_mime(bad_svg, "image/svg+xml"), None);
        let ok_svg = b"<svg xmlns=\"http://www.w3.org/2000/svg\"><rect width=\"10\" height=\"10\"/></svg>";
        assert_eq!(
            detect_safe_image_mime(ok_svg, "image/svg+xml"),
            Some("image/svg+xml")
        );
    }

    #[test]
    fn extracts_og_and_pinterest_meta() {
        let base = Url::parse("https://www.pinterest.com/pin/123456/").unwrap();
        let html = r#"<html><head>
            <meta property="og:title" content="Brutalist Monolith &amp; Stone" />
            <meta name="theme-color" content="#1f1f1d" />
            <link rel="preload" as="image" href="https://i.pinimg.com/736x/aa/bb/cc/study.jpg" />
        </head><body></body></html>"#;
        let meta = extract_html_preview_meta(html, &base);
        assert_eq!(meta.title.as_deref(), Some("Brutalist Monolith & Stone"));
        assert_eq!(meta.theme_color.as_deref(), Some("#1F1F1D"));
        assert_eq!(
            meta.image_url.as_deref(),
            Some("https://i.pinimg.com/736x/aa/bb/cc/study.jpg")
        );
    }
}
