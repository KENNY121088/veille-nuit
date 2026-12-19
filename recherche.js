// Recherche de secours, sans Claude : GitHub lance ce fichier, Gemini cherche sur internet.
// Elle ne tourne que si Claude n'a pas mis la liste à jour ce matin (sauf lancement forcé à la main).
const fs = require("fs");
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) { console.log("Pas de cle Gemini : recherche non lancee."); process.exit(0); }
const MODELS = (process.env.GEMINI_MODELS || "gemini-flash-latest").split(",");
const data = JSON.parse(fs.readFileSync("offres.json", "utf8"));
const offres = Array.isArray(data.offres) ? data.offres : [];
const aujourdhui = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris" }).format(new Date()); // JJ/MM/AAAA
// Claude a deja fait sa recherche ce matin ? Alors on ne lance rien (et on ne depense rien).
if (process.env.FORCER !== "1" && ((data.maj && data.maj.date === aujourdhui) || offres.some(o => o.ajout === aujourdhui))) {
  console.log("La liste a deja ete mise a jour aujourd'hui (" + aujourdhui + ") : pas besoin du secours."); process.exit(0);
}
const slug = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "offre";
const idOf = o => slug((o.employeur || "") + "-" + (o.titre || "") + "-" + (o.lieu || ""));
const norm = x => String(x || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const connues = offres.map(o => [o.titre, o.employeur, o.lieu].filter(Boolean).join(" / ")).join(" ; ").slice(0, 4000);
const prompt = `Cherche sur le web des offres d'emploi ACTUELLES (publiees il y a moins de 30 jours) en France, dans un rayon d'environ 30 km autour de Buchelay (78200, Yvelines) : Mantes-la-Jolie, Mantes-la-Ville, Buchelay, Limay, Rosny-sur-Seine, Gargenville, Epone, Aubergenville, Les Mureaux, Meulan, Vernouillet, Verneuil-sur-Seine, Poissy et environs. Types de contrat acceptes : CDD, vacation, interim, extra. JAMAIS de CDI. La personne n'a pas de diplome. Trois familles de postes :
(1) veilleur ou veilleuse de nuit, surveillant ou surveillante de nuit (foyers de l'enfance, MECS, EHPAD, foyers, internats, hotels) ;
(2) agent d'accueil, hote ou hotesse d'accueil (jour ou nuit), sans diplome exige ou debutant accepte ;
(3) tout autre poste DE NUIT accessible sans diplome, debutant accepte (receptionniste de nuit, agent de tri, preparateur de commandes, agent d'entretien de nuit...).
Exclus : postes qui exigent un diplome ou une carte professionnelle (infirmier, aide-soignant, educateur diplome, agent de securite CQP/APS), offres a Domont ou Saint-Maximin, offres en CDI.
Sources possibles : France Travail (candidat.francetravail.fr), Indeed, Hellowork, sites des associations et des agences d'interim.
N'invente rien : ne donne que des offres trouvees dans tes recherches, avec l'adresse reelle et complete de l'annonce. Ne redonne pas ces offres deja connues : ${connues || "aucune"}.
Reponds UNIQUEMENT par un tableau JSON de 0 a 8 objets, sans texte autour, chacun avec : "titre", "employeur", "lieu" (ville), "contrat" (ex. "CDD", "Interim", "Vacation"), "horaires" ("Nuit" ou "Jour" si connu, sinon ""), "publie" (ex. "il y a 3 jours" si lu, sinon ""), "url" (adresse complete en https de l'annonce), "resume" (une phrase simple : ce que dit l'annonce, et "debutant accepte" ou "sans diplome" si c'est ecrit).`;

async function ask(model) {
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": KEY },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.4 } })
  });
  const t = await r.text();
  if (!r.ok) { const e = new Error("HTTP " + r.status + " " + t.slice(0, 300).replace(/\s+/g, " ")); e.status = r.status; throw e; }
  const j = JSON.parse(t), c = j.candidates && j.candidates[0];
  const txt = ((c && c.content && c.content.parts) || []).map(p => p.text || "").join("");
  const g = c && c.groundingMetadata;
  const cherche = !!(g && ((g.webSearchQueries || []).length || (g.groundingChunks || []).length));
  if (process.env.DEBUG === "1") console.log("DEBUG recherches=" + JSON.stringify((g && g.webSearchQueries) || []) + " | fin=" + (c && c.finishReason) + " | texte=" + txt.slice(0, 1500).replace(/\s+/g, " "));
  return { txt, cherche };
}
function parse(txt) { const a = txt.indexOf("["), b = txt.lastIndexOf("]"); if (a < 0 || b <= a) return []; try { const v = JSON.parse(txt.slice(a, b + 1)); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
async function vivant(u) {
  // On ecarte les adresses qui n'existent pas. Certains sites bloquent les robots : dans ce cas l'offre reste, marquee "a verifier".
  try { const r = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(12000), headers: { "user-agent": "Mozilla/5.0" } }); return (r.status === 404 || r.status === 410) ? "mort" : (r.ok ? "ok" : "non verifie"); }
  catch (e) { return /ENOTFOUND|EAI_AGAIN/.test(String(e && e.cause && e.cause.code || e)) ? "mort" : "non verifie"; }
}
(async () => {
  let res = null, err = "";
  for (const m of MODELS) {
    try { res = await ask(m.trim()); console.log("Modele utilise : " + m + (res.cherche ? " (recherche internet faite)" : " (PAS de recherche internet)")); if (res.cherche) break; err = "Le modele " + m + " a repondu sans chercher sur internet."; res = null; }
    catch (e) { err = m + " : " + e.message; console.log("Echec " + err); }
  }
  if (!res) { console.log("Recherche impossible aujourd'hui. " + err); process.exit(1); }
  const trouvees = parse(res.txt);
  console.log("Gemini a propose " + trouvees.length + " offre(s).");
  const vus = new Set(offres.flatMap(o => [idOf(o), norm(o.url)]).filter(Boolean));
  const neu = [];
  for (const o of trouvees.slice(0, 8)) {
    if (!o || !o.titre || !o.lieu) continue;
    const url = /^https:\/\/[^\s]+$/.test(o.url || "") ? String(o.url).slice(0, 500) : "";
    const contrat = String(o.contrat || "");
    if (!url) { console.log("Ecarte (pas d'adresse) : " + o.titre); continue; }
    if (/\bCDI\b/i.test(contrat)) { console.log("Ecarte (CDI) : " + o.titre); continue; }
    if (/domont|saint-maximin/i.test(o.lieu)) { console.log("Ecarte (hors zone) : " + o.titre + " " + o.lieu); continue; }
    const id = idOf(o);
    if (vus.has(id) || vus.has(norm(url))) { console.log("Ecarte (deja connue) : " + o.titre); continue; }
    const etat = await vivant(url);
    if (etat === "mort") { console.log("Ecarte (adresse introuvable) : " + o.titre + " " + url); continue; }
    vus.add(id); vus.add(norm(url));
    neu.push({
      titre: String(o.titre).slice(0, 140), employeur: String(o.employeur || "").slice(0, 120), lieu: String(o.lieu).slice(0, 80),
      contrat: contrat.slice(0, 40), horaires: String(o.horaires || "").slice(0, 10), publie: String(o.publie || "").slice(0, 40), url,
      note: "Trouvée par la recherche automatique, à vérifier" + (etat === "ok" ? " (lien vérifié en ligne)" : " (lien non vérifié)") + (o.resume ? ". " + String(o.resume).slice(0, 300) : ""),
      rang: 0, ajout: aujourdhui, auto: true, source: "gemini"
    });
    console.log("Ajoutee : " + o.titre + " – " + (o.employeur || "?") + " – " + o.lieu + " – " + url + " (" + etat + ")");
  }
  console.log(neu.length + " nouvelle(s) offre(s) ajoutee(s).");
  if (!neu.length) return;
  data.offres = [...offres, ...neu];
  data.maj = { date: aujourdhui, resume: neu.length + " offre(s) trouvée(s) par la recherche automatique, à vérifier" };
  fs.writeFileSync("offres.json", JSON.stringify(data, null, 2) + "\n");
})().catch(e => { console.log("Erreur : " + e.message); process.exit(1); });
