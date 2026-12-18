// Espace HT Portage — administration, rubrique « Pipeline candidats » (CRM).
// Un lead = une personne prospectée (Boond, ancien collaborateur, LinkedIn) ou venue du site
// (simulation, contact, alerte, candidature, cooptation). Étapes, prochaine action, historique des échanges.
// Les étapes « Dossier en cours », « Contrat envoyé » et « Signé » avancent toutes seules (espace-v25.sql).
(function () {
  'use strict';
  var E = window.ESPACE;
  var zone = document.getElementById('pipeline');
  if (!E || !zone) return;
  var db = E.db, esc = E.esc;

  var ETAPES = [
    ['a_contacter', 'À contacter'], ['contacte', 'Contacté'], ['interesse', 'Intéressé'], ['simulation', 'Simulation'],
    ['dossier', 'Dossier en cours'], ['contrat', 'Contrat envoyé'], ['signe', 'Signé'], ['perdu', 'Perdu']
  ];
  var SOURCES = [
    ['boond', 'Boond (base Harington)'], ['ancien_collaborateur', 'Ancien collaborateur'], ['linkedin', 'LinkedIn'],
    ['simulateur', 'Simulateur du site'], ['contact', 'Contact du site'], ['alerte', 'Alerte missions'],
    ['candidature', 'Candidature à une offre'], ['cooptation', 'Cooptation'], ['autre', 'Autre']
  ];
  var TYPES = { appel: 'Appel', email: 'E-mail', sms: 'SMS', linkedin: 'LinkedIn', rdv: 'Rendez-vous', note: 'Note', etape: 'Étape' };
  function lib(liste, k) { var x = liste.find(function (e) { return e[0] === k; }); return x ? x[1] : k; }
  function rang(k) { return ETAPES.findIndex(function (e) { return e[0] === k; }); }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function auj() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function dateCourte(iso) { if (!iso) return ''; var p = iso.slice(0, 10).split('-'); return p[2] + '/' + p[1] + '/' + p[0].slice(2); }

  var leads = [], admins = [], derniers = {}, moi = null, filtreEtape = 'actifs', courant = null;
  var liste = document.getElementById('crm-liste'), statut = document.getElementById('crm-statut');
  var q = document.getElementById('crm-q'), selResp = document.getElementById('crm-resp'), cbRelancer = document.getElementById('crm-relancer');
  var dlg = document.getElementById('dlg-lead'), f = document.getElementById('form-lead'), fa = document.getElementById('form-activite');

  f.source.innerHTML = SOURCES.map(function (s) { return '<option value="' + s[0] + '">' + esc(s[1]) + '</option>'; }).join('');
  f.etape.innerHTML = ETAPES.map(function (s) { return '<option value="' + s[0] + '">' + esc(s[1]) + '</option>'; }).join('');

  function nomAdmin(id) { var a = admins.find(function (x) { return x.id === id; }); return a ? a.nom : ''; }

  async function charger() {
    var s = await db.auth.getSession();
    moi = s.data.session ? s.data.session.user.id : null;
    var r = await Promise.all([
      db.from('crm_leads').select('*').order('updated_at', { ascending: false }).limit(5000),
      db.from('admins').select('user_id'),
      db.from('crm_activites').select('lead_id, created_at, type').neq('type', 'etape').order('created_at', { ascending: false }).limit(10000)
    ]);
    if (r[0].error) {
      liste.innerHTML = '<div class="alerte alerte--manque">' + esc(E.errText(r[0].error)) + ' — lancez le script supabase/espace-v25.sql dans Supabase.</div>';
      return;
    }
    leads = r[0].data || [];
    derniers = {};
    (r[2].data || []).forEach(function (a) { if (!derniers[a.lead_id]) derniers[a.lead_id] = a.created_at; });
    var ids = (r[1].data || []).map(function (a) { return a.user_id; });
    if (ids.length) {
      var p = await db.from('profils').select('id, prenom, nom, email').in('id', ids);
      admins = (p.data || []).map(function (x) { return { id: x.id, nom: [x.prenom, x.nom].filter(Boolean).join(' ') || x.email }; })
        .sort(function (a, b) { return a.nom.localeCompare(b.nom, 'fr'); });
    }
    var opt = admins.map(function (a) { return '<option value="' + a.id + '">' + esc(a.nom) + '</option>'; }).join('');
    var v = selResp.value;
    selResp.innerHTML = '<option value="">Tous les responsables</option><option value="moi">Mes leads</option>' + opt + '<option value="aucun">Sans responsable</option>';
    selResp.value = v;
    f.responsable.innerHTML = '<option value="">—</option>' + opt;
    rendre();
  }

  function aRelancer(l) {
    return !l.ne_plus_contacter && l.etape !== 'perdu' && l.etape !== 'signe' && l.prochaine_action_le && l.prochaine_action_le <= auj();
  }

  function rendreKpis(base) {
    var actifs = base.filter(function (l) { return l.etape !== 'perdu' && l.etape !== 'signe'; });
    var relance = base.filter(aRelancer);
    var chauds = base.filter(function (l) { var r = rang(l.etape); return r >= rang('interesse') && r <= rang('contrat'); });
    var mois = auj().slice(0, 7);
    var signes = base.filter(function (l) { return l.etape === 'signe' && (l.updated_at || '').slice(0, 7) === mois; });
    var ca = chauds.reduce(function (s, l) { return s + (l.tjm || 0) * 19; }, 0);
    function k(label, val, note, sombre) {
      return '<div class="kpi' + (sombre ? ' kpi--dark' : '') + '"><span class="kpi__label">' + esc(label) + '</span><span class="kpi__value">' + val + '</span><span class="kpi__note">' + esc(note) + '</span></div>';
    }
    document.getElementById('crm-kpis').innerHTML =
      k('Leads en cours', actifs.length, 'hors signés et perdus', true) +
      k('À relancer', relance.length, 'action prévue aujourd\'hui ou en retard') +
      k('Intéressés et plus', chauds.length, ca ? 'CA mensuel en jeu ≈ ' + E.n0(ca) + ' € (TJM × 19 j)' : 'de « Intéressé » à « Contrat envoyé »') +
      k('Signés ce mois', signes.length, 'devenus consultants');
  }

  function rendre() {
    var resp = selResp.value;
    var base = leads.filter(function (l) {
      if (resp === 'moi') return l.responsable === moi;
      if (resp === 'aucun') return !l.responsable;
      if (resp) return l.responsable === resp;
      return true;
    });
    rendreKpis(base);
    var F = [['actifs', 'En cours', function (l) { return l.etape !== 'perdu' && l.etape !== 'signe'; }]]
      .concat(ETAPES.map(function (e) { return [e[0], e[1], function (l) { return l.etape === e[0]; }]; }))
      .concat([['tous', 'Tous', function () { return true; }]]);
    document.getElementById('crm-etapes').innerHTML = F.map(function (x) {
      return '<button type="button" class="chip" data-f="' + x[0] + '" aria-pressed="' + (x[0] === filtreEtape) + '">' + esc(x[1]) + ' <span class="chip__n">' + base.filter(x[2]).length + '</span></button>';
    }).join('');
    var test = (F.find(function (x) { return x[0] === filtreEtape; }) || F[0])[2];
    var mots = norm(q.value).split(/\s+/).filter(Boolean);
    var vus = base.filter(test).filter(function (l) {
      if (cbRelancer.checked && !aRelancer(l)) return false;
      var t = norm([l.nom, l.email, l.telephone, (l.telephone || '').replace(/\D/g, ''), l.metier, l.competences, l.ville, l.boond_ref, l.notes].join(' '));
      return mots.every(function (m) { return t.indexOf(m) >= 0; });
    });
    // Tri : actions en retard et du jour d'abord, puis les plus récentes
    vus.sort(function (a, b) {
      var ra = aRelancer(a) ? 0 : 1, rb = aRelancer(b) ? 0 : 1;
      if (ra !== rb) return ra - rb;
      if (ra === 0) return (a.prochaine_action_le || '').localeCompare(b.prochaine_action_le || '');
      return (b.updated_at || '').localeCompare(a.updated_at || '');
    });
    if (!leads.length) {
      liste.innerHTML = '<div class="empty-state">Aucun lead pour le moment. « Nouveau lead » pour noter un candidat appelé depuis Boond, ou « Importer les demandes du site » pour reprendre les simulations, contacts et cooptations déjà reçus.</div>';
      return;
    }
    if (!vus.length) { liste.innerHTML = '<p class="small" style="font-size:15px">Aucun lead ne correspond.</p>'; return; }
    var a = auj();
    liste.innerHTML = '<div class="table-wrap"><table class="table" style="min-width:900px"><thead><tr>' +
      '<th scope="col">Lead</th><th scope="col">Source</th><th scope="col">Étape</th><th scope="col">Prochaine action</th><th scope="col">Dernier échange</th><th scope="col">Responsable</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead><tbody>' +
      vus.slice(0, 500).map(function (l) {
        var pa = '';
        if (l.prochaine_action || l.prochaine_action_le) {
          var cls = l.prochaine_action_le && l.prochaine_action_le < a ? 'crm-retard' : l.prochaine_action_le === a ? 'crm-auj' : '';
          pa = (l.prochaine_action_le ? '<span class="' + cls + '">' + (l.prochaine_action_le === a ? 'Aujourd\'hui' : dateCourte(l.prochaine_action_le)) + '</span><br>' : '') + '<span class="small">' + esc(l.prochaine_action || '') + '</span>';
        }
        var tagEtape = l.etape === 'signe' ? 'tag--ok' : l.etape === 'perdu' ? 'tag--muted' : rang(l.etape) >= rang('interesse') ? 'tag--rose' : '';
        return '<tr data-id="' + esc(l.id) + '"><td><button class="link-btn" type="button" data-ouvrir>' + esc(l.nom) + '</button>' +
          (l.ne_plus_contacter ? ' <span class="tag tag--manque">Ne plus contacter</span>' : '') +
          '<br><span class="small">' + esc([l.metier, l.tjm ? l.tjm + ' €/j' : '', l.telephone].filter(Boolean).join(' · ') || l.email || '') + '</span></td>' +
          '<td class="small">' + esc(lib(SOURCES, l.source)) + '</td>' +
          '<td><span class="tag ' + tagEtape + '">' + esc(lib(ETAPES, l.etape)) + '</span></td>' +
          '<td>' + (pa || '<span class="small">—</span>') + '</td>' +
          '<td class="small">' + (derniers[l.id] ? E.date(derniers[l.id]) : '—') + '</td>' +
          '<td class="small">' + esc(nomAdmin(l.responsable) || '—') + '</td>' +
          '<td><div class="row-actions"><button class="btn btn--light btn--sm" type="button" data-ouvrir>Fiche</button></div></td></tr>';
      }).join('') + '</tbody></table></div>' +
      (vus.length > 500 ? '<p class="small">500 premiers leads affichés sur ' + vus.length + ' : affinez la recherche.</p>' : '');
  }

  document.getElementById('crm-etapes').addEventListener('click', function (e) { var b = e.target.closest('[data-f]'); if (b) { filtreEtape = b.dataset.f; rendre(); } });
  q.addEventListener('input', rendre);
  selResp.addEventListener('change', rendre);
  cbRelancer.addEventListener('change', rendre);
  liste.addEventListener('click', function (e) {
    var b = e.target.closest('[data-ouvrir]'); if (!b) return;
    ouvrir(leads.find(function (l) { return l.id === b.closest('tr').dataset.id; }));
  });

  // ---------- Fiche ----------
  function majMotif() { document.getElementById('l-motif-b').hidden = f.etape.value !== 'perdu'; }
  f.etape.addEventListener('change', majMotif);

  function ouvrir(l) {
    courant = l || null;
    f.reset(); E.setStatus(f.querySelector('.form-status'), ''); E.setStatus(fa.querySelector('.form-status'), '');
    f.edit_id.value = l ? l.id : '';
    document.getElementById('lead-titre').textContent = l ? l.nom : 'Nouveau lead';
    document.getElementById('lead-sous').innerHTML = l ? 'Créé le ' + E.date(l.created_at) + (l.profil_id ? ' · <strong>compte espace créé</strong>' : '') +
      (l.boond_ref && /^https?:\/\//.test(l.boond_ref) ? ' · <a href="' + esc(l.boond_ref) + '" target="_blank" rel="noopener">Fiche Boond</a>' : '') +
      (l.telephone ? ' · <a href="tel:' + esc(l.telephone.replace(/[^\d+]/g, '')) + '">' + esc(l.telephone) + '</a>' : '') +
      (l.email ? ' · <a href="mailto:' + esc(l.email) + '">' + esc(l.email) + '</a>' : '') : '';
    ['nom', 'email', 'telephone', 'metier', 'ville', 'competences', 'tjm', 'disponibilite', 'boond_ref', 'motif_perte', 'prochaine_action', 'prochaine_action_le', 'notes'].forEach(function (k) {
      if (l && l[k] != null) f[k].value = l[k];
    });
    f.source.value = l ? l.source : 'boond';
    f.etape.value = l ? l.etape : 'a_contacter';
    f.responsable.value = l ? (l.responsable || '') : (moi || '');
    f.ne_plus_contacter.checked = !!(l && l.ne_plus_contacter);
    majMotif();
    document.getElementById('lead-suppr').hidden = !l;
    document.getElementById('lead-histo').hidden = !l;
    if (l) chargerActivites(); else document.getElementById('lead-activites').innerHTML = '';
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    if (!l) f.nom.focus();
  }
  document.getElementById('crm-nouveau').addEventListener('click', function () { ouvrir(null); });
  dlg.addEventListener('click', function (e) { if (e.target.closest('[data-fermer]')) dlg.close(); });

  async function chargerActivites() {
    var zoneA = document.getElementById('lead-activites');
    zoneA.innerHTML = '<p class="loading">Chargement…</p>';
    var r = await db.from('crm_activites').select('*').eq('lead_id', courant.id).order('created_at', { ascending: false }).limit(200);
    if (r.error) { zoneA.innerHTML = '<p class="small">' + esc(E.errText(r.error)) + '</p>'; return; }
    var acts = r.data || [];
    if (!acts.length) { zoneA.innerHTML = '<p class="small">Aucun échange noté pour le moment.</p>'; return; }
    zoneA.innerHTML = acts.map(function (a) {
      var titre = a.type === 'etape' ? 'Étape : ' + lib(ETAPES, a.resultat) : TYPES[a.type] + (a.resultat ? ' · ' + a.resultat : '');
      return '<div class="crm-act' + (a.type === 'etape' ? ' crm-act--etape' : '') + '"><div class="crm-act__tete"><strong>' + esc(titre) + '</strong> · ' +
        E.date(a.created_at) + ' ' + new Date(a.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) +
        (a.auteur_nom ? ' · ' + esc(a.auteur_nom) : '') + '</div>' + (a.contenu ? '<p>' + esc(a.contenu) + '</p>' : '') + '</div>';
    }).join('');
  }

  f.addEventListener('submit', async function (e) {
    e.preventDefault();
    var st = f.querySelector('.form-status');
    if (!f.checkValidity()) { f.reportValidity(); E.setStatus(st, 'Le nom est obligatoire ; vérifiez l\'e-mail et le téléphone.', 'error'); return; }
    var d = {};
    ['nom', 'email', 'telephone', 'metier', 'ville', 'competences', 'disponibilite', 'boond_ref', 'motif_perte', 'prochaine_action', 'prochaine_action_le', 'notes', 'source', 'etape', 'responsable'].forEach(function (k) {
      var v = String(f[k].value || '').trim(); d[k] = v === '' ? null : v;
    });
    d.tjm = f.tjm.value === '' ? null : Math.round(Number(f.tjm.value));
    d.ne_plus_contacter = f.ne_plus_contacter.checked;
    if (d.etape !== 'perdu') d.motif_perte = null;
    var id = f.edit_id.value;
    // Doublon (même e-mail ou même téléphone) à la création
    if (!id) {
      var tel = (d.telephone || '').replace(/\D/g, '').slice(-9);
      var doublon = leads.find(function (l) {
        return (d.email && l.email && l.email === d.email.toLowerCase()) || (tel.length === 9 && (l.telephone || '').replace(/\D/g, '').slice(-9) === tel);
      });
      if (doublon && !confirm('Un lead existe déjà avec cet e-mail ou ce téléphone : « ' + doublon.nom + ' » (' + lib(ETAPES, doublon.etape) + ').\n\nLe créer quand même ?')) {
        dlg.close(); ouvrir(doublon); return;
      }
    }
    var avant = courant ? courant.etape : null;
    var r = id ? await db.from('crm_leads').update(d).eq('id', id).select().single() : await db.from('crm_leads').insert(d).select().single();
    if (r.error) { E.setStatus(st, E.errText(r.error), 'error'); return; }
    if (avant !== r.data.etape) {
      await db.from('crm_activites').insert({ lead_id: r.data.id, type: 'etape', resultat: r.data.etape, contenu: avant ? 'Changement manuel (avant : ' + lib(ETAPES, avant) + ')' + (r.data.motif_perte ? ' — ' + r.data.motif_perte : '') : 'Lead créé' });
    }
    E.setStatus(st, 'Enregistré.', 'ok');
    await charger();
    var l = leads.find(function (x) { return x.id === r.data.id; });
    if (!id) { ouvrir(l); E.setStatus(f.querySelector('.form-status'), 'Lead créé : notez le premier échange à droite.', 'ok'); }
    else { courant = l; chargerActivites(); }
  });

  document.getElementById('lead-suppr').addEventListener('click', async function () {
    if (!courant) return;
    if (!confirm('Supprimer définitivement le lead « ' + courant.nom + ' » et son historique ?\n\nPour le garder sans le relancer, passez-le plutôt en « Perdu » ou cochez « Ne plus contacter ».')) return;
    var r = await db.from('crm_leads').delete().eq('id', courant.id);
    if (r.error) { alert(E.errText(r.error)); return; }
    dlg.close(); charger();
  });

  // Noter un échange : le lead avance tout seul au premier contact et quand il est intéressé
  fa.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (!courant) return;
    var st = fa.querySelector('.form-status');
    var d = { lead_id: courant.id, type: fa.type.value, resultat: fa.resultat.value || null, contenu: fa.contenu.value.trim() || null };
    if (!d.resultat && !d.contenu) { E.setStatus(st, 'Indiquez un résultat ou un compte rendu.', 'error'); return; }
    var r = await db.from('crm_activites').insert(d);
    if (r.error) { E.setStatus(st, E.errText(r.error), 'error'); return; }
    var maj = {};
    var joint = ['Joint', 'Intéressé', 'Pas intéressé', 'Rappeler'].indexOf(d.resultat) >= 0 || ['email', 'sms', 'linkedin', 'rdv'].indexOf(d.type) >= 0;
    if (courant.etape === 'a_contacter' && (joint || d.resultat === 'Messagerie' || d.resultat === 'Pas de réponse')) maj.etape = 'contacte';
    if (d.resultat === 'Intéressé' && rang(courant.etape) < rang('interesse')) maj.etape = 'interesse';
    if (d.resultat === 'Faux numéro') maj.telephone = null;
    if (Object.keys(maj).length) {
      await db.from('crm_leads').update(maj).eq('id', courant.id);
      if (maj.etape) await db.from('crm_activites').insert({ lead_id: courant.id, type: 'etape', resultat: maj.etape, contenu: 'Après ' + TYPES[d.type].toLowerCase() + (d.resultat ? ' (' + d.resultat + ')' : '') });
    }
    fa.reset();
    E.setStatus(st, d.resultat === 'Pas intéressé' ? 'Noté. Passez le lead en « Perdu » (avec le motif) s\'il ne faut plus le relancer.' : 'Échange noté. Pensez à la prochaine action à gauche.', 'ok');
    await charger();
    courant = leads.find(function (x) { return x.id === d.lead_id; }) || courant;
    f.etape.value = courant.etape; f.telephone.value = courant.telephone || ''; majMotif();
    chargerActivites();
  });

  document.getElementById('crm-importer').addEventListener('click', async function () {
    var b = this; b.disabled = true; E.setStatus(statut, 'Import des demandes du site…');
    var r = await db.rpc('crm_importer_demandes');
    b.disabled = false;
    if (r.error) { E.setStatus(statut, E.errText(r.error), 'error'); return; }
    E.setStatus(statut, r.data ? r.data + ' lead' + (r.data > 1 ? 's' : '') + ' créé' + (r.data > 1 ? 's' : '') + ' à partir des demandes reçues.' : 'Toutes les demandes du site sont déjà dans le pipeline.', 'ok');
    charger();
  });

  // Pastille du menu : leads à relancer
  async function pastille() {
    var r = await db.from('crm_leads').select('id', { count: 'exact', head: true })
      .lte('prochaine_action_le', auj()).eq('ne_plus_contacter', false).not('etape', 'in', '(perdu,signe)');
    if (!r.error) E.badge('pipeline', r.count || 0);
  }

  var charge = false;
  function siVisible() {
    if (E.sectionAdmin() === 'pipeline' && !charge) { charge = true; charger(); }
  }
  window.addEventListener('hashchange', siVisible);
  setTimeout(function () { siVisible(); pastille(); }, 400);
})();
