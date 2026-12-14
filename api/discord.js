const DEFAULT_UID = "1110521172640157777";

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function truncate(str, max) {
  const s = String(str ?? "").trim();
  if (!s) return "";
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : s;
}

function emojiToCodepoint(emoji) {
  return Array.from(emoji)
    .map((c) => c.codePointAt(0).toString(16))
    .filter((cp) => cp !== "fe0f")
    .join("-");
}

function resolveAssetUrl(asset, appId) {
  if (!asset) return null;
  if (asset.startsWith("mp:external/")) {
    return `https://media.discordapp.net/${asset.replace(/^mp:/, "")}`;
  }
  if (asset.startsWith("https://") || asset.startsWith("http://")) {
    return asset;
  }
  if (asset.startsWith("spotify:")) {
    return `https://i.scdn.co/image/${asset.slice("spotify:".length)}`;
  }
  if (appId && appId !== "0") {
    return `https://cdn.discordapp.com/app-assets/${appId}/${asset}.png`;
  }
  return null;
}

async function fetchDataUri(url, timeoutMs = 4500) {
  if (!url) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "MrGiperTroll-DiscordCard/1.0" },
    });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") || "image/png").split(";")[0].trim();
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${ct};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function formatElapsed(startMs) {
  if (!startMs) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)} elapsed` : `${pad(m)}:${pad(s)} elapsed`;
}

function renderStatusBadge(discordStatus, isStreaming) {
  const cx = 69;
  const cy = 71;
  const cutout = `<circle cx="${cx}" cy="${cy}" r="10.5" fill="#0d1117"/>`;

  if (isStreaming) {
    return `${cutout}
    <circle cx="${cx}" cy="${cy}" r="8.2" fill="#8950fc"/>
    <polygon points="${cx - 2.3},${cy - 3.6} ${cx + 4.0},${cy} ${cx - 2.3},${cy + 3.6}" fill="#0d1117"/>`;
  }
  if (discordStatus === "online") {
    return `${cutout}<circle cx="${cx}" cy="${cy}" r="7.8" fill="#23a55a"/>`;
  }
  if (discordStatus === "idle") {
    return `${cutout}
    <circle cx="${cx}" cy="${cy}" r="7.8" fill="#f0b232"/>
    <circle cx="${cx - 3.0}" cy="${cy - 2.6}" r="5.5" fill="#0d1117"/>`;
  }
  if (discordStatus === "dnd") {
    return `${cutout}
    <circle cx="${cx}" cy="${cy}" r="7.8" fill="#f23f43"/>
    <rect x="${cx - 4.6}" y="${cy - 1.5}" width="9.2" height="3" rx="1.5" fill="#0d1117"/>`;
  }
  return `${cutout}
  <circle cx="${cx}" cy="${cy}" r="7.8" fill="#80848e"/>
  <circle cx="${cx}" cy="${cy}" r="4.0" fill="#0d1117"/>`;
}

function estimateTextWidth(text, px) {
  let w = 0;
  for (const ch of Array.from(text)) {
    const code = ch.codePointAt(0);
    if ("⋆｡˚°·•".includes(ch)) w += px * 0.42;
    else if (ch === " ") w += px * 0.30;
    else if (code >= 0x1d400 && code <= 0x1d7ff) {
      if ("𝗜𝗶𝗹𝗷𝗿𝘁𝗳".includes(ch)) w += px * 0.38;
      else if ("𝗠𝗪𝗺𝘄".includes(ch)) w += px * 0.84;
      else w += px * 0.58;
    } else if ("iIl1.,:;|!rtfj".includes(ch)) w += px * 0.34;
    else if ("mwMW@".includes(ch)) w += px * 0.84;
    else w += px * 0.56;
  }
  return w;
}

module.exports = async function handler(req, res) {
  const uid = String(req.query?.id || DEFAULT_UID).replace(/[^0-9]/g, "") || DEFAULT_UID;

  let lanyard;
  try {
    const apiRes = await fetch(`https://api.lanyard.rest/v1/users/${uid}`, {
      headers: { "User-Agent": "MrGiperTroll-DiscordCard/1.0" },
    });
    lanyard = await apiRes.json();
    if (!apiRes.ok || !lanyard?.success) {
      res.status(404).setHeader("Content-Type", "application/json").send(JSON.stringify(lanyard));
      return;
    }
  } catch (err) {
    res.status(502).setHeader("Content-Type", "text/plain").send("Failed to fetch Lanyard API");
    return;
  }

  const data = lanyard.data;
  const user = data.discord_user;
  const activities = Array.isArray(data.activities) ? data.activities : [];

  const customStatus = activities.find((a) => a.type === 4);
  const streamingAct = activities.find((a) => a.type === 1);
  const primaryAct =
    streamingAct ||
    (data.listening_to_spotify && data.spotify
      ? {
          type: 2,
          name: "Spotify",
          details: data.spotify.song,
          state: data.spotify.artist,
          assets: {
            large_image: data.spotify.album_art_url,
            large_text: data.spotify.album,
          },
          timestamps: data.spotify.timestamps,
        }
      : activities.find((a) => a.type !== 4));

  const isStreaming = Boolean(streamingAct);

  // Build image URLs to fetch in parallel
  const avatarUrl = user.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`
    : `https://cdn.discordapp.com/embed/avatars/0.png`;

  const decoAsset = user.avatar_decoration_data?.asset;
  const decoUrl = decoAsset
    ? `https://cdn.discordapp.com/avatar-decoration-presets/${decoAsset}.png?size=128&passthrough=false`
    : null;

  const guildTag = user.primary_guild?.tag || null;
  const guildBadgeUrl =
    user.primary_guild?.identity_guild_id && user.primary_guild?.badge
      ? `https://cdn.discordapp.com/guild-tag-badges/${user.primary_guild.identity_guild_id}/${user.primary_guild.badge}.png?size=32`
      : null;

  let emojiUrl = null;
  if (customStatus?.emoji?.id) {
    emojiUrl = `https://cdn.discordapp.com/emojis/${customStatus.emoji.id}.png?size=32`;
  } else if (customStatus?.emoji?.name) {
    const cp = emojiToCodepoint(customStatus.emoji.name);
    if (cp) emojiUrl = `https://cdn.jsdelivr.net/gh/jdecked/twemoji@latest/assets/72x72/${cp}.png`;
  }

  const largeImgUrl = primaryAct
    ? resolveAssetUrl(primaryAct.assets?.large_image, primaryAct.application_id)
    : null;
  const smallImgUrl = primaryAct
    ? resolveAssetUrl(primaryAct.assets?.small_image, primaryAct.application_id)
    : null;

  const [avatarUri, decoUri, guildBadgeUri, emojiUri, largeImgUri, smallImgUri] =
    await Promise.all([
      fetchDataUri(avatarUrl),
      fetchDataUri(decoUrl),
      fetchDataUri(guildBadgeUrl),
      fetchDataUri(emojiUrl),
      fetchDataUri(largeImgUrl),
      fetchDataUri(smallImgUrl),
    ]);

  const displayName = truncate(user.global_name || user.username, 24);
  const username = truncate(user.username, 28);
  const nameWidth = estimateTextWidth(displayName, 15.5);
  const tagX = Math.min(346, Math.round(92 + nameWidth + 8));

  const tagBlock = guildTag
    ? `<g transform="translate(${tagX}, 26)">
        <rect x="0" y="0" width="${Math.round(estimateTextWidth(guildTag, 11) + (guildBadgeUri ? 24 : 12))}" height="19" rx="5" fill="#1b1e29" stroke="#2c3042" stroke-width="1"/>
        ${guildBadgeUri ? `<image href="${guildBadgeUri}" x="5" y="3" width="13" height="13"/>` : ""}
        <text x="${guildBadgeUri ? 20 : 6}" y="13.4" class="sans tag-text">${esc(guildTag)}</text>
      </g>`
    : "";

  let customStatusBlock = "";
  const actInlineText = primaryAct ? truncate(primaryAct.details || primaryAct.name || "", 31) : "";
  const customText = customStatus ? truncate(customStatus.state || "", 20) : "";

  if (actInlineText && (customText || emojiUri)) {
    const monitorIcon = `<g transform="translate(0, 2.5)" fill="#23a55a"><rect x="0" y="0" width="13" height="9" rx="1.8"/><rect x="3.5" y="10.2" width="6" height="1.5" rx="0.75"/></g>`;
    const actW = Math.round(estimateTextWidth(actInlineText, 11.5));
    const dotX = Math.min(238, 17 + actW + 6);
    const emojiX = dotX + 10;
    const textX = emojiUri ? emojiX + 18 : emojiX;
    customStatusBlock = `<g transform="translate(92, 65)">
      ${monitorIcon}
      <text x="17" y="11.2" class="sans status-inline">${esc(actInlineText)}</text>
      <text x="${dotX}" y="11.2" class="sans status-dot">·</text>
      ${emojiUri ? `<image href="${emojiUri}" x="${emojiX}" y="0.5" width="14" height="14"/>` : ""}
      <text x="${textX}" y="11.2" class="sans status-inline">${esc(customText)}</text>
    </g>`;
  } else if (customStatus && (customText || emojiUri)) {
    customStatusBlock = `<g transform="translate(92, 65)">
      ${emojiUri ? `<image href="${emojiUri}" x="0" y="0" width="15" height="15"/>` : ""}
      <text x="${emojiUri ? 20 : 0}" y="11.5" class="sans status-text">${esc(customText)}</text>
    </g>`;
  } else if (actInlineText) {
    const monitorIcon = `<g transform="translate(0, 2.5)" fill="#23a55a"><rect x="0" y="0" width="13" height="9" rx="1.8"/><rect x="3.5" y="10.2" width="6" height="1.5" rx="0.75"/></g>`;
    customStatusBlock = `<g transform="translate(92, 65)">
      ${monitorIcon}
      <text x="17" y="11.2" class="sans status-inline">${esc(actInlineText)}</text>
    </g>`;
  }

  // Bottom activity section
  let activityBlock = "";
  if (primaryAct) {
    let headerLabel = "ACTIVE";
    let headerColor = "#949ba4";
    if (primaryAct.type === 1) {
      headerLabel = `Streaming ${primaryAct.name || "Twitch"}`;
      headerColor = "#a78bfa";
    } else if (primaryAct.type === 2) {
      headerLabel = `Listening to ${primaryAct.name || "Music"}`;
      headerColor = primaryAct.name === "Spotify" ? "#1db954" : "#a78bfa";
    } else if (primaryAct.type === 3) {
      headerLabel = `Watching ${primaryAct.name || ""}`.trim();
      headerColor = "#60a5fa";
    } else if (primaryAct.type === 0) {
      headerLabel = `Playing ${primaryAct.name || "a game"}`;
      headerColor = "#949ba4";
    }

    const line1 = truncate(primaryAct.details || primaryAct.name || "", 32);
    const line2 = truncate(primaryAct.state || "", 36);
    const line3 = truncate(
      primaryAct.assets?.large_text || formatElapsed(primaryAct.timestamps?.start) || "",
      38
    );

    const coverBlock = largeImgUri
      ? `<image href="${largeImgUri}" x="20" y="128" width="64" height="64" clip-path="url(#cover-clip)" preserveAspectRatio="xMidYMid slice"/>`
      : `<rect x="20" y="128" width="64" height="64" rx="10" fill="#161925" stroke="#272243"/>`;

    const smallBadgeBlock = smallImgUri
      ? `<circle cx="77" cy="185" r="12.5" fill="#0d1117"/>
         <image href="${smallImgUri}" x="66.5" y="174.5" width="21" height="21" clip-path="url(#small-clip)" preserveAspectRatio="xMidYMid slice"/>`
      : "";

    const textX = 98;
    activityBlock = `
      <text x="20" y="118" class="sans act-header" fill="${headerColor}">${esc(headerLabel)}</text>
      ${coverBlock}
      ${smallBadgeBlock}
      <text x="${textX}" y="145" class="sans act-title">${esc(line1)}</text>
      ${line2 ? `<text x="${textX}" y="164" class="sans act-sub">${esc(line2)}</text>` : ""}
      ${line3 ? `<text x="${textX}" y="182" class="sans act-muted">${esc(line3)}</text>` : ""}
    `;
  } else {
    activityBlock = `
      <text x="210" y="158" text-anchor="middle" class="sans act-muted">No active game or stream right now</text>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="212" viewBox="0 0 420 212" fill="none" role="img" aria-label="Discord Presence — ${esc(username)}">
  <defs>
    <clipPath id="av-clip"><circle cx="48" cy="50" r="28"/></clipPath>
    <clipPath id="cover-clip"><rect x="20" y="128" width="64" height="64" rx="10"/></clipPath>
    <clipPath id="small-clip"><circle cx="77" cy="185" r="10.5"/></clipPath>
    <style>
      .sans { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
      .name { font-size: 15.5px; font-weight: 700; fill: #f1f5f5; }
      .handle { font-size: 12px; font-weight: 400; fill: #949ba4; }
      .tag-text { font-size: 11px; font-weight: 600; fill: #e6eded; }
      .status-text { font-size: 12.5px; font-weight: 400; fill: #d8e1e0; }
      .status-inline { font-size: 11.5px; font-weight: 400; fill: #b5bac1; }
      .status-dot { font-size: 12px; font-weight: 700; fill: #80848e; }
      .act-header { font-size: 11.5px; font-weight: 600; letter-spacing: 0.01em; }
      .act-title { font-size: 13.5px; font-weight: 700; fill: #f1f5f5; }
      .act-sub { font-size: 12.5px; font-weight: 500; fill: #c9d1d9; }
      .act-muted { font-size: 11.5px; font-weight: 400; fill: #949ba4; }
    </style>
  </defs>

  <!-- Profile Header -->
  ${avatarUri ? `<image href="${avatarUri}" x="20" y="22" width="56" height="56" clip-path="url(#av-clip)" preserveAspectRatio="xMidYMid slice"/>` : `<circle cx="48" cy="50" r="28" fill="#1b1e29"/>`}
  ${decoUri ? `<image href="${decoUri}" x="14" y="16" width="68" height="68" preserveAspectRatio="xMidYMid meet"/>` : ""}
  ${renderStatusBadge(data.discord_status, isStreaming)}

  <text x="92" y="40" class="sans name">${esc(displayName)}</text>
  ${tagBlock}
  <text x="92" y="57" class="sans handle">${esc(username)}</text>
  ${customStatusBlock}

  <!-- Divider -->
  <line x1="20" y1="98" x2="400" y2="98" stroke="#272243" stroke-width="1"/>

  <!-- Live Activity -->
  ${activityBlock}
</svg>`;

  res.status(200);
  res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-store, max-age=0, must-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.send(svg);
}
