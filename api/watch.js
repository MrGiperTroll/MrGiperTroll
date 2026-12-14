const DEFAULT_UID = "1110521172640157777";

module.exports = async function handler(req, res) {
  const uid = String(req.query?.id || DEFAULT_UID).replace(/[^0-9]/g, "") || DEFAULT_UID;
  const fallback = `https://discord.com/users/${uid}`;

  try {
    const apiRes = await fetch(`https://api.lanyard.rest/v1/users/${uid}`, {
      headers: { "User-Agent": "MrGiperTroll-DiscordCard/1.0" },
    });
    const json = await apiRes.json();
    const activities = Array.isArray(json?.data?.activities) ? json.data.activities : [];
    const streaming = activities.find((a) => a.type === 1);
    const candidateUrl = streaming?.url || streaming?.details_url || "";
    const target = /^https?:\/\//i.test(candidateUrl) ? candidateUrl : fallback;

    res.setHeader("Cache-Control", "no-cache, no-store, max-age=0, must-revalidate");
    res.redirect(302, target);
  } catch {
    res.setHeader("Cache-Control", "no-cache, no-store, max-age=0, must-revalidate");
    res.redirect(302, fallback);
  }
}
