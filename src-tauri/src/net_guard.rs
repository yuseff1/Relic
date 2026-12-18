//! Outbound URL and IP safety guard for Relic Desktop.
//!
//! Mirrors `src/server/mediaFetcher.ts` (`validateRemoteUrlSyntax` and
//! `isPrivateOrReservedIp`) so desktop remote media capture enforces identical
//! public-host, DNS-pinning, and redirect-hop protections without unsafe code.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use url::Url;

const MAX_URL_LEN: usize = 2048;

const BLOCKED_HOSTNAMES: &[&str] = &[
    "localhost",
    "localhost.localdomain",
    "ip6-localhost",
    "ip6-loopback",
    "metadata.google.internal",
    "metadata",
];

/// Returns `true` if `ip` belongs to a loopback, private, link-local, CGNAT,
/// documentation, benchmarking, multicast, broadcast, or reserved non-public range.
pub fn is_private_or_reserved_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_private_ipv4(v4),
        IpAddr::V6(v6) => is_private_ipv6(v6),
    }
}

pub fn is_private_ipv4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _d] = ip.octets();
    if a == 0 {
        return true; // 0.0.0.0/8 current network
    }
    if a == 10 {
        return true; // 10.0.0.0/8 RFC1918
    }
    if a == 100 && (64..=127).contains(&b) {
        return true; // 100.64.0.0/10 CGNAT
    }
    if a == 127 {
        return true; // 127.0.0.0/8 loopback
    }
    if a == 169 && b == 254 {
        return true; // 169.254.0.0/16 link-local & cloud metadata
    }
    if a == 172 && (16..=31).contains(&b) {
        return true; // 172.16.0.0/12 RFC1918
    }
    if a == 192 && b == 0 && c == 0 {
        return true; // 192.0.0.0/24 IETF protocol
    }
    if a == 192 && b == 0 && c == 2 {
        return true; // 192.0.2.0/24 TEST-NET-1
    }
    if a == 192 && b == 168 {
        return true; // 192.168.0.0/16 RFC1918
    }
    if a == 198 && (b == 18 || b == 19) {
        return true; // 198.18.0.0/15 benchmarking
    }
    if a == 198 && b == 51 && c == 100 {
        return true; // TEST-NET-2
    }
    if a == 203 && b == 0 && c == 113 {
        return true; // TEST-NET-3
    }
    if a >= 224 {
        return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
    }
    false
}

pub fn is_private_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_unspecified() || ip.is_loopback() || ip.is_multicast() {
        return true;
    }
    // IPv4-mapped (::ffff:a.b.c.d) or IPv4-compatible addresses
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_private_ipv4(v4);
    }
    let segs = ip.segments();
    // NAT64 well-known prefix 64:ff9b::/96
    if segs[0] == 0x0064 && segs[1] == 0xff9b {
        let v4 = Ipv4Addr::new(
            (segs[6] >> 8) as u8,
            (segs[6] & 0xff) as u8,
            (segs[7] >> 8) as u8,
            (segs[7] & 0xff) as u8,
        );
        return is_private_ipv4(v4);
    }
    let first = segs[0];
    if (first & 0xfe00) == 0xfc00 {
        return true; // fc00::/7 Unique Local
    }
    if (first & 0xffc0) == 0xfe80 {
        return true; // fe80::/10 Link-Local
    }
    if (first & 0xffc0) == 0xfec0 {
        return true; // fec0::/10 Site-Local (deprecated)
    }
    if first == 0x2001 && segs[1] == 0x0db8 {
        return true; // 2001:db8::/32 documentation
    }
    false
}

/// Validates syntax, scheme (`http`/`https`), credentials, and blocked hosts.
pub fn validate_remote_url_syntax(raw_url: &str) -> Result<Url, String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_URL_LEN {
        return Err("Enter a valid web address.".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Enter a valid http or https link.".to_string())?;
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return Err("Only http and https links are supported.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Links with embedded credentials cannot be fetched.".to_string());
    }
    let host_raw = parsed
        .host_str()
        .ok_or_else(|| "Link is missing a host.".to_string())?;
    let host = host_raw.to_ascii_lowercase();
    let host_trimmed = host.trim_end_matches('.');
    if host_trimmed.is_empty() {
        return Err("Link is missing a host.".to_string());
    }
    if BLOCKED_HOSTNAMES.contains(&host_trimmed)
        || host_trimmed.ends_with(".localhost")
        || host_trimmed.ends_with(".local")
        || host_trimmed.ends_with(".internal")
    {
        return Err("Local or private network addresses cannot be fetched.".to_string());
    }

    let bare = host_trimmed
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(host_trimmed);
    if let Ok(ip) = bare.parse::<IpAddr>() {
        if is_private_or_reserved_ip(ip) {
            return Err("Private or reserved IP addresses cannot be fetched.".to_string());
        }
    } else if !host_trimmed.contains('.') {
        return Err("Enter a complete public domain.".to_string());
    }

    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_private_and_metadata_ips() {
        for raw in [
            "127.0.0.1",
            "10.0.0.1",
            "172.16.4.2",
            "192.168.1.10",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "224.0.0.1",
            "::1",
            "::",
            "fe80::1",
            "fc00::1",
            "::ffff:127.0.0.1",
            "64:ff9b::10.0.0.1",
        ] {
            let ip: IpAddr = raw.parse().unwrap();
            assert!(is_private_or_reserved_ip(ip), "expected blocked: {raw}");
        }
    }

    #[test]
    fn allows_public_ips() {
        for raw in ["1.1.1.1", "8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"] {
            let ip: IpAddr = raw.parse().unwrap();
            assert!(!is_private_or_reserved_ip(ip), "expected public: {raw}");
        }
    }

    #[test]
    fn rejects_bad_schemes_and_local_hosts() {
        assert!(validate_remote_url_syntax("file:///etc/passwd").is_err());
        assert!(validate_remote_url_syntax("javascript:alert(1)").is_err());
        assert!(validate_remote_url_syntax("http://localhost:3000/api/mcp").is_err());
        assert!(validate_remote_url_syntax("http://169.254.169.254/latest/meta-data").is_err());
        assert!(validate_remote_url_syntax("https://user:pass@example.com/a.png").is_err());
        assert!(validate_remote_url_syntax("https://pin.it/1GGPa33Ux").is_ok());
    }
}
