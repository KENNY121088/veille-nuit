// Envoie une notification aux appareils de subs.json quand offres.json a de nouvelles offres,
// ou quand notif-test.txt change (essai). Lancé par .github/workflows/notif.yml
const fs = require("fs"), cp = require("child_process"), webpush = require("web-push");
const PUB = "BKB3fIeYxdMIZPyC68kKS52IDgqwtzvRk2d8Ih3VsQh5_RJIBh3VkYYWxYvHUA8G4h33K_WGeAQ6DDqOSUIzItY";
const priv = process.env.VAPID_PRIVATE_KEY;
if (!priv) { console.log("Pas de cle privee : rien envoye."); process.exit(0); }
const subs = JSON.parse(fs.readFileSync("subs.json", "utf8"));
if (!subs.length) { console.log("Aucun appareil inscrit."); process.exit(0); }
const git = a => { try { return cp.execSync("git " + a, { encoding: "utf8" }); } catch (e) { return ""; } };
const changed = git("diff --name-only HEAD~1 HEAD").split("\n");
const slug = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "offre";
const idOf = o => slug((o.employeur || "") + "-" + (o.titre || "") + "-" + (o.lieu || ""));
let title = "", body = "", badge = 1;
if (changed.includes("offres.json")) {
  const now = (JSON.parse(fs.readFileSync("offres.json", "utf8")).offres) || [];
  let old = [];
  try { old = (JSON.parse(git("show HEAD~1:offres.json") || "{}").offres) || []; } catch (e) {}
  const ids = new Set(old.map(idOf)), neu = now.filter(o => !ids.has(idOf(o)));
  if (neu.length === 1) {
    const o = neu[0];
    title = "Nouvelle offre de nuit";
    body = [o.titre, o.employeur, o.lieu].filter(Boolean).join(" – ") + (o.trajet ? " (" + o.trajet + ")" : "");
  } else if (neu.length > 1) {
    title = neu.length + " nouvelles offres de nuit"; badge = neu.length;
    body = neu.slice(0, 3).map(o => [o.employeur || o.titre, o.lieu].filter(Boolean).join(" – ")).join(" · ") + (neu.length > 3 ? "…" : "");
  }
}
if (!body && changed.includes("notif-test.txt")) { title = "Veille de nuit"; body = "Test : les notifications de ton appli fonctionnent."; }
if (!body) { console.log("Rien de nouveau a annoncer."); process.exit(0); }
webpush.setVapidDetails("https://kenny121088.github.io/veille-nuit/", PUB, priv);
(async () => {
  let ok = 0;
  for (const s of subs) {
    try { await webpush.sendNotification(s, JSON.stringify({ title, body, badge, url: "./" }), { TTL: 86400, urgency: "high" }); ok++; }
    catch (e) { console.log("Echec", e.statusCode, String(e.body || e.message).slice(0, 200)); }
  }
  console.log("Envoye a " + ok + " appareil(s) sur " + subs.length + " : " + title + " / " + body);
  if (!ok) process.exit(1);
})();
