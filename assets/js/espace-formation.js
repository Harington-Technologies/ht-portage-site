// Espace HT Portage — administration, rubrique « Formation commerciale ».
// Fiches en Markdown (table public.ressources, espace-v27.sql), lisibles et modifiables par les administrateurs :
// kit de prospection (script, arguments, objections, e-mails, suivi) et livret d'accueil des nouveaux arrivants.
(function () {
  'use strict';
  var E = window.ESPACE;
  var zone = document.getElementById('formation');
  if (!E || !zone) return;
  var db = E.db, esc = E.esc;

  var CATS = [['prospection', 'Kit de prospection'], ['onboarding', 'Livret d’accueil']];
  var fiches = [], cat = 'prospection', courante = null;
  var nav = document.getElementById('fo-liste'), vue = document.getElementById('fo-vue'), statut = document.getElementById('fo-statut');
  var dlg = document.getElementById('dlg-fiche'), f = document.getElementById('form-fiche');

  // ---- Markdown minimal (le texte est échappé avant toute mise en forme) ----
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:])/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  }
  function cellules(l) { return l.trim().replace(/^\||\|$/g, '').split('|').map(function (c) { return c.trim(); }); }
  function md(src) {
    var L = String(src || '').replace(/\r/g, '').split('\n'), out = [], i = 0;
    while (i < L.length) {
      var l = L[i];
      if (!l.trim()) { i++; continue; }
      var h = l.match(/^(#{1,4})\s+(.*)$/);
      if (h) { var n = Math.min(h[1].length + 1, 5); out.push('<h' + n + '>' + inline(h[2]) + '</h' + n + '>'); i++; continue; }
      if (/^>/.test(l)) {
        var q = [];
        while (i < L.length && /^>/.test(L[i])) { q.push(L[i].replace(/^>\s?/, '')); i++; }
        out.push('<blockquote>' + md(q.join('\n')) + '</blockquote>'); continue;
      }
      if (/^\s*\|/.test(l) && i + 1 < L.length && /^\s*\|?\s*:?-{3,}/.test(L[i + 1])) {
        var tete = cellules(l); i += 2;
        var corps = [];
        while (i < L.length && /^\s*\|/.test(L[i])) { corps.push(cellules(L[i])); i++; }
        var vide = tete.every(function (c) { return !c; });
        out.push('<div class="fo-table"><table>' + (vide ? '' : '<thead><tr>' + tete.map(function (c) { return '<th>' + inline(c) + '</th>'; }).join('') + '</tr></thead>') +
          '<tbody>' + corps.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + inline(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>');
        continue;
      }
      if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
        var ordonnee = /^\s*\d+\./.test(l), items = [];
        while (i < L.length && /^\s*([-*]|\d+\.)\s+/.test(L[i])) {
          var t = L[i].replace(/^\s*([-*]|\d+\.)\s+/, ''), m = t.match(/^\[( |x|X)\]\s+(.*)$/);
          items.push(m ? '<li class="fo-coche"><span aria-hidden="true">' + (m[1] === ' ' ? '☐' : '☑') + '</span> ' + inline(m[2]) + '</li>' : '<li>' + inline(t) + '</li>');
          i++;
        }
        out.push((ordonnee ? '<ol>' : '<ul>') + items.join('') + (ordonnee ? '</ol>' : '</ul>')); continue;
      }
      var p = [];
      while (i < L.length && L[i].trim() && !/^(#{1,4}\s|>|\s*\||\s*([-*]|\d+\.)\s+)/.test(L[i])) { p.push(L[i]); i++; }
      if (!p.length) { p.push(l); i++; }
      out.push('<p>' + p.map(inline).join('<br>') + '</p>');
    }
    return out.join('\n');
  }

  function dateMaj(iso) { return iso ? new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''; }

  async function charger(garder) {
    var r = await db.from('ressources').select('*').order('categorie').order('ordre').order('titre');
    if (r.error) { vue.innerHTML = '<div class="alerte alerte--manque">' + esc(E.errText(r.error)) + ' — lancez le script supabase/espace-v27.sql dans Supabase.</div>'; return; }
    fiches = r.data || [];
    if (!garder || !fiches.some(function (x) { return x.id === courante; })) {
      var h = (location.hash.split('/')[1] || '');
      var cible = fiches.find(function (x) { return x.id === h; });
      if (cible) { cat = cible.categorie; courante = cible.id; } else courante = null;
    }
    rendre();
  }

  function rendre() {
    document.querySelectorAll('#fo-cats [data-cat]').forEach(function (b) {
      b.setAttribute('aria-selected', b.dataset.cat === cat ? 'true' : 'false');
    });
    var liste = fiches.filter(function (x) { return x.categorie === cat; });
    if (!liste.some(function (x) { return x.id === courante; })) courante = liste.length ? liste[0].id : null;
    nav.innerHTML = liste.length ? liste.map(function (x, k) {
      return '<button type="button" class="fo-item" data-id="' + x.id + '"' + (x.id === courante ? ' aria-current="true"' : '') + '><span class="fo-num">' + (k + 1) + '</span><span>' + esc(x.titre) + '</span></button>';
    }).join('') : '<p class="small">Aucune fiche dans cette rubrique.</p>';
    var x = fiches.find(function (y) { return y.id === courante; });
    vue.innerHTML = x ? '<article class="fo-doc"><h2>' + esc(x.titre) + '</h2>' + md(x.contenu) +
      '<p class="small fo-maj">Mise à jour le ' + dateMaj(x.updated_at) + (x.maj_par_nom ? ' par ' + esc(x.maj_par_nom) : '') + '</p></article>' : '';
    document.getElementById('fo-modifier').disabled = !x;
    document.getElementById('fo-imprimer').textContent = 'Imprimer le ' + (cat === 'onboarding' ? 'livret' : 'kit');
  }

  document.getElementById('fo-cats').addEventListener('click', function (e) {
    var b = e.target.closest('[data-cat]'); if (!b) return; cat = b.dataset.cat; courante = null; rendre();
  });
  nav.addEventListener('click', function (e) {
    var b = e.target.closest('[data-id]'); if (!b) return; courante = b.dataset.id; rendre();
    if (window.innerWidth < 900) vue.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ---- Édition ----
  f.categorie.innerHTML = CATS.map(function (c) { return '<option value="' + c[0] + '">' + esc(c[1]) + '</option>'; }).join('');
  var apercu = document.getElementById('fiche-apercu');
  function basculer(mode) {
    document.querySelectorAll('#fiche-onglets [data-mode]').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.mode === mode ? 'true' : 'false'); });
    f.contenu.hidden = mode !== 'texte'; apercu.hidden = mode !== 'apercu';
    if (mode === 'apercu') apercu.innerHTML = '<article class="fo-doc">' + md(f.contenu.value) + '</article>';
  }
  document.getElementById('fiche-onglets').addEventListener('click', function (e) { var b = e.target.closest('[data-mode]'); if (b) basculer(b.dataset.mode); });

  function ouvrir(x) {
    f.reset(); E.setStatus(document.getElementById('fiche-statut'), '');
    f.edit_id.value = x ? x.id : '';
    f.titre.value = x ? x.titre : '';
    f.categorie.value = x ? x.categorie : cat;
    var memes = fiches.filter(function (y) { return y.categorie === cat; });
    f.ordre.value = x ? x.ordre : (memes.length ? Math.max.apply(null, memes.map(function (y) { return y.ordre; })) + 1 : 1);
    f.contenu.value = x ? x.contenu : '';
    document.getElementById('fiche-titre').textContent = x ? 'Modifier la fiche' : 'Nouvelle fiche';
    document.getElementById('fiche-suppr').hidden = !x;
    basculer('texte');
    dlg.showModal();
  }
  document.getElementById('fo-nouveau').addEventListener('click', function () { ouvrir(null); });
  document.getElementById('fo-modifier').addEventListener('click', function () { ouvrir(fiches.find(function (y) { return y.id === courante; })); });
  dlg.querySelectorAll('[data-fermer]').forEach(function (b) { b.addEventListener('click', function () { dlg.close(); }); });

  f.addEventListener('submit', async function (e) {
    e.preventDefault();
    var st = document.getElementById('fiche-statut');
    var d = { titre: f.titre.value.trim(), categorie: f.categorie.value, ordre: parseInt(f.ordre.value, 10) || 100, contenu: f.contenu.value };
    if (!d.titre) { E.setStatus(st, 'Donnez un titre à la fiche.', 'error'); return; }
    var r = f.edit_id.value ? await db.from('ressources').update(d).eq('id', f.edit_id.value).select('id').single()
      : await db.from('ressources').insert(d).select('id').single();
    if (r.error) { E.setStatus(st, E.errText(r.error), 'error'); return; }
    courante = r.data.id; cat = d.categorie;
    dlg.close();
    await charger(true);
    E.setStatus(statut, 'Fiche enregistrée.', 'ok');
  });
  document.getElementById('fiche-suppr').addEventListener('click', async function () {
    if (!f.edit_id.value || !confirm('Supprimer définitivement la fiche « ' + f.titre.value + ' » ?')) return;
    var r = await db.from('ressources').delete().eq('id', f.edit_id.value);
    if (r.error) { E.setStatus(document.getElementById('fiche-statut'), E.errText(r.error), 'error'); return; }
    courante = null; dlg.close(); await charger(true);
    E.setStatus(statut, 'Fiche supprimée.', 'ok');
  });

  // ---- Impression (ou PDF) de toute la rubrique ----
  document.getElementById('fo-imprimer').addEventListener('click', function () {
    var liste = fiches.filter(function (x) { return x.categorie === cat; });
    var titre = cat === 'onboarding' ? 'Livret d’accueil' : 'Kit de prospection';
    var w = window.open('', '_blank');
    if (!w) { E.setStatus(statut, 'Autorisez les fenêtres pop-up pour imprimer.', 'error'); return; }
    var css = 'body{font:15px/1.55 "Inter Tight",Arial,sans-serif;color:#1B1C1C;max-width:760px;margin:32px auto;padding:0 24px}' +
      'h1{color:#0D1B3E;font-size:30px;margin:0 0 4px}h2{color:#0D1B3E;font-size:22px;margin:0 0 12px;padding-top:8px;border-top:3px solid #F4A6C0}' +
      'h3{color:#0D1B3E;font-size:17px;margin:20px 0 8px}h4{font-size:15px}section{break-before:page}section:first-of-type{break-before:auto}' +
      'table{border-collapse:collapse;width:100%;margin:10px 0;font-size:13.5px}th,td{border:1px solid #DDD;padding:6px 8px;text-align:left;vertical-align:top}th{background:#F3F1F5}' +
      'blockquote{margin:10px 0;padding:8px 14px;border-left:3px solid #F4A6C0;background:#FBF8FA}blockquote p{margin:6px 0}' +
      '.couv{height:60vh;display:flex;flex-direction:column;justify-content:center}.couv p{color:#555}li.fo-coche{list-style:none;margin-left:-18px}a{color:#0D1B3E}';
    w.document.write('<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>HT Portage — ' + titre + '</title><style>' + css + '</style></head><body>' +
      '<div class="couv"><h1>' + titre + '</h1><p>HT Portage · Harington Technologies — document interne, ne pas diffuser</p><p>Édition du ' + new Date().toLocaleDateString('fr-FR') + '</p>' +
      '<ol>' + liste.map(function (x) { return '<li>' + esc(x.titre) + '</li>'; }).join('') + '</ol></div>' +
      liste.map(function (x) { return '<section><h2>' + esc(x.titre) + '</h2>' + md(x.contenu) + '</section>'; }).join('') +
      '</body></html>');
    w.document.close();
    setTimeout(function () { w.focus(); w.print(); }, 300);
  });

  var charge = false;
  function siVisible() { if (E.sectionAdmin() === 'formation' && !charge) { charge = true; charger(); } }
  window.addEventListener('hashchange', siVisible);
  setTimeout(siVisible, 400);
})();
