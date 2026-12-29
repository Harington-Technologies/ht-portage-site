// HT Portage — simulateur de revenus (estimation indicative). Calcul : assets/js/calcul-portage.js
(function () {
  'use strict';
  var C = window.HTP_CALCUL;
  var tjm = document.getElementById('tjm'), jours = document.getElementById('jours');
  var frais = document.getElementById('frais'), pas = document.getElementById('pas');
  if (!C || !tjm || !jours || !frais) return;
  var periode = 'mois';

  var fmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  function eur(x) { return fmt.format(Math.round(x)) + ' €'; }
  function pct(x) { return String(Math.round(x * 1000) / 10).replace('.', ',') + ' %'; }
  function out(name, value) {
    document.querySelectorAll('[data-out="' + name + '"]').forEach(function (el) { el.textContent = value; });
  }
  function montrer(sel, oui) { document.querySelectorAll(sel).forEach(function (el) { el.hidden = !oui; }); }
  function hidden(name, value) {
    var el = document.querySelector('form[data-form="simulation"] [name="' + name + '"]');
    if (el) el.value = value;
  }


  // Estimation du taux de prélèvement à la source (barème 2026, revenus 2025 : loi de finances pour 2026)
  var IR = {
    tranches: [[11600, 0], [29579, 0.11], [84577, 0.30], [181917, 0.41], [Infinity, 0.45]],
    abattement: 0.10, abattementMax: 14426,   // plafond de l abattement de 10 % : seuls les très hauts salaires sont concernés
    demiPart: 1807, parentIsole: 4262,
    decote: { seul: [897, 1982], couple: [1483, 3277] }, decoteTaux: 0.4525
  };
  function bareme(rni, parts) {
    var q = rni / parts, impot = 0, bas = 0;
    IR.tranches.forEach(function (t) { if (q > bas) impot += (Math.min(q, t[0]) - bas) * t[1]; bas = t[0]; });
    return impot * parts;
  }
  function estimerTaux(niAnnuel, situation, enfants, conjoint) {
    var couple = situation === 'couple', isole = situation === 'isole' && enfants > 0;
    var revenus = niAnnuel + (couple ? Math.max(0, conjoint || 0) : 0);
    if (revenus <= 0) return { taux: 0, impot: 0 };
    var abat = function (x) { return x - Math.min(x * IR.abattement, IR.abattementMax); };
    var rni = abat(niAnnuel) + (couple ? abat(Math.max(0, conjoint || 0)) : 0);
    var base = couple ? 2 : 1;
    var partsEnfants = 0;
    for (var k = 1; k <= enfants; k++) partsEnfants += k <= 2 ? 0.5 : 1;
    var parts = base + partsEnfants + (isole ? 0.5 : 0);
    var impot = bareme(rni, parts);
    // Plafonnement du quotient familial
    var demiParts = (parts - base) * 2, plafond;
    if (isole) plafond = IR.parentIsole + Math.max(0, demiParts - 2) * IR.demiPart;
    else plafond = demiParts * IR.demiPart;
    impot = Math.max(impot, bareme(rni, base) - plafond);
    // Décote des foyers peu imposés
    var d = IR.decote[couple ? 'couple' : 'seul'];
    if (impot < d[1]) impot = Math.max(0, impot - Math.max(0, d[0] - IR.decoteTaux * impot));
    return { taux: impot / revenus, impot: impot };
  }
  var estim = document.getElementById('impot-estim');
  var ieSit = document.getElementById('ie-situation'), ieEnf = document.getElementById('ie-enfants'), ieConj = document.getElementById('ie-conjoint');
  function appliquerEstimation(t, j) {
    if (!estim || !estim.open) return;
    document.getElementById('ie-conjoint-b').hidden = ieSit.value !== 'couple';
    var ni = C.calculer({ tjm: t, jours: j, frais: Number(frais.value), pas: 0 }).netImposable * 12;
    var e = estimerTaux(ni, ieSit.value, Number(ieEnf.value), Number(ieConj.value));
    var taux = Math.min(30, Math.round(e.taux * 1000) / 10);
    pas.value = String(taux);
    document.getElementById('ie-res').innerHTML = taux > 0
      ? 'Taux estimé : <strong>' + pct(taux / 100) + '</strong> · impôt annuel estimé du foyer : ' + eur(e.impot)
      : 'Taux estimé : <strong>0 %</strong>, pas d\'impôt sur le revenu estimé pour votre foyer.';
  }

  // Les frais se règlent en euros ; le plafond (fixé dans calcul-portage.js) n'est jamais affiché en pourcentage.
  function update() {
    var t = Number(tjm.value), j = Number(jours.value), ca = t * j;
    var plafond = C.calculer({ tjm: t, jours: j, fraisPct: 1 }).frais;   // frais maximum autorisés pour ce CA
    var max = Math.max(0, Math.floor(plafond / 10) * 10);
    frais.max = String(max);
    if (Number(frais.value) > max) frais.value = String(max);
    appliquerEstimation(t, j);
    var r = C.calculer({ tjm: t, jours: j, frais: Number(frais.value), pas: Number(pas.value) / 100 });
    document.getElementById('frais-max-label').textContent = eur(max);

    var m = periode === 'an' ? 12 : 1;
    document.getElementById('tjm-out').textContent = eur(t);
    document.getElementById('jours-out').textContent = j + ' j';
    document.getElementById('frais-out').textContent = eur(r.frais);
    frais.setAttribute('aria-valuetext', eur(r.frais) + ' par mois');
    document.getElementById('pas-out').textContent = r.pas > 0 ? pct(r.pas) : '—';
    pas.setAttribute('aria-valuetext', r.pas > 0 ? pct(r.pas) : 'non renseigné');

    var avecImpot = r.pas > 0;
    out('periode', periode === 'an' ? 'par an' : 'par mois');
    out('libelle-net', avecImpot ? 'après impôt' : 'avant impôt');
    out('total-principal', eur(r.totalPercu * m));
    out('net-principal', eur((avecImpot ? r.netApresImpot : r.net) * m));
    out('frais-principal', eur(r.frais * m));
    montrer('[data-ligne="compo-frais"]', r.frais > 0);

    out('ca', eur(r.ca * m));
    out('gestion', '− ' + eur(r.gestion * m));
    out('frais', r.frais > 0 ? '− ' + eur(r.frais * m) : '0 €');
    out('cotisations', '− ' + eur((r.patronales + r.salariales) * m));
    out('net', eur(r.net * m));
    out('impot', '− ' + eur(r.impot * m));
    out('total', eur(r.totalPercu * m));
    montrer('[data-ligne="impot"]', avecImpot);
    montrer('[data-ligne="total"]', avecImpot || r.frais > 0);

    out('d-ca', eur(r.ca * m)); out('d-gestion', '− ' + eur(r.gestion * m)); out('d-frais', '− ' + eur(r.frais * m));
    out('d-cout', eur(r.coutEmployeur * m)); out('d-patronales', '− ' + eur(r.patronales * m)); out('d-brut', eur(r.brut * m));
    out('d-base', eur(r.base * m)); out('d-apport', eur(r.apport * m)); out('d-reserve', eur(r.reserve * m)); out('d-cp', eur(r.cp * m));
    out('d-salariales', '− ' + eur(r.salariales * m)); out('d-net', eur(r.net * m)); out('d-impot', '− ' + eur(r.impot * m));
    out('d-net-apres', eur(r.netApresImpot * m)); out('d-frais2', '+ ' + eur(r.frais * m)); out('d-total', eur(r.totalPercu * m));

    var alerte = document.querySelector('[data-out="alerte"]');
    alerte.hidden = !r.sousMinimum;
    alerte.textContent = r.sousMinimum ? 'Avec ce TJM et ce nombre de jours, le salaire de base serait inférieur au minimum de la convention du portage salarial (' + eur(r.baseMin) + ' par mois). Parlons-en ensemble : votre conseiller étudiera la meilleure solution.' : '';

    // Barre de répartition du chiffre d'affaires
    if (r.ca > 0) {
      var w = { net: r.net, frais: r.frais, cotisations: r.patronales + r.salariales, gestion: r.gestion };
      Object.keys(w).forEach(function (k) { var el = document.querySelector('[data-seg="' + k + '"]'); if (el) el.style.width = (w[k] / r.ca * 100) + '%'; });
    }

    var netMois = Math.round(r.net);
    out('recap', 'TJM ' + eur(t) + ' · ' + j + ' jours/mois' + (r.frais > 0 ? ' · frais ' + eur(r.frais) + '/mois' : '') + ' · net estimé ' + eur(netMois) + '/mois');
    hidden('tjm', t);
    hidden('jours', j);
    hidden('net_estime', netMois);
    hidden('frais_pro', Math.round(r.frais));
    hidden('taux_pas', Math.round(r.pas * 1000) / 10);
    hidden('situation', ('Frais professionnels simulés : ' + eur(r.frais) + '/mois' + (r.pas > 0 ? ' · PAS ' + pct(r.pas) : '')).slice(0, 200));

    var lien = document.getElementById('lien-espace');
    if (lien) lien.href = 'espace/connexion.html?inscription=1&tjm=' + t + '&jours=' + j + '&net=' + netMois + '&frais=' + Math.round(r.frais);
  }

  // Valeurs de départ depuis le lien (ex. simulateur.html?tjm=650&jours=19, depuis les pages métiers)
  try {
    var q = new URLSearchParams(location.search);
    [[tjm, 'tjm'], [jours, 'jours']].forEach(function (x) {
      var v = Number(q.get(x[1]));
      if (v && v >= Number(x[0].min) && v <= Number(x[0].max)) x[0].value = String(v);
    });
  } catch (e) { /* lien sans paramètres */ }
  // Taux réglé à la main : l'estimation se referme
  pas.addEventListener('input', function () { if (estim && estim.open) { estim.open = false; } });
  [tjm, jours, frais, pas].forEach(function (el) { el.addEventListener('input', update); });
  if (estim) {
    estim.addEventListener('toggle', function () { if (!estim.open) document.getElementById('ie-res').textContent = ''; update(); });
    [ieSit, ieEnf, ieConj].forEach(function (el) { el.addEventListener('input', update); el.addEventListener('change', update); });
  }
  document.querySelectorAll('[data-periode]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      periode = btn.dataset.periode;
      document.querySelectorAll('[data-periode]').forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
      update();
    });
  });

  // Fenêtre d'explication des frais (barèmes URSSAF)
  var popup = document.getElementById('popup-frais'), aide = document.getElementById('aide-frais');
  if (popup && aide) {
    aide.addEventListener('click', function () { if (popup.showModal) popup.showModal(); else popup.setAttribute('open', ''); });
    var versConseiller = false;
    popup.addEventListener('click', function (e) {
      if (e.target === popup || e.target.closest('[data-fermer]')) {
        versConseiller = !!e.target.closest('a[data-fermer]');
        popup.close ? popup.close() : popup.removeAttribute('open');
      }
    });
    // Au retour, le focus revient sur le « ? » (sauf si l'on part vers le formulaire de rappel)
    popup.addEventListener('close', function () { if (!versConseiller) aide.focus(); versConseiller = false; });
  }

  // Après envoi, le formulaire est réinitialisé : on remet les valeurs de la simulation.
  var form = document.querySelector('form[data-form="simulation"]');
  if (form) form.addEventListener('htp:sent', update);

  update();
})();
