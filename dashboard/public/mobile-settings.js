window.SymMobilePages = window.SymMobilePages || {};
window.SymMobilePages.settings = function (M) {
  'use strict';
  // Page Réglages : session, application, sécurité. Aucun jeton, textContent uniquement.
  var UI = window.SymUI;
  var session = M.h('div');
  session.appendChild(M.row('Appareil', 'Téléphone'));
  var etat = M.row('Connexion', 'vérification…');
  session.appendChild(etat);
  var out = M.h('button', 'btn danger', 'Se déconnecter');
  out.type = 'button';
  out.addEventListener('click', function () {
    out.disabled = true;
    M.api('POST', '/api/remote/logout', {}).then(function () { window.location.replace('/remote'); })
      .catch(function () { out.disabled = false; });
  });
  var outWrap = M.h('div', 'spaced'); outWrap.appendChild(out);
  session.appendChild(outWrap);

  var app = M.h('div');
  app.appendChild(M.row('Version', 'Symphonee Mobile V2'));
  app.appendChild(M.muted('Installer : menu des trois points de Chrome, puis « Installer l’application ».'));

  var secu = M.h('div');
  if (UI) secu.appendChild(UI.alertBox('info', 'Commandes journalisées', 'Les commandes du téléphone partent directement au terminal et sont toutes journalisées sur le PC. Les commandes destructrices (suppression récursive, formatage, arrêt du PC, push forcé…) demandent toujours l’accord du PC.'));
  else secu.appendChild(M.muted('Les commandes du téléphone sont journalisées sur le PC ; les commandes destructrices demandent l’accord du PC.'));
  secu.appendChild(M.muted('Le téléphone lit les fichiers des projets en lecture seule ; les fichiers de configuration et les secrets ne sont jamais accessibles.'));

  M.content.replaceChildren(M.card('Session', session), M.card('Application', app), M.card('Sécurité', secu));

  M.quiet(M.getJson('/api/remote/session')).then(function (s) {
    var ok = s && s.authenticated;
    var val = UI ? (ok ? UI.pill('ok', 'Active') : UI.pill('idle', 'Inconnue')) : M.h('span', 'r', ok ? 'active' : 'inconnue');
    etat.replaceChildren(M.h('span', 'l', 'Connexion'), val);
  });
};
