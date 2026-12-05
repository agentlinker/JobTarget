use super::*;
pub fn profile_for_test() -> Result<Option<Profile>> {
    match smoke_mode().as_str() {
        "stream-reload" | "stream-crash" | "fixture" | "coach" | "project" | "practice-flow" => Ok(Some(Profile {
            runtime: serde_json::Value::Null,
            protocol: "openai-responses".into(),
            base: std::env::var("JT_FIXTURE_BASE").map_err(err)?,
            model: "fixture".into(),
            key: "fixture".into(),
        })),
        _ => Ok(None),
    }
}

/// Preserve the preset path and request body, but deliver synthetic smoke traffic to localhost.
pub fn preset_fixture_url(mut url: reqwest::Url, profile: &Profile) -> Result<reqwest::Url> {
    if !smoke_mode().starts_with("preset-") { return Ok(url); }
    if profile.key != "fixture" { return Err("预设验收只允许合成密钥".into()); }
    let port: u16 = std::env::var("JT_PRESET_PORT").map_err(err)?.parse().map_err(err)?;
    url.set_scheme("http").map_err(|_| "无效验收协议")?;
    url.set_host(Some("127.0.0.1")).map_err(err)?;
    url.set_port(Some(port)).map_err(|_| "无效验收端口")?;
    Ok(url)
}
