/* Centre de contrôle global Hotel Soonré — version 1 */
(function () {
  'use strict';

  const originalRenderDashboard = window.renderDashboard;
  const originalShowPage = window.showPage;
  const originalLoadCloudState = window.loadCloudState;
  const originalMountHotelSelector = window.mountHotelSelector;
  const originalChargerSessionUtilisateur = window.chargerSessionUtilisateur;
  const originalSaveHotel = window.saveHotel;
  const originalDashboardMarkup = document.getElementById('page-dashboard')?.innerHTML || '';

  let platformWorkspaceMode = false;
  let renderGeneration = 0;
  let moduleFlags = {};

  const MODULES = [
    ['messagerie', 'Messagerie'], ['analyses', 'Analyses'],
    ['reservations', 'Réservations'], ['chambres', 'Chambres'],
    ['clients', 'Clients'], ['restauration', 'Restauration'],
    ['salles', 'Salles & événements'], ['magasins', 'Magasins'],
    ['stock', 'Stock'], ['factures', 'Facturation'],
    ['caisse', 'Caisse'], ['depenses', 'Dépenses'],
    ['comptabilite', 'Comptabilité'], ['personnel', 'Personnel'],
    ['pointage', 'Pointage'], ['paie', 'Paie'],
    ['rapports', 'Rapports'], ['audit', 'Audit'],
    ['parametres', 'Paramètres']
  ];

  const ROLE_PERMISSION_GROUPS = [
    ['Tableau de bord',[['dashboard.view','Voir le tableau de bord']]],
    ['Réservations',[['bookings.read','Consulter'],['bookings.create','Créer'],['bookings.update','Modifier'],['bookings.delete','Supprimer'],['bookings.checkin','Effectuer check-in / check-out']]],
    ['Chambres',[['rooms.read','Consulter'],['rooms.create','Créer'],['rooms.update','Modifier'],['rooms.delete','Supprimer'],['rooms.status.update','Changer le statut'],['rooms.manage_rates','Modifier tarifs et caractéristiques']]],
    ['Clients',[['clients.read','Consulter'],['clients.create','Créer'],['clients.update','Modifier'],['clients.delete','Supprimer']]],
    ['Restauration',[['restaurant.read','Consulter'],['restaurant.create','Créer'],['restaurant.update','Modifier'],['restaurant.delete','Supprimer'],['restaurant.collect','Encaisser']]],
    ['Menus & formules',[['menu.read','Consulter le menu'],['menu.create','Créer'],['menu.update','Modifier'],['menu.delete','Supprimer'],['menu.catalog.manage','Gérer formules et catégories']]],
    ['Facturation',[['invoices.read','Consulter les factures'],['invoices.create','Créer / facturer'],['invoices.update','Modifier'],['invoices.delete','Supprimer'],['invoices.collect','Encaisser'],['billing_docs.read','Consulter devis et proformas'],['billing_docs.create','Créer devis et proformas'],['billing_docs.update','Modifier devis et proformas'],['billing_docs.delete','Supprimer devis et proformas']]],
    ['Caisse',[['cash.read','Consulter'],['cash.create','Créer'],['cash.update','Modifier'],['cash.delete','Supprimer'],['cash_sessions.read','Consulter les sessions'],['cash_sessions.create','Ouvrir une session'],['cash_sessions.update','Modifier / fermer une session'],['cash_sessions.delete','Supprimer une session'],['finance.direct_payment_update','Modifier directement les paiements']]],
    ['Dépenses',[['expenses.read','Consulter'],['expenses.create','Créer'],['expenses.update','Modifier'],['expenses.delete','Supprimer']]],
    ['Stock',[['stock.read','Consulter'],['stock.create','Créer'],['stock.update','Modifier'],['stock.delete','Supprimer'],['stock_movements.read','Consulter les mouvements'],['stock_movements.create','Créer un mouvement'],['stock_movements.update','Modifier un mouvement'],['stock_movements.delete','Supprimer un mouvement']]],
    ['Personnel & paie',[['personnel.read','Consulter le personnel'],['personnel.manage','Gérer personnel et pointages'],['payroll.read','Consulter la paie'],['payroll.manage','Gérer la paie']]],
    ['Salles & événements',[['events.read','Consulter'],['events.manage','Gérer les événements'],['events.salles.manage','Gérer les salles']]],
    ['Magasins',[['shops.read','Consulter'],['shops.manage','Gérer locations et contrats'],['shops.catalog.manage','Gérer les magasins']]],
    ['Messagerie',[['messaging.read','Lire les discussions'],['messaging.send','Envoyer des messages']]],
    ['Administration hôtel',[['hotel_settings.read','Consulter les paramètres'],['hotel_settings.update','Modifier les paramètres'],['users.read','Consulter les comptes'],['users.manage','Gérer les comptes']]],
    ['Contrôle & rapports',[['audit.read','Consulter le journal'],['reports.read','Consulter les rapports'],['backup.manage','Gérer les sauvegardes'],['housekeeping.update','Suivi ménage'],['accounting.read','Consulter la comptabilité'],['accounting.manage','Gérer la comptabilité']]],
    ['Opérations système',[['operations.read','Consulter les opérations système'],['operations.manage','Gérer les opérations et synchronisations']]]
  ];
  const HOTEL_BASE_ROLES = ['Directeur Général','Gérant','Accueil / Réception','Ménage','Maintenance'];

  const $ = (id) => document.getElementById(id);
  const isSuperAdmin = () => typeof canCreateHotel === 'function' && canCreateHotel();
  const esc = (value) => typeof escapeHtml === 'function'
    ? escapeHtml(String(value ?? ''))
    : String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (value, currency) => new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: 0
  }).format(Number(value || 0)) + ' ' + (currency || 'FCFA');
  const dateLabel = (value) => value ? new Date(value).toLocaleDateString('fr-FR') : '—';
  const statusLabel = (status) => ({
    active: 'Actif', pending: 'En attente', suspended: 'Suspendu',
    trial: 'Essai', past_due: 'En retard', cancelled: 'Résilié', expired: 'Expiré'
  }[status] || status || '—');
  const statusClass = (status) => ({
    active: 'badge-success', trial: 'badge-info', pending: 'badge-warning',
    past_due: 'badge-warning', suspended: 'badge-danger', cancelled: 'badge-neutral', expired: 'badge-danger'
  }[status] || 'badge-neutral');

  const endOfDayIso = (value) => value ? new Date(value + 'T23:59:59.999Z').toISOString() : null;

  const effectiveSubscriptionStatus = (sub) => {
    if (!sub) return 'pending';
    if (['cancelled','suspended','expired'].includes(sub.status)) return sub.status;
    const expiry = sub.status === 'trial' ? sub.trial_ends_at : sub.current_period_end;
    if (expiry && new Date(expiry).getTime() < Date.now()) return 'expired';
    return sub.status;
  };

  function notify(message, type) {
    if (typeof toast === 'function') toast(message, type || 'info');
  }

  function injectStyles() {
    if ($('platformAdminStyles')) return;
    const style = document.createElement('style');
    style.id = 'platformAdminStyles';
    style.textContent = [
      '#platformConsole{position:fixed;inset:0;z-index:1200;display:none;background:#f3f5f8;color:#172538;font-family:Inter,system-ui,sans-serif;overflow:hidden}',
      'body.platform-console-active #platformConsole{display:flex}',
      'body.platform-console-active #app{display:none!important}',
      '.pc-sidebar{width:270px;flex:0 0 270px;background:#101d2d;color:#dce5ef;display:flex;flex-direction:column;padding:25px 17px 17px;overflow:auto}',
      '.pc-brand{display:flex;align-items:center;gap:12px;padding:3px 8px 27px;border-bottom:1px solid #26364a}',
      '.pc-brand-mark{width:39px;height:39px;border-radius:12px;background:linear-gradient(145deg,#d8b56e,#9d7940);display:grid;place-items:center;color:#142236;font-size:21px;font-weight:900}',
      '.pc-brand strong{display:block;letter-spacing:2px;font-size:15px;color:#fff}.pc-brand small{display:block;font-size:9px;letter-spacing:1.6px;color:#90a2b7;margin-top:4px}',
      '.pc-profile{display:flex;align-items:center;gap:11px;padding:20px 8px 22px;border-bottom:1px solid #26364a}',
      '.pc-avatar{width:38px;height:38px;border-radius:12px;background:#29425b;color:#e9c981;display:grid;place-items:center;font-weight:800;font-size:12px}.pc-avatar.small{width:34px;height:34px;border-radius:50%}',
      '.pc-profile strong,.pc-user-chip strong{display:block;color:#fff;font-size:12px}.pc-profile small,.pc-user-chip small{display:block;color:#91a3b7;font-size:10px;margin-top:3px}',
      '.pc-nav-label{font-size:9px;letter-spacing:1.5px;color:#71869e;font-weight:800;padding:22px 10px 8px}',
      '.pc-nav{display:grid;gap:4px}.pc-nav button{width:100%;border:0;background:transparent;color:#aebdce;text-align:left;padding:11px 10px;border-radius:9px;display:flex;align-items:center;gap:12px;font-size:12px;cursor:pointer;transition:.15s}',
      '.pc-nav button span{width:19px;text-align:center;font-size:16px;color:#8ea4bc}.pc-nav button:hover,.pc-nav button.active{background:#23374d;color:#fff}.pc-nav button.active{box-shadow:inset 3px 0 #d8b56e}.pc-nav button.active span{color:#e6c57f}',
      '.pc-sidebar-bottom{margin-top:auto;padding-top:18px}.pc-security{display:flex;align-items:center;gap:9px;padding:12px 10px;background:#192b40;border:1px solid #2a4058;border-radius:10px}.pc-security strong{display:block;font-size:10px;color:#dce5ef}.pc-security small{display:block;font-size:9px;color:#8197ae;margin-top:3px}.pc-live-dot{width:8px;height:8px;border-radius:50%;background:#58c69a;box-shadow:0 0 0 4px #58c69a22}',
      '.pc-logout{margin-top:10px;width:100%;border:1px solid #35485e;background:transparent;color:#b7c5d3;border-radius:9px;padding:10px;text-align:left;cursor:pointer;font-size:11px}',
      '.pc-main{min-width:0;flex:1;display:flex;flex-direction:column;overflow:auto}.pc-topbar{min-height:100px;background:#fff;border-bottom:1px solid #e5e9ef;padding:21px 34px;display:flex;justify-content:space-between;align-items:center;gap:18px}',
      '.pc-crumb{font-size:9px;letter-spacing:1.3px;color:#8794a4;font-weight:800}.pc-crumb span{padding:0 7px;color:#c4a76c}.pc-topbar h1{margin:7px 0 3px;font-size:23px;color:#14263a;letter-spacing:-.5px}.pc-topbar p{margin:0;color:#7b8796;font-size:11px}',
      '.pc-top-actions{display:flex;align-items:center;gap:17px}.pc-role-pill{background:#f6f0e4;color:#8d6b30;border:1px solid #e8d9b8;padding:8px 11px;border-radius:30px;font-size:9px;font-weight:900;letter-spacing:.8px;white-space:nowrap}.pc-user-chip{display:flex;align-items:center;gap:9px;padding-left:15px;border-left:1px solid #e7ebf0}.pc-user-chip strong{color:#26364a}',
      '.pc-content{padding:27px 34px 40px;overflow:auto;flex:1}.pc-footer{padding:12px 34px;border-top:1px solid #e3e8ef;background:#fff;display:flex;justify-content:space-between;color:#98a2af;font-size:9px;letter-spacing:.8px}',
      '.pc-content .platform-admin{max-width:1500px;margin:0 auto}.pc-content .platform-hero{border-radius:16px;background:linear-gradient(115deg,#14283e,#254c69);padding:29px 32px;min-height:155px}.pc-content .platform-hero h2{font-size:25px}.pc-content .platform-tabs{display:none}',
      '.pc-content .platform-stats{grid-template-columns:repeat(4,minmax(0,1fr))}.pc-content .platform-stat{border-radius:13px;box-shadow:0 4px 18px #1a2d4209}.pc-content .platform-panel{margin-top:18px}.pc-content .platform-hotel,.pc-content .platform-plan{box-shadow:0 5px 20px #1a2d4208;border-color:#e7ebf0}',
      '.pc-content .platform-section-head h2{font-size:19px;color:#1b2d42}.pc-content .platform-section-head p{font-size:11px}.pc-content .platform-note{background:#eef2f6;color:#617184}',
      '.platform-overview-grid{grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin:18px 0}.platform-overview-actions{margin-top:18px;flex-wrap:wrap}.platform-audit-diff{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.platform-audit-json{max-height:320px;overflow:auto;background:#101d2d;color:#dce5ef;padding:14px;border-radius:10px;font-size:11px;white-space:pre-wrap;overflow-wrap:anywhere}.platform-audit-meta{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 16px}.platform-audit-meta p{margin:4px 0}.platform-audit-diff h4{margin:10px 0}@media(max-width:700px){.platform-audit-diff,.platform-audit-meta{grid-template-columns:1fr}}',
      '@media(max-width:900px){.pc-sidebar{width:225px;flex-basis:225px}.pc-topbar{padding:18px 20px}.pc-content{padding:20px}.pc-content .platform-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}',
      '@media(max-width:650px){#platformConsole{overflow:auto;display:none;flex-direction:column}body.platform-console-active #platformConsole{display:flex}.pc-sidebar{width:100%;flex:0 0 auto;padding:14px}.pc-brand{padding-bottom:13px}.pc-profile,.pc-sidebar-bottom,.pc-nav-label{display:none}.pc-nav{display:flex;overflow:auto;padding-top:12px}.pc-nav button{white-space:nowrap;width:auto;flex:0 0 auto}.pc-nav button span{display:none}.pc-topbar{align-items:flex-start;flex-direction:column;padding:16px}.pc-top-actions{width:100%;justify-content:space-between}.pc-content{padding:13px}.pc-content .platform-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.pc-footer{padding:10px 14px;gap:10px;flex-wrap:wrap}}',
      '.platform-admin{display:grid;gap:18px}',
      '.platform-hero{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:25px;border-radius:18px;background:linear-gradient(125deg,#102b42,#174c66);color:#fff}',
      '.platform-hero h2{color:#fff;font-size:24px;margin:5px 0 8px}',
      '.platform-hero p{color:#d8e7ee;max-width:720px;margin:0}',
      '.platform-eyebrow{font-size:10px;letter-spacing:1.4px;font-weight:800;color:#78c8e8;text-transform:uppercase}',
      '.platform-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:12px}',
      '.platform-stat{background:#fff;border:1px solid var(--line);border-radius:13px;padding:16px}',
      '.platform-stat strong{display:block;font-size:25px;color:#102b42}',
      '.platform-stat span{font-size:11px;color:var(--muted)}',
      '.platform-tabs{display:flex;gap:7px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:10px}',
      '.platform-tabs button{border:1px solid var(--line);background:#fff;color:var(--brown-dark);border-radius:9px;padding:9px 13px;font-size:12px;font-weight:700}',
      '.platform-tabs button.active{background:#102b42;color:#fff;border-color:#102b42}',
      '.platform-panel[hidden]{display:none!important}',
      '.platform-section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:13px}',
      '.platform-section-head h2{font-size:18px;margin:0}',
      '.platform-section-head p{font-size:12px;color:var(--muted);margin:4px 0 0}',
      '.platform-hotel-grid,.platform-plan-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(245px,1fr));gap:12px}',
      '.platform-hotel,.platform-plan{background:#fff;border:1px solid var(--line);border-radius:13px;padding:16px;display:grid;gap:11px;min-width:0}',
      '.platform-hotel h3,.platform-plan h3{font-size:16px;margin:3px 0;overflow-wrap:anywhere}',
      '.platform-muted{font-size:11px;color:var(--muted);overflow-wrap:anywhere}',
      '.platform-actions{display:flex;gap:7px;flex-wrap:wrap}',
      '.platform-table-wrap{overflow:auto;background:#fff;border:1px solid var(--line);border-radius:12px}',
      '.platform-table-wrap table{width:100%;border-collapse:collapse;min-width:680px}',
      '.platform-table-wrap th,.platform-table-wrap td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left;font-size:12px;vertical-align:middle}',
      '.platform-table-wrap th{background:#f7f5f0;color:var(--brown-dark);font-size:10px;text-transform:uppercase;letter-spacing:.5px}',
      '.platform-toolbar{display:flex;gap:9px;align-items:center;flex-wrap:wrap}',
      '.platform-search{max-width:320px}',
      '.platform-note{font-size:11px;color:var(--muted);padding:12px;border-radius:10px;background:#f7f5f0}',
      '.platform-return{border-color:#174c66!important;color:#174c66!important;font-weight:800!important}',
      '.platform-modal-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
      '.platform-check-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:9px}',
      '.platform-permission-group{border:1px solid #e6eaf0;border-radius:12px;padding:13px;margin:12px 0;background:#fff}.platform-permission-group h4{margin:0 0 10px;color:#26364a;font-size:12px}.platform-permission-head{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:18px;font-size:12px}.platform-permission-head span{color:#758397}.platform-permission-group .platform-check{background:#fbfcfd}',
      '.platform-check{display:flex;gap:8px;align-items:center;padding:9px;border:1px solid var(--line);border-radius:9px;font-size:12px}',
      '@media(max-width:700px){.platform-hero{align-items:flex-start;flex-direction:column}.platform-modal-grid{grid-template-columns:1fr}.platform-section-head{align-items:flex-start}}'
    ].join('');
    document.head.append(style);
  }

  function restoreHotelDashboardMarkup() {
    const page = $('page-dashboard');
    if (!page || page.dataset.viewMode === 'hotel') return;
    page.innerHTML = originalDashboardMarkup;
    page.dataset.viewMode = 'hotel';
  }

  function ensureReturnButton(visible) {
    let button = $('platformReturnButton');
    if (!visible) {
      button?.remove();
      return;
    }
    const host = document.querySelector('.topbar-right') || document.querySelector('.topbar');
    if (!host) return;
    if (!button) {
      button = document.createElement('button');
      button.id = 'platformReturnButton';
      button.type = 'button';
      button.className = 'btn btn-sm btn-ghost platform-return';
      button.addEventListener('click', returnToPlatformDashboard);
      host.prepend(button);
    }
    const hotel = (availableHotels || []).find((item) => item.id === db.hotelId);
    button.textContent = '← Centre Super Admin' + (hotel?.nom ? ' · ' + hotel.nom : '');
  }

  async function loadHotelModuleFlags() {
    moduleFlags = {};
    if (!db.hotelId || !sb) return;
    const { data, error } = await sb.from('hotel_modules')
      .select('module_key,enabled').eq('hotel_id', db.hotelId);
    if (error) {
      console.warn('Chargement des modules indisponible', error.message);
      return;
    }
    (data || []).forEach((row) => { moduleFlags[row.module_key] = row.enabled === true; });
    applyModuleVisibility();
  }

  function applyModuleVisibility() {
    if (isSuperAdmin()) return;
    document.querySelectorAll('.nav-item[data-page]').forEach((item) => {
      const key = item.dataset.page;
      item.style.display = Object.prototype.hasOwnProperty.call(moduleFlags, key) && moduleFlags[key] === false
        ? 'none' : '';
    });
  }

  async function switchHotelWorkspace(hotelId, openWorkspace) {
    if (!isSuperAdmin() || !(availableHotels || []).some((hotel) => hotel.id === hotelId)) {
      notify('Accès à cet hôtel non autorisé', 'danger');
      return;
    }
    const previousHotelId = db.hotelId;
    if (hotelId !== previousHotelId) {
      try {
        if (typeof queueCloudSync === 'function') await queueCloudSync();
        if (window.hotelSyncPending || recoveryBlocked) {
          throw new Error('Terminez ou récupérez les modifications en attente avant de changer d’hôtel.');
        }
        db.hotelId = hotelId;
        localStorage.setItem('soonre-hotel:' + db.currentUser.id, hotelId);
        await originalLoadCloudState();
        await loadHotelModuleFlags();
      } catch (error) {
        db.hotelId = previousHotelId;
        if (previousHotelId) localStorage.setItem('soonre-hotel:' + db.currentUser.id, previousHotelId);
        try { await originalLoadCloudState(); } catch (_) {}
        notify(error.message || 'Impossible d’ouvrir cet hôtel', 'danger');
        return;
      }
    }
    platformWorkspaceMode = openWorkspace === true;
    if (platformWorkspaceMode) {
      showPage('dashboard');
      notify('Espace hôtel ouvert. Ton identité Super Administrateur est conservée.', 'success');
    } else {
      showPage('dashboard');
    }
  }

  function openHotelWorkspace(hotelId) {
    return switchHotelWorkspace(hotelId, true);
  }

  function returnToPlatformDashboard() {
    if (!isSuperAdmin()) return;
    platformWorkspaceMode = false;
    showPage('dashboard');
  }

  function hotelEditModal(hotelId) {
    const hotel = (availableHotels || []).find((item) => item.id === hotelId);
    if (!hotel) return;
    const body = '<form id="platformHotelForm">' +
      '<div class="form-group"><label>Nom de l’hôtel</label><input id="platformHotelName" class="form-control" maxlength="120" required value="' + esc(hotel.nom) + '"></div>' +
      '<div class="form-group"><label>Ville</label><input id="platformHotelCity" class="form-control" maxlength="80" value="' + esc(hotel.ville || '') + '"></div>' +
      '<div class="form-group"><label>Statut</label><select id="platformHotelStatus" class="form-control">' +
      '<option value="active"' + (hotel.status === 'active' ? ' selected' : '') + '>Actif</option>' +
      '<option value="pending"' + (hotel.status === 'pending' ? ' selected' : '') + '>En attente</option>' +
      '<option value="suspended"' + (hotel.status === 'suspended' ? ' selected' : '') + '>Suspendu</option>' +
      '</select></div><p class="platform-note">Un hôtel suspendu ne pourra plus être utilisé par ses comptes habituels. Ton accès Super Administrateur reste disponible.</p></form>';
    openModal('Modifier la fiche de l’hôtel', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformHotelSave">Enregistrer</button>');
    $('platformHotelSave').addEventListener('click', saveHotelDetails);
    $('platformHotelForm').addEventListener('submit', (event) => { event.preventDefault(); saveHotelDetails(); });
    $('platformHotelForm').dataset.hotelId = hotelId;
  }

  async function saveHotelDetails() {
    const form = $('platformHotelForm');
    if (!form) return;
    const hotelId = form.dataset.hotelId;
    const nom = $('platformHotelName').value.trim();
    const ville = $('platformHotelCity').value.trim();
    const status = $('platformHotelStatus').value;
    if (!nom || nom.length > 120 || ville.length > 80) {
      notify('Vérifie le nom et la ville de l’hôtel.', 'warning');
      return;
    }
    const button = $('platformHotelSave');
    button.disabled = true;
    const { data, error } = await sb.from('hotels').update({nom, ville: ville || null, status})
      .eq('id', hotelId).select('id,nom,ville,status,created_at').single();
    button.disabled = false;
    if (error || !data) {
      notify('Modification non enregistrée : ' + (error?.message || 'réponse vide'), 'danger');
      return;
    }
    closeModal();
    await renderPlatformDashboard();
    notify('Fiche hôtel mise à jour.', 'success');
  }

  function hotelConfigModal(hotelId) {
    const hotel = (availableHotels || []).find((item) => item.id === hotelId);
    if (!hotel) return;
    const row = (platformData.hotelConfigs || []).find((item) => item.hotel_id === hotelId);
    const config = row?.data || {};
    const fields = [
      ['nom','Nom commercial','text'],['raison','Raison sociale','text'],
      ['slogan','Slogan / Activités','text'],['adresse','Adresse','text'],
      ['ville','Ville','text'],['tel','Téléphone(s)','text'],
      ['email','Adresse(s) e-mail','email'],['site','Site web','url'],
      ['nif','NIF / IFU','text'],['rccm','RCCM','text'],
      ['agrement','Agrément','text'],['bcb','Compte bancaire (BCB)','text'],
      ['tva','TVA (%)','number'],['devise','Devise','text'],
      ['seuilRemise','Tarif négociable dès (jours)','number']
    ];
    const body = '<form id="platformHotelConfigForm"><div class="platform-modal-grid">' +
      fields.map(([key,label,type]) => '<div class="form-group"><label for="platformHotelCfg_' + key + '">' + esc(label) + '</label>' +
        '<input id="platformHotelCfg_' + key + '" data-config-key="' + key + '" type="' + type + '" class="form-control" ' +
        (type === 'number' ? 'min="0" step="0.01" ' : '') +
        'value="' + esc(config[key] ?? (key === 'tva' ? 18 : key === 'devise' ? 'FCFA' : key === 'seuilRemise' ? 5 : '')) + '"></div>').join('') +
      '</div><p class="platform-note">Ces informations sont celles utilisées dans les documents et paramètres de cet hôtel. Les changements sont enregistrés dans son espace sans changer l’hôtel actuellement ouvert.</p></form>';
    openModal('Configuration complète · ' + (hotel.nom || 'Hôtel'), body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformHotelConfigSave">Enregistrer la configuration</button>');
    $('platformHotelConfigSave').addEventListener('click', async () => {
      const form = $('platformHotelConfigForm');
      const next = {...config};
      form.querySelectorAll('[data-config-key]').forEach((input) => {
        const key = input.dataset.configKey;
        next[key] = input.type === 'number' ? Number(input.value) : input.value.trim();
      });
      if (!next.nom || !next.raison || !Number.isFinite(next.tva) || next.tva < 0 || next.tva > 100 ||
          !Number.isFinite(next.seuilRemise) || next.seuilRemise < 0) {
        notify('Vérifie le nom commercial, la raison sociale, la TVA et le seuil de remise.', 'warning');
        return;
      }
      if (next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email)) {
        notify('L’adresse e-mail du contact est invalide.', 'warning');
        return;
      }
      const button = $('platformHotelConfigSave');
      button.disabled = true;
      const payload = {
        id: row?.id || hotelId + ':config',
        hotel_id: hotelId,
        name: 'config',
        data: next
      };
      const {error} = await sb.from('app_collections').upsert(payload, {onConflict:'id'});
      button.disabled = false;
      if (error) {
        notify('Configuration non enregistrée : ' + error.message, 'danger');
        return;
      }
      closeModal();
      notify('Configuration de ' + hotel.nom + ' mise à jour.', 'success');
      await renderPlatformDashboard();
    });
  }

  function roleModal(roleId, defaultHotelId) {
    const role = roleId ? platformData.hotelRoles.find((item) => item.id === roleId) : null;
    if (roleId && !role) return;
    const hotelId = role?.hotel_id || defaultHotelId || platformData.hotels[0]?.id || '';
    const baseRole = role?.base_role || 'Gérant';
    const template = platformData.hotelRoles.find((item) => item.hotel_id === hotelId && item.is_system && item.base_role === baseRole);
    const permissions = role?.permissions || template?.permissions || {};
    const hotelOptions = platformData.hotels.map((hotel) => '<option value="' + esc(hotel.id) + '"' +
      (hotel.id === hotelId ? ' selected' : '') + '>' + esc(hotel.nom) + '</option>').join('');
    const baseOptions = HOTEL_BASE_ROLES.map((name) => '<option value="' + esc(name) + '"' +
      (name === baseRole ? ' selected' : '') + '>' + esc(name) + '</option>').join('');
    const permissionHtml = ROLE_PERMISSION_GROUPS.map(([group,items]) =>
      '<section class="platform-permission-group"><h4>' + esc(group) + '</h4><div class="platform-check-grid">' +
      items.map(([key,label]) => '<label class="platform-check"><input type="checkbox" data-role-permission="' + esc(key) + '"' +
        (permissions[key] === true ? ' checked' : '') + '> <span>' + esc(label) + '</span></label>').join('') +
      '</div></section>').join('');
    const body = '<form id="platformRoleForm">' +
      '<div class="platform-modal-grid"><div class="form-group"><label>Hôtel</label><select id="platformRoleHotel" class="form-control"' + (role ? ' disabled' : '') + '>' + hotelOptions + '</select></div>' +
      '<div class="form-group"><label>Profil de départ</label><select id="platformRoleBase" class="form-control"' + (role?.is_system ? ' disabled' : '') + '>' + baseOptions + '</select></div>' +
      '<div class="form-group"><label>Nom du rôle</label><input id="platformRoleName" class="form-control" maxlength="80" required value="' + esc(role?.name || '') + '"' + (role?.is_system ? ' disabled' : '') + '></div>' +
      '<div class="form-group"><label>Description</label><input id="platformRoleDescription" class="form-control" maxlength="500" value="' + esc(role?.description || '') + '"></div></div>' +
      '<div class="platform-permission-head"><strong>Autorisations détaillées</strong><span>Chaque case active une permission côté serveur.</span></div>' +
      '<div id="platformRolePermissionGroups">' + permissionHtml + '</div></form>';
    openModal(role ? (role.is_system ? 'Personnaliser le rôle prédéfini' : 'Modifier le rôle') : 'Créer un rôle personnalisé', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformRoleSave">Enregistrer les permissions</button>');
    const applyTemplate = () => {
      const selectedHotel = $('platformRoleHotel').value;
      const selectedBase = $('platformRoleBase').value;
      const found = platformData.hotelRoles.find((item) => item.hotel_id === selectedHotel && item.is_system && item.base_role === selectedBase);
      $('platformRolePermissionGroups').querySelectorAll('[data-role-permission]').forEach((input) => {
        input.checked = found?.permissions?.[input.dataset.rolePermission] === true;
      });
    };
    if (!role) {
      $('platformRoleHotel').addEventListener('change', applyTemplate);
      $('platformRoleBase').addEventListener('change', applyTemplate);
    }
    $('platformRoleSave').addEventListener('click', async () => {
      const button = $('platformRoleSave');
      const hotel_id = $('platformRoleHotel').value;
      const p_name = $('platformRoleName').value.trim();
      const p_base_role = $('platformRoleBase').value;
      const p_description = $('platformRoleDescription').value.trim();
      if (!hotel_id || p_name.length < 2) { notify('Renseigne le nom et l’hôtel du rôle.','warning'); return; }
      const p_permissions = {};
      $('platformRolePermissionGroups').querySelectorAll('[data-role-permission]').forEach((input) => {
        p_permissions[input.dataset.rolePermission] = input.checked;
      });
      button.disabled = true;
      const { error } = await callServerRPC('save_hotel_role', {
        p_role_id: role?.id || null, p_hotel_id: hotel_id, p_name: role?.is_system ? role.name : p_name,
        p_description, p_base_role: role?.is_system ? role.base_role : p_base_role, p_permissions
      });
      button.disabled = false;
      if (error) { notify('Enregistrement du rôle impossible : ' + error.message,'danger'); return; }
      closeModal();
      notify('Rôle et autorisations enregistrés.','success');
      await renderPlatformDashboard();
    });
  }

  async function deletePlatformRole(roleId) {
    const role = platformData.hotelRoles.find((item) => item.id === roleId);
    if (!role || role.is_system) return;
    if (!confirm('Supprimer le rôle « ' + role.name + ' » ? Cette action est impossible tant qu’il est attribué à un utilisateur.')) return;
    const { error } = await callServerRPC('delete_hotel_role',{p_role_id:roleId});
    if (error) { notify('Suppression impossible : ' + error.message,'danger'); return; }
    notify('Rôle supprimé.','success');
    await renderPlatformDashboard();
  }

  function createUserModal() {
    const selectedHotel = availableHotels.some((hotel) => hotel.id === db.hotelId) ? db.hotelId : availableHotels[0]?.id;
    const hotelOptions = (availableHotels || []).map((hotel) =>
      '<option value="' + esc(hotel.id) + '"' + (hotel.id === selectedHotel ? ' selected' : '') + '>' +
      esc(hotel.nom) + '</option>').join('');
    const roles = platformData.hotelRoles.filter((role) => role.hotel_id === selectedHotel);
    const selectedRole = roles.find((role) => role.base_role === 'Accueil / Réception' && role.is_system) || roles[0];
    const roleOptions = roles.map((role) => '<option value="' + esc(role.id) + '"' +
      (role.id === selectedRole?.id ? ' selected' : '') + '>' + esc(role.name) + ' · ' + esc(role.base_role) + '</option>').join('');
    const body = '<form id="platformCreateUserForm">' +
      '<div class="form-group"><label>Hôtel</label><select id="platformUserHotel" class="form-control" required>' + hotelOptions + '</select></div>' +
      '<div class="form-group"><label>Identifiant de connexion</label><input id="platformUserLogin" class="form-control" required maxlength="254"></div>' +
      '<div class="form-group"><label>Nom complet</label><input id="platformUserName" class="form-control" required maxlength="200"></div>' +
      '<div class="form-group"><label>Mot de passe temporaire (12 caractères minimum)</label><input id="platformUserPassword" type="password" class="form-control" required minlength="12" maxlength="128"></div>' +
      '<div class="form-group"><label>Rôle attribué</label><select id="platformUserRole" class="form-control" required>' + roleOptions + '</select></div></form>';
    openModal('Créer un compte dans un hôtel', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformCreateUserSave">Créer le compte</button>');
    $('platformUserHotel').addEventListener('change', refreshCreateUserRoles);
    $('platformCreateUserSave').addEventListener('click', savePlatformUser);
    $('platformCreateUserForm').addEventListener('submit', (event) => { event.preventDefault(); savePlatformUser(); });
  }

  function refreshCreateUserRoles() {
    const hotelId = $('platformUserHotel')?.value;
    const select = $('platformUserRole');
    if (!select) return;
    const roles = platformData.hotelRoles.filter((role) => role.hotel_id === hotelId);
    select.innerHTML = roles.map((role) => '<option value="' + esc(role.id) + '"' +
      (role.base_role === 'Accueil / Réception' && role.is_system ? ' selected' : '') + '>' +
      esc(role.name) + ' · ' + esc(role.base_role) + '</option>').join('');
  }

  async function savePlatformUser() {
    const form = $('platformCreateUserForm');
    if (!form) return;
    const login = $('platformUserLogin').value.trim();
    const nom = $('platformUserName').value.trim();
    const password = $('platformUserPassword').value;
    const roleId = $('platformUserRole').value;
    const hotel_id = $('platformUserHotel').value;
    const selectedRole = platformData.hotelRoles.find((role) => role.id === roleId && role.hotel_id === hotel_id);
    if (!login || !nom || password.length < 12 || !hotel_id || !selectedRole) {
      notify('Complète les champs et sélectionne un rôle valide pour cet hôtel.', 'warning');
      return;
    }
    const button = $('platformCreateUserSave');
    button.disabled = true;
    const { data, error } = await sb.functions.invoke('create-user', {
      body: {login, nom, password, role:selectedRole.base_role, hotel_id}
    });
    if (error || !data?.ok) {
      button.disabled = false;
      notify('Création impossible : ' + (data?.error || error?.message || 'erreur inconnue'), 'danger');
      return;
    }
    const email = login.includes('@') ? login.toLowerCase() : login.toLowerCase() + '@hotelsoonre.local';
    let createdId = data.userId || data.user?.id || data.profile?.id || data.id;
    if (!createdId) {
      const lookup = await sb.from('profiles').select('id').eq('hotel_id',hotel_id).eq('email',email).maybeSingle();
      createdId = lookup.data?.id;
    }
    if (!createdId) {
      button.disabled = false;
      notify('Compte créé, mais le profil n’a pas pu être retrouvé pour attribuer le rôle choisi. Vérifie la fiche utilisateur.', 'warning');
      await renderPlatformDashboard();
      return;
    }
    const assignment = await callServerRPC('update_profile_role',{
      p_id:createdId,p_nom:nom,p_role_id:selectedRole.id,p_actif:true
    });
    button.disabled = false;
    if (assignment.error) {
      notify('Compte créé, mais attribution du rôle à vérifier : ' + assignment.error.message, 'warning');
      await renderPlatformDashboard();
      return;
    }
    closeModal();
    notify('Compte créé avec son rôle.', 'success');
    await renderPlatformDashboard();
  }

  async function editPlatformUser(userId) {
    const { data: user, error } = await sb.from('profiles')
      .select('id,nom,email,role,actif,hotel_id,custom_role_id').eq('id', userId).single();
    if (error || !user || !canManageProfile(user)) {
      notify('Tu ne peux pas modifier ce compte.', 'warning');
      return;
    }
    const roles = platformData.hotelRoles.filter((role) => role.hotel_id === user.hotel_id);
    const currentRoleId = user.custom_role_id || roles.find((role) => role.is_system && role.base_role === user.role)?.id;
    const roleOptions = roles.map((role) => '<option value="' + esc(role.id) + '"' +
      (role.id === currentRoleId ? ' selected' : '') + '>' + esc(role.name) + ' · ' + esc(role.base_role) + '</option>').join('');
    const body = '<form id="platformEditUserForm">' +
      '<div class="form-group"><label>Nom complet</label><input id="platformEditUserName" class="form-control" maxlength="200" required value="' + esc(user.nom) + '"></div>' +
      '<div class="form-group"><label>Rôle attribué</label><select id="platformEditUserRoleId" class="form-control" required>' + roleOptions + '</select></div>' +
      '<label><input id="platformEditUserActive" type="checkbox"' + (user.actif ? ' checked' : '') + '> Compte actif</label>' +
      '<p class="platform-muted">Hôtel : ' + esc((availableHotels || []).find((h) => h.id === user.hotel_id)?.nom || '—') + '</p></form>';
    openModal('Modifier un compte', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformEditUserSave">Enregistrer</button>');
    $('platformEditUserSave').addEventListener('click', async () => {
      const button = $('platformEditUserSave');
      button.disabled = true;
      const { error: saveError } = await callServerRPC('update_profile_role', {
        p_id: user.id,
        p_nom: $('platformEditUserName').value.trim(),
        p_role_id: $('platformEditUserRoleId').value,
        p_actif: $('platformEditUserActive').checked
      });
      button.disabled = false;
      if (saveError) {
        notify('Modification impossible : ' + saveError.message, 'danger');
        return;
      }
      closeModal();
      notify('Compte et rôle mis à jour.', 'success');
      await renderPlatformDashboard();
    });
  }

  async function resetPlatformUser(userId) {
    const { data: user, error } = await sb.from('profiles')
      .select('id,nom,role,email').eq('id', userId).single();
    if (error || !user || !canManageProfile(user)) {
      notify('Tu ne peux pas réinitialiser ce compte.', 'warning');
      return;
    }
    const body = '<form id="platformResetPasswordForm">' +
      '<p>Définis un nouveau mot de passe pour <strong>' + esc(user.nom) + '</strong>.</p>' +
      '<div class="form-group"><label>Nouveau mot de passe (12 caractères minimum)</label>' +
      '<input id="platformResetPassword" type="password" class="form-control" minlength="12" maxlength="128" required autocomplete="new-password"></div>' +
      '</form>';
    openModal('Réinitialiser le mot de passe', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformResetPasswordSave">Enregistrer</button>');
    $('platformResetPasswordSave').addEventListener('click', async () => {
      const password = $('platformResetPassword').value;
      if (password.length < 12 || password.length > 128) {
        notify('Le mot de passe doit contenir entre 12 et 128 caractères.', 'warning');
        return;
      }
      const button = $('platformResetPasswordSave');
      button.disabled = true;
      const { data, error: resetError } = await sb.functions.invoke('reset-password', {
        body: { userId: user.id, newPassword: password }
      });
      button.disabled = false;
      if (resetError || !data?.ok) {
        notify('Réinitialisation impossible : ' + (data?.error || resetError?.message || 'erreur inconnue'), 'danger');
        return;
      }
      closeModal();
      notify('Mot de passe réinitialisé.', 'success');
      await renderPlatformDashboard();
    });
  }

  function limitOverrideModal(hotelId, resourceKey) {
    if (!['rooms','users','buildings'].includes(resourceKey)) return;
    const hotel = (platformData.hotels || []).find((item) => item.id === hotelId);
    const existing = (platformData.limitOverrides || []).find((item) => item.hotel_id === hotelId && item.resource_key === resourceKey);
    const active = existing?.active && (!existing.expires_at || new Date(existing.expires_at) > new Date());
    const usage = (platformData.usage || []).find((item) => item.hotel_id === hotelId) || {};
    const resourceLabels = {rooms:'Chambres',users:'Comptes utilisateurs actifs',buildings:'Bâtiments actifs'};
    const used = Number(resourceKey === 'rooms' ? usage.rooms_count || 0 : resourceKey === 'users' ? usage.active_users_count || 0 : usage.buildings_count || 0);
    const currentLimit = resourceKey === 'rooms' ? usage.room_limit : resourceKey === 'users' ? usage.user_limit : usage.building_limit;
    const body = '<form id="platformLimitOverrideForm">' +
      '<p class="platform-muted">Hôtel : <strong>' + esc(hotel?.nom || '—') + '</strong></p>' +
      '<p>Ressource : <strong>' + resourceLabels[resourceKey] + '</strong> · Utilisation : <strong>' + used + '</strong> · Limite actuelle : <strong>' + esc(currentLimit == null ? 'Non définie / illimitée' : currentLimit) + '</strong></p>' +
      '<div class="form-group"><label>Nouvelle limite exceptionnelle</label><input id="platformLimitValue" type="number" min="0" step="1" class="form-control" value="' + esc(active && existing.limit_value != null ? existing.limit_value : '') + '" placeholder="Vide = sans limite pendant l’exception"></div>' +
      '<div class="form-group"><label>Motif obligatoire (5 à 500 caractères)</label><textarea id="platformLimitReason" class="form-control" rows="3" minlength="5" maxlength="500" required>' + esc(existing?.reason || '') + '</textarea></div>' +
      '<div class="form-group"><label>Date de fin (facultative)</label><input id="platformLimitExpiry" type="datetime-local" class="form-control" value="' + esc(existing?.expires_at ? new Date(existing.expires_at).toISOString().slice(0,16) : '') + '"></div>' +
      '<p class="platform-note">Cette exception remplace temporairement la limite de la formule. Une valeur vide signifie illimité. Chaque modification est inscrite dans le journal global.</p></form>';
    openModal('Exception de quota · ' + resourceLabels[resourceKey], body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button>' +
      (active ? '<button class="btn btn-ghost" id="platformLimitClear">Retirer l’exception</button>' : '') +
      '<button class="btn btn-primary" id="platformLimitSave">Enregistrer l’exception</button>');
    if (active) $('platformLimitClear').addEventListener('click', () => clearLimitOverride(hotelId, resourceKey));
    $('platformLimitSave').addEventListener('click', async () => {
      const rawLimit = $('platformLimitValue').value.trim();
      const limitValue = rawLimit === '' ? null : Number(rawLimit);
      const reason = $('platformLimitReason').value.trim();
      const expiryValue = $('platformLimitExpiry').value;
      if (reason.length < 5 || reason.length > 500 ||
          (rawLimit !== '' && (!Number.isInteger(limitValue) || limitValue < 0)) ||
          (expiryValue && !Number.isFinite(new Date(expiryValue).getTime()))) {
        notify('Vérifie la limite, le motif et la date de fin.', 'warning'); return;
      }
      const payload = {
        hotel_id: hotelId, resource_key: resourceKey, limit_value: limitValue, reason,
        starts_at: active ? existing.starts_at : new Date().toISOString(),
        expires_at: expiryValue ? new Date(expiryValue).toISOString() : null,
        active: true, created_by: existing?.created_by || db.currentUser?.id || null,
        updated_by: db.currentUser?.id || null, updated_at: new Date().toISOString()
      };
      const button = $('platformLimitSave'); button.disabled = true;
      const { error } = await sb.from('saas_limit_overrides').upsert(payload, {onConflict:'hotel_id,resource_key'});
      button.disabled = false;
      if (error) { notify('Exception non enregistrée : ' + error.message, 'danger'); return; }
      closeModal(); notify('Exception de quota enregistrée et journalisée.', 'success');
      await renderPlatformDashboard();
    });
  }

  async function clearLimitOverride(hotelId, resourceKey) {
    if (!confirm('Retirer cette exception et rétablir la limite de la formule ?')) return;
    const { error } = await sb.from('saas_limit_overrides').delete().eq('hotel_id', hotelId).eq('resource_key', resourceKey);
    if (error) { notify('Retrait impossible : ' + error.message, 'danger'); return; }
    closeModal(); notify('Exception retirée. La limite de la formule reprend effet.', 'success');
    await renderPlatformDashboard();
  }

  function planModal(planId) {
    const plan = (platformData.plans || []).find((item) => item.id === planId) || null;
    const body = '<form id="platformPlanForm">' +
      '<div class="platform-modal-grid">' +
      '<div class="form-group"><label>Code unique</label><input id="platformPlanCode" class="form-control" required maxlength="40" value="' + esc(plan?.code || '') + '"></div>' +
      '<div class="form-group"><label>Nom de la formule</label><input id="platformPlanName" class="form-control" required maxlength="100" value="' + esc(plan?.name || '') + '"></div>' +
      '<div class="form-group"><label>Prix (facultatif pendant la préparation)</label><input id="platformPlanPrice" type="number" min="0" step="1" class="form-control" value="' + esc(plan?.features?.commercial_status === 'draft' ? '' : (plan?.price ?? '')) + '" placeholder="À définir"></div>' +
      '<div class="form-group"><label>Devise</label><select id="platformPlanCurrency" class="form-control"><option value="XOF">FCFA (XOF)</option><option value="EUR">EUR</option><option value="USD">USD</option></select></div>' +
      '<div class="form-group"><label>Facturation</label><select id="platformPlanInterval" class="form-control"><option value="monthly">Mensuelle</option><option value="yearly">Annuelle</option></select></div>' +
      '<div class="form-group"><label>Nombre maximum de chambres</label><input id="platformPlanRooms" type="number" min="0" class="form-control" value="' + esc(plan?.max_rooms ?? '') + '" placeholder="Illimité si vide"></div>' +
      '<div class="form-group"><label>Nombre maximum d’utilisateurs</label><input id="platformPlanUsers" type="number" min="0" class="form-control" value="' + esc(plan?.max_users ?? '') + '" placeholder="Illimité si vide"></div>' +
      '<div class="form-group"><label>Nombre maximum de bâtiments</label><input id="platformPlanBuildings" type="number" min="0" class="form-control" value="' + esc(plan?.max_buildings ?? '') + '" placeholder="Illimité si vide"></div>' +
      '</div><div class="form-group"><label>Description</label><textarea id="platformPlanDescription" class="form-control" rows="2">' + esc(plan?.description || '') + '</textarea></div>' +
      '<div class="form-group"><label>Options (JSON)</label><textarea id="platformPlanFeatures" class="form-control" rows="3">' + esc(JSON.stringify(plan?.features || {}, null, 2)) + '</textarea></div>' +
      '<div class="platform-note">Une limite vide reste non définie pendant la préparation. Elle ne sera pas appliquée automatiquement à un hôtel.</div>' +
      '<label><input id="platformPlanDraft" type="checkbox"' + (!plan || plan?.features?.commercial_status === 'draft' ? ' checked' : '') + '> Brouillon : prix et limites encore à définir (non commercialisé)</label><br>' +
      '<label><input id="platformPlanActive" type="checkbox"' + (plan && plan.features?.commercial_status !== 'draft' && plan.active ? ' checked' : '') + (!plan || plan?.features?.commercial_status === 'draft' ? ' disabled' : '') + '> Formule active</label></form>';
    openModal(plan ? 'Modifier une formule SaaS' : 'Créer une formule SaaS', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformPlanSave">Enregistrer</button>');
    $('platformPlanCurrency').value = plan?.currency || 'XOF';
    $('platformPlanInterval').value = plan?.billing_interval || 'monthly';
    const syncDraftFields = () => {
      const draft = $('platformPlanDraft').checked;
      $('platformPlanPrice').disabled = draft;
      $('platformPlanActive').disabled = draft;
      if (draft) $('platformPlanActive').checked = false;
    };
    $('platformPlanDraft').addEventListener('change', syncDraftFields);
    syncDraftFields();
    $('platformPlanSave').addEventListener('click', savePlan);
    $('platformPlanForm').dataset.planId = plan?.id || '';
  }

  async function savePlan() {
    const form = $('platformPlanForm');
    if (!form) return;
    let features;
    try { features = JSON.parse($('platformPlanFeatures').value || '{}'); }
    catch (_) { notify('Le champ Options doit contenir un JSON valide.', 'warning'); return; }
    const payload = {
      code: $('platformPlanCode').value.trim().toLowerCase(),
      name: $('platformPlanName').value.trim(),
      description: $('platformPlanDescription').value.trim(),
      price: $('platformPlanDraft').checked ? 0 : Number($('platformPlanPrice').value),
      currency: $('platformPlanCurrency').value,
      billing_interval: $('platformPlanInterval').value,
      max_rooms: $('platformPlanRooms').value === '' ? null : Number($('platformPlanRooms').value),
      max_users: $('platformPlanUsers').value === '' ? null : Number($('platformPlanUsers').value),
      max_buildings: $('platformPlanBuildings').value === '' ? null : Number($('platformPlanBuildings').value),
      features: {...features, commercial_status: $('platformPlanDraft').checked ? 'draft' : 'published'},
      active: $('platformPlanDraft').checked ? false : $('platformPlanActive').checked,
      updated_by: db.currentUser?.id || null
    };
    const draft = $('platformPlanDraft').checked;
    if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(payload.code) || !payload.name ||
        (!draft && ($('platformPlanPrice').value === '' || !Number.isFinite(payload.price) || payload.price < 0)) ||
        !features || typeof features !== 'object' || Array.isArray(features)) {
      notify('Vérifie le code, le nom, le prix (hors brouillon) et les options JSON.', 'warning');
      return;
    }
    for (const key of ['max_rooms','max_users','max_buildings']) {
      if (payload[key] !== null && (!Number.isInteger(payload[key]) || payload[key] < 0)) {
        notify('Les limites doivent être des nombres entiers positifs ou rester vides.', 'warning');
        return;
      }
    }
    const id = form.dataset.planId;
    if (id) payload.id = id;
    const button = $('platformPlanSave');
    button.disabled = true;
    const { error } = await sb.from('saas_plans').upsert(payload).select().single();
    button.disabled = false;
    if (error) { notify('Formule non enregistrée : ' + error.message, 'danger'); return; }
    closeModal();
    notify('Formule SaaS enregistrée.', 'success');
    await renderPlatformDashboard();
  }

  async function deletePlan(planId) {
    const plan = (platformData.plans || []).find((item) => item.id === planId);
    if (!plan || !confirm('Désactiver ou supprimer la formule « ' + plan.name + ' » ? Les abonnements liés conserveront leur hôtel mais perdront leur formule.')) return;
    const linked = (platformData.subscriptions || []).filter((item) => item.plan_id === planId);
    if (linked.length) {
      const { error } = await sb.from('saas_plans').update({active:false,updated_by:db.currentUser?.id || null}).eq('id', planId);
      if (error) { notify('Désactivation impossible : ' + error.message, 'danger'); return; }
      notify('Formule désactivée : elle reste conservée dans l’historique des abonnements.', 'success');
    } else {
      const { error } = await sb.from('saas_plans').delete().eq('id', planId);
      if (error) { notify('Suppression impossible : ' + error.message, 'danger'); return; }
      notify('Formule supprimée.', 'success');
    }
    await renderPlatformDashboard();
  }

  function paymentModal(paymentId, defaults) {
    const record = (platformData.paymentRecords || []).find((item) => item.id === paymentId) || null;
    const values = record || defaults || {};
    const hotelOptions = (platformData.hotels || []).map((hotel) =>
      '<option value="' + esc(hotel.id) + '"' + (hotel.id === values?.hotel_id ? ' selected' : '') + '>' + esc(hotel.nom) + '</option>'
    ).join('');
    const subOptions = ['<option value="">Aucun abonnement associé</option>'].concat(
      (platformData.subscriptions || []).map((sub) => {
        const hotel = (platformData.hotels || []).find((item) => item.id === sub.hotel_id);
        return '<option value="' + esc(sub.id) + '"' + (sub.id === values?.subscription_id ? ' selected' : '') + '>' + esc(hotel?.nom || 'Hôtel') + ' · ' + esc(sub.status) + '</option>';
      })
    ).join('');
    const labels = {pending:'En attente',paid:'Payé',failed:'Échec',refunded:'Remboursé',void:'Annulé'};
    const methods = {manual:'Saisie manuelle',cash:'Espèces',bank_transfer:'Virement',mobile_money:'Mobile money',card:'Carte (saisie)',other:'Autre'};
    const body = '<form id="platformPaymentForm">' +
      '<div class="form-group"><label>Hôtel</label><select id="platformPaymentHotel" class="form-control" required>' + hotelOptions + '</select></div>' +
      '<div class="form-group"><label>Abonnement associé</label><select id="platformPaymentSubscription" class="form-control">' + subOptions + '</select></div>' +
      '<div class="platform-modal-grid"><div class="form-group"><label>Montant</label><input id="platformPaymentAmount" type="number" min="0.01" step="0.01" class="form-control" required value="' + esc(values?.amount ?? '') + '"></div>' +
      '<div class="form-group"><label>Devise</label><select id="platformPaymentCurrency" class="form-control"><option value="XOF">FCFA (XOF)</option><option value="EUR">EUR</option><option value="USD">USD</option></select></div>' +
      '<div class="form-group"><label>Statut</label><select id="platformPaymentStatus" class="form-control">' + Object.keys(labels).map((key) => '<option value="' + key + '"' + (key === (values?.status || 'pending') ? ' selected' : '') + '>' + labels[key] + '</option>').join('') + '</select></div>' +
      '<div class="form-group"><label>Mode déclaré</label><select id="platformPaymentMethod" class="form-control">' + Object.keys(methods).map((key) => '<option value="' + key + '"' + (key === (values?.payment_method || 'manual') ? ' selected' : '') + '>' + methods[key] + '</option>').join('') + '</select></div>' +
      '<div class="form-group"><label>Échéance</label><input id="platformPaymentDue" type="date" class="form-control" value="' + esc(values?.due_at || '') + '"></div>' +
      '<div class="form-group"><label>Date du règlement confirmé</label><input id="platformPaymentPaidAt" type="date" class="form-control" value="' + esc(values?.paid_at ? values.paid_at.slice(0,10) : '') + '"></div></div>' +
      '<div class="form-group"><label>Référence / reçu</label><input id="platformPaymentReference" maxlength="160" class="form-control" value="' + esc(values?.reference || '') + '"></div>' +
      '<div class="form-group"><label>Notes administratives</label><textarea id="platformPaymentNotes" class="form-control" rows="3">' + esc(values?.notes || '') + '</textarea></div></form>';
    openModal(record ? 'Modifier un paiement' : 'Enregistrer un paiement confirmé', body, '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformPaymentSave">Enregistrer</button>');
    $('platformPaymentHotel').value = values?.hotel_id || '';
    $('platformPaymentSubscription').value = values?.subscription_id || '';
    $('platformPaymentCurrency').value = values?.currency || 'XOF';
    $('platformPaymentSave').addEventListener('click', async () => {
      const amount = Number($('platformPaymentAmount').value);
      const status = $('platformPaymentStatus').value;
      const paidDate = $('platformPaymentPaidAt').value;
      if (!$('platformPaymentHotel').value || !Number.isFinite(amount) || amount <= 0) { notify('Choisis un hôtel et un montant strictement positif.', 'warning'); return; }
      if (status === 'paid' && !paidDate) { notify('Indique la date du règlement avant de le marquer comme payé.', 'warning'); return; }
      const payload = {hotel_id:$('platformPaymentHotel').value,subscription_id:$('platformPaymentSubscription').value || null,amount,currency:$('platformPaymentCurrency').value,status,payment_method:$('platformPaymentMethod').value,reference:$('platformPaymentReference').value.trim(),due_at:$('platformPaymentDue').value || null,paid_at:status === 'paid' ? new Date(paidDate + 'T12:00:00Z').toISOString() : null,notes:$('platformPaymentNotes').value.trim(),updated_at:new Date().toISOString(),updated_by:db.currentUser?.id || null};
      if (record) payload.id = record.id; else payload.created_by = db.currentUser?.id || null;
      const button = $('platformPaymentSave'); button.disabled = true;
      const {error} = await sb.from('saas_payment_records').upsert(payload);
      button.disabled = false;
      if (error) { notify('Enregistrement impossible : ' + error.message, 'danger'); return; }
      closeModal(); notify('Historique de paiement mis à jour.', 'success'); await renderPlatformDashboard();
    });
  }

  function subscriptionModal(hotelId) {
    const hotel = (availableHotels || []).find((item) => item.id === hotelId);
    const sub = (platformData.subscriptions || []).find((item) => item.hotel_id === hotelId) || null;
    const options = ['<option value="">Aucune formule</option>'].concat(
      (platformData.plans || []).map((plan) => '<option value="' + esc(plan.id) + '"' +
        (plan.id === sub?.plan_id ? ' selected' : '') + '>' + esc(plan.name) + ' — ' +
        esc(money(plan.price, plan.currency)) + '</option>')
    ).join('');
    const statuses = ['trial','active','past_due','suspended','cancelled','expired'];
    const body = '<form id="platformSubscriptionForm">' +
      '<p class="platform-muted">Établissement : ' + esc(hotel?.nom || '—') + '</p>' +
      '<div class="form-group"><label>Formule</label><select id="platformSubscriptionPlan" class="form-control">' + options + '</select></div>' +
      '<div class="form-group"><label>Statut</label><select id="platformSubscriptionStatus" class="form-control">' +
      statuses.map((status) => '<option value="' + status + '"' + (status === (sub?.status || 'trial') ? ' selected' : '') + '>' + esc(statusLabel(status)) + '</option>').join('') +
      '</select></div>' +
      '<div class="platform-modal-grid"><div class="form-group"><label>Fin de l’essai</label><input id="platformTrialEnd" type="date" class="form-control" value="' + esc(sub?.trial_ends_at ? sub.trial_ends_at.slice(0,10) : '') + '"></div>' +
      '<div class="form-group"><label>Fin de période</label><input id="platformPeriodEnd" type="date" class="form-control" value="' + esc(sub?.current_period_end ? sub.current_period_end.slice(0,10) : '') + '"></div></div>' +
      '<div class="form-group"><label>Notes administratives</label><textarea id="platformSubscriptionNotes" class="form-control" rows="3">' + esc(sub?.notes || '') + '</textarea></div></form>';
    const selectedPlan = (platformData.plans || []).find((plan) => plan.id === sub?.plan_id);
    openModal('Gérer l’abonnement', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button>' +
      (sub ? '<button class="btn btn-ghost" id="platformSubscriptionPayment">Enregistrer un paiement</button>' : '') +
      '<button class="btn btn-primary" id="platformSubscriptionSave">Enregistrer</button>');
    if (sub) $('platformSubscriptionPayment').addEventListener('click', () => {
      closeModal();
      paymentModal(null, {hotel_id:hotelId,subscription_id:sub.id,amount:selectedPlan?.price ?? '',currency:selectedPlan?.currency || 'XOF',due_at:sub.current_period_end ? sub.current_period_end.slice(0,10) : ''});
    });
    $('platformSubscriptionSave').addEventListener('click', async () => {
      const payload = {
        hotel_id: hotelId,
        plan_id: $('platformSubscriptionPlan').value || null,
        status: $('platformSubscriptionStatus').value,
        trial_ends_at: endOfDayIso($('platformTrialEnd').value),
        current_period_end: endOfDayIso($('platformPeriodEnd').value),
        notes: $('platformSubscriptionNotes').value.trim(),
        updated_at: new Date().toISOString(),
        updated_by: db.currentUser?.id || null
      };
      if (sub) { payload.id = sub.id; payload.started_at = sub.started_at; }
      const button = $('platformSubscriptionSave');
      button.disabled = true;
      const { error } = await sb.from('hotel_subscriptions').upsert(payload, {onConflict:'hotel_id'});
      button.disabled = false;
      if (error) { notify('Abonnement non enregistré : ' + error.message, 'danger'); return; }
      closeModal();
      notify('Abonnement mis à jour.', 'success');
      await renderPlatformDashboard();
    });
  }

  function modulesModal(hotelId) {
    const hotel = (availableHotels || []).find((item) => item.id === hotelId);
    const current = (platformData.modules || []).filter((row) => row.hotel_id === hotelId);
    const enabled = {};
    current.forEach((row) => { enabled[row.module_key] = row.enabled; });
    const body = '<p class="platform-muted">Choisis les modules disponibles pour ' + esc(hotel?.nom || 'cet hôtel') + '.</p>' +
      '<form id="platformModulesForm"><div class="platform-check-grid">' +
      MODULES.map(([key,label]) => '<label class="platform-check"><input type="checkbox" name="module" value="' + esc(key) + '"' +
        (Object.prototype.hasOwnProperty.call(enabled,key) ? (enabled[key] ? ' checked' : '') : ' checked') +
        '> ' + esc(label) + '</label>').join('') +
      '</div></form><p class="platform-note">Les modules décochés seront masqués et bloqués pour les comptes de l’hôtel. Le Super Administrateur conserve l’accès de contrôle.</p>';
    openModal('Modules de l’hôtel', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformModulesSave">Enregistrer les modules</button>');
    $('platformModulesSave').addEventListener('click', async () => {
      const checked = new Set(Array.from(document.querySelectorAll('#platformModulesForm input[name="module"]:checked')).map((el) => el.value));
      const rows = MODULES.map(([key]) => ({
        hotel_id: hotelId, module_key: key, enabled: checked.has(key), settings: {}, updated_by: db.currentUser?.id || null
      }));
      const button = $('platformModulesSave');
      button.disabled = true;
      const { error } = await sb.from('hotel_modules').upsert(rows, {onConflict:'hotel_id,module_key'});
      button.disabled = false;
      if (error) { notify('Modules non enregistrés : ' + error.message, 'danger'); return; }
      closeModal();
      notify('Modules de l’hôtel mis à jour.', 'success');
      if (db.hotelId === hotelId) await loadHotelModuleFlags();
      await renderPlatformDashboard();
    });
  }

  function settingModal(key) {
    const setting = (platformData.settings || []).find((item) => item.key === key) || null;
    const body = '<form id="platformSettingForm">' +
      '<div class="form-group"><label>Clé</label><input id="platformSettingKey" class="form-control" required maxlength="100" value="' + esc(setting?.key || '') + '"' + (setting ? ' readonly' : '') + '></div>' +
      '<div class="form-group"><label>Description</label><input id="platformSettingDescription" class="form-control" maxlength="250" value="' + esc(setting?.description || '') + '"></div>' +
      '<div class="form-group"><label>Valeur (JSON valide)</label><textarea id="platformSettingValue" class="form-control" rows="5">' + esc(JSON.stringify(setting?.value ?? null, null, 2)) + '</textarea></div></form>';
    openModal(setting ? 'Modifier un paramètre' : 'Ajouter un paramètre', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformSettingSave">Enregistrer</button>');
    $('platformSettingSave').addEventListener('click', async () => {
      let value;
      try { value = JSON.parse($('platformSettingValue').value); }
      catch (_) { notify('La valeur doit être un JSON valide.', 'warning'); return; }
      const payload = {
        key: $('platformSettingKey').value.trim(),
        description: $('platformSettingDescription').value.trim(),
        value,
        updated_by: db.currentUser?.id || null
      };
      if (!payload.key) { notify('La clé est obligatoire.', 'warning'); return; }
      const button = $('platformSettingSave');
      button.disabled = true;
      const { error } = await sb.from('platform_settings').upsert(payload);
      button.disabled = false;
      if (error) { notify('Paramètre non enregistré : ' + error.message, 'danger'); return; }
      closeModal();
      notify('Paramètre enregistré.', 'success');
      await renderPlatformDashboard();
    });
  }

  async function deleteSetting(key) {
    if (!confirm('Supprimer le paramètre « ' + key + ' » ?')) return;
    const { error } = await sb.from('platform_settings').delete().eq('key', key);
    if (error) { notify('Suppression impossible : ' + error.message, 'danger'); return; }
    notify('Paramètre supprimé.', 'success');
    await renderPlatformDashboard();
  }

  function auditEventModal(eventId) {
    const event = (platformData.audit || []).find((item) => String(item.id) === String(eventId));
    if (!event) { notify('Cet événement n’est plus disponible dans le journal chargé.', 'warning'); return; }
    const hotel = (platformData.hotels || []).find((item) => item.id === event.hotel_id);
    const actor = (platformData.profiles || []).find((item) => item.id === event.actor);
    const before = event.before_row == null ? 'Aucune donnée précédente.' : JSON.stringify(event.before_row, null, 2);
    const after = event.after_row == null ? 'Aucune donnée après opération.' : JSON.stringify(event.after_row, null, 2);
    const body = '<div class="platform-audit-meta"><p><strong>Date :</strong> ' + esc(dateLabel(event.event_at)) + '</p>' +
      '<p><strong>Acteur :</strong> ' + esc(actor?.nom || 'Système') + '</p>' +
      '<p><strong>Portée :</strong> ' + esc(hotel?.nom || 'Plateforme') + '</p>' +
      '<p><strong>Opération :</strong> ' + esc(event.operation) + ' · <strong>Table :</strong> ' + esc(event.table_name) + '</p>' +
      '<p><strong>Identifiant :</strong> ' + esc(event.entity_id || '—') + '</p></div>' +
      '<div class="platform-audit-diff"><section><h4>Avant</h4><pre class="platform-audit-json">' + esc(before) + '</pre></section>' +
      '<section><h4>Après</h4><pre class="platform-audit-json">' + esc(after) + '</pre></section></div>';
    openModal('Détail de l’événement #' + esc(event.id), body, '<button class="btn btn-primary" onclick="closeModal()">Fermer</button>');
  }

  let platformData = {hotels:[],profiles:[],plans:[],subscriptions:[],paymentRecords:[],modules:[],settings:[],audit:[],hotelConfigs:[],hotelRoles:[],usage:[],limitOverrides:[]};

  function buildPlatformHtml(data) {
    const hotelById = Object.fromEntries(data.hotels.map((hotel) => [hotel.id, hotel]));
    const planById = Object.fromEntries(data.plans.map((plan) => [plan.id, plan]));
    const activeHotels = data.hotels.filter((hotel) => hotel.status === 'active').length;
    const suspendedHotels = data.hotels.filter((hotel) => hotel.status === 'suspended').length;
    const activeUsers = data.profiles.filter((user) => user.actif).length;
    const activeSubs = data.subscriptions.filter((sub) => effectiveSubscriptionStatus(sub) === 'active').length;
    const mrr = data.subscriptions.reduce((sum, sub) => {
      if (effectiveSubscriptionStatus(sub) !== 'active') return sum;
      const plan = planById[sub.plan_id];
      if (!plan || plan.features?.commercial_status === 'draft' || plan.currency !== 'XOF') return sum;
      return sum + Number(plan.price || 0) / (plan.billing_interval === 'yearly' ? 12 : 1);
    }, 0);

    const hotelCards = data.hotels.map((hotel) =>
      '<article class="platform-hotel"><div><div class="platform-eyebrow">ÉTABLISSEMENT</div><h3>' + esc(hotel.nom) + '</h3>' +
      '<div class="platform-muted">' + esc(hotel.ville || 'Ville non renseignée') + '</div>' +
      '<div class="platform-muted">Créé le ' + dateLabel(hotel.created_at) + '</div></div>' +
      '<div><span class="badge ' + statusClass(hotel.status) + '">' + esc(statusLabel(hotel.status)) + '</span></div>' +
      '<div class="platform-actions">' +
      '<button class="btn btn-primary btn-sm" data-action="hotel-open" data-id="' + esc(hotel.id) + '">Ouvrir l’espace</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="hotel-config" data-id="' + esc(hotel.id) + '">Configuration complète</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="hotel-edit" data-id="' + esc(hotel.id) + '">Fiche rapide</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="hotel-modules" data-id="' + esc(hotel.id) + '">Modules</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="hotel-subscription" data-id="' + esc(hotel.id) + '">Abonnement</button>' +
      '</div></article>'
    ).join('') || '<p class="platform-note">Aucun hôtel accessible.</p>';

    const usageByHotel = Object.fromEntries((data.usage || []).map((item) => [item.hotel_id, item]));
    const activeOverrides = data.limitOverrides || [];
    const quotaLabel = (used, limit, hasOverride) => {
      if (limit == null) return hasOverride ? 'Illimité · exception active' : 'Non défini';
      const ratio = limit > 0 ? used / limit : (used > 0 ? 1 : 0);
      if (ratio >= 1) return 'Limite atteinte';
      if (ratio >= 0.8) return 'Proche de la limite';
      return 'Dans la limite';
    };
    const usageRows = data.hotels.map((hotel) => {
      const usage = usageByHotel[hotel.id] || {};
      const roomState = quotaLabel(Number(usage.rooms_count || 0), usage.room_limit, usage.room_override);
      const userState = quotaLabel(Number(usage.active_users_count || 0), usage.user_limit, usage.user_override);
      const buildingState = quotaLabel(Number(usage.buildings_count || 0), usage.building_limit, usage.building_override);
      const warning = [roomState,userState,buildingState].includes('Limite atteinte')
        ? 'Limite atteinte' : [roomState,userState,buildingState].includes('Proche de la limite')
          ? 'Surveillance' : 'Normal';
      return '<tr><td><strong>' + esc(hotel.nom) + '</strong><div class="platform-muted">' + esc(hotel.status) + '</div></td>' +
        '<td><strong>' + Number(usage.rooms_count || 0) + '</strong> / ' + esc(usage.room_limit == null ? (usage.room_override ? '∞' : '—') : usage.room_limit) +
        '<div class="platform-muted">' + esc(roomState) + '</div></td>' +
        '<td><strong>' + Number(usage.active_users_count || 0) + '</strong> / ' + esc(usage.user_limit == null ? (usage.user_override ? '∞' : '—') : usage.user_limit) +
        '<div class="platform-muted">' + esc(userState) + '</div></td>' +
        '<td><strong>' + Number(usage.buildings_count || 0) + '</strong> / ' + esc(usage.building_limit == null ? (usage.building_override ? '∞' : '—') : usage.building_limit) +
        '<div class="platform-muted">' + esc(buildingState) + '</div></td>' +
        '<td><span class="badge ' + (warning === 'Limite atteinte' ? 'badge-danger' : warning === 'Surveillance' ? 'badge-warning' : 'badge-success') + '">' + warning + '</span></td>' +
        '<td><div class="platform-actions">' +
        '<button class="btn btn-ghost btn-sm" data-action="limit-override" data-hotel-id="' + esc(hotel.id) + '" data-resource="rooms">Exception chambres</button>' +
        '<button class="btn btn-ghost btn-sm" data-action="limit-override" data-hotel-id="' + esc(hotel.id) + '" data-resource="users">Exception comptes</button>' +
        '<button class="btn btn-ghost btn-sm" data-action="limit-override" data-hotel-id="' + esc(hotel.id) + '" data-resource="buildings">Exception bâtiments</button>' +
        '</div></td></tr>';
    }).join('') || '<tr><td colspan="6">Aucun hôtel à mesurer.</td></tr>';

    const userRows = data.profiles.map((user) => {
      const hotel = hotelById[user.hotel_id];
      const actions = canManageProfile(user)
        ? '<button class="btn btn-ghost btn-sm" data-action="user-edit" data-id="' + esc(user.id) + '">Modifier</button> ' +
          '<button class="btn btn-ghost btn-sm" data-action="user-reset" data-id="' + esc(user.id) + '">Réinitialiser le mot de passe</button>'
        : '<span class="platform-muted">—</span>';
      return '<tr><td><strong>' + esc(user.nom) + '</strong><div class="platform-muted">' + esc((user.email || '').replace('@hotelsoonre.local','')) + '</div></td>' +
        '<td>' + esc(hotel?.nom || '—') + '</td><td>' + esc(user.role) + '</td>' +
        '<td><span class="badge ' + (user.actif ? 'badge-success' : 'badge-neutral') + '">' + (user.actif ? 'Actif' : 'Inactif') + '</span></td>' +
        '<td>' + actions + '</td></tr>';
    }).join('') || '<tr><td colspan="5">Aucun compte trouvé.</td></tr>';

    const roleRows = (data.hotelRoles || []).map((role) => {
      const hotel = hotelById[role.hotel_id];
      const count = data.profiles.filter((user) => user.custom_role_id === role.id).length;
      return '<tr><td><strong>' + esc(role.name) + '</strong><div class="platform-muted">' + esc(role.description || '') + '</div></td>' +
        '<td>' + esc(hotel?.nom || '—') + '</td><td>' + esc(role.base_role) + '</td><td>' + count + '</td>' +
        '<td><span class="badge ' + (role.is_system ? 'badge-info' : 'badge-neutral') + '">' + (role.is_system ? 'Prédéfini' : 'Personnalisé') + '</span></td>' +
        '<td><button class="btn btn-ghost btn-sm" data-action="role-edit" data-id="' + esc(role.id) + '">Configurer</button> ' +
        (role.is_system ? '' : '<button class="btn btn-ghost btn-sm" data-action="role-delete" data-id="' + esc(role.id) + '">Supprimer</button>') + '</td></tr>';
    }).join('') || '<tr><td colspan="6">Aucun rôle disponible.</td></tr>';

    const planCards = data.plans.map((plan) =>
      '<article class="platform-plan"><div><div class="platform-eyebrow">FORMULE SAAS</div><h3>' + esc(plan.name) + '</h3>' +
      '<div class="platform-muted">' + esc(plan.code) + ' · ' + (plan.billing_interval === 'yearly' ? 'Annuel' : 'Mensuel') + '</div></div>' +
      '<strong>' + esc(plan.features?.commercial_status === 'draft' ? 'Prix à définir' : money(plan.price, plan.currency)) + '</strong>' +
      '<div class="platform-muted">' + esc(plan.description || 'Aucune description') + '</div>' +
      '<div class="platform-muted">Chambres : ' + esc(plan.max_rooms ?? (plan.features?.commercial_status === 'draft' ? 'À définir' : 'Illimité')) + ' · Utilisateurs : ' + esc(plan.max_users ?? (plan.features?.commercial_status === 'draft' ? 'À définir' : 'Illimité')) + ' · Bâtiments : ' + esc(plan.max_buildings ?? (plan.features?.commercial_status === 'draft' ? 'À définir' : 'Illimité')) + '</div>' +
      '<span class="badge ' + (plan.features?.commercial_status === 'draft' ? 'badge-warning' : plan.active ? 'badge-success' : 'badge-neutral') + '">' + (plan.features?.commercial_status === 'draft' ? 'Brouillon · non commercialisée' : plan.active ? 'Active' : 'Inactive') + '</span>' +
      '<div class="platform-actions"><button class="btn btn-ghost btn-sm" data-action="plan-edit" data-id="' + esc(plan.id) + '">Modifier</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="plan-delete" data-id="' + esc(plan.id) + '">Supprimer</button></div></article>'
    ).join('') || '<p class="platform-note">Aucune formule créée. Ajoute tes formules et tarifs quand ils seront définis.</p>';

    const paymentStatusLabel = (status) => ({pending:'En attente',paid:'Payé',failed:'Échec',refunded:'Remboursé',void:'Annulé'}[status] || status);
    const paymentMethodLabel = (method) => ({manual:'Saisie manuelle',cash:'Espèces',bank_transfer:'Virement',mobile_money:'Mobile money',card:'Carte (saisie)',other:'Autre'}[method] || method);
    const paymentRows = (data.paymentRecords || []).map((record) => {
      const hotel = hotelById[record.hotel_id];
      const tone = record.status === 'paid' ? 'badge-success' : (record.status === 'pending' ? 'badge-warning' : 'badge-neutral');
      return '<tr><td>' + dateLabel(record.created_at) + '</td><td><strong>' + esc(hotel?.nom || 'Hôtel supprimé') + '</strong></td>' +
        '<td>' + esc(money(record.amount, record.currency)) + '</td><td><span class="badge ' + tone + '">' + esc(paymentStatusLabel(record.status)) + '</span></td>' +
        '<td>' + esc(paymentMethodLabel(record.payment_method)) + '</td><td>' + dateLabel(record.paid_at || record.due_at) + '</td>' +
        '<td><button class="btn btn-ghost btn-sm" data-action="payment-edit" data-id="' + esc(record.id) + '">Détails / modifier</button></td></tr>';
    }).join('') || '<tr><td colspan="7">Aucun paiement enregistré.</td></tr>';

    const subscriptionRows = data.hotels.map((hotel) => {
      const sub = data.subscriptions.find((item) => item.hotel_id === hotel.id);
      const plan = sub ? planById[sub.plan_id] : null;
      const effectiveStatus = effectiveSubscriptionStatus(sub);
      const expiryDate = sub?.status === 'trial' ? sub?.trial_ends_at : sub?.current_period_end;
      return '<tr><td><strong>' + esc(hotel.nom) + '</strong></td><td>' + esc(plan?.name || 'Non attribuée') + '</td>' +
        '<td><span class="badge ' + statusClass(effectiveStatus) + '">' + esc(statusLabel(effectiveStatus)) + '</span></td>' +
        '<td>' + dateLabel(expiryDate) + '</td><td><button class="btn btn-ghost btn-sm" data-action="hotel-subscription" data-id="' + esc(hotel.id) + '">Gérer</button></td></tr>';
    }).join('');

    const moduleRows = data.hotels.map((hotel) => {
      const hotelModules = data.modules.filter((item) => item.hotel_id === hotel.id);
      const configurableModules = hotelModules.filter((item) => item.module_key !== 'dashboard');
      const enabledCount = configurableModules.length ? configurableModules.filter((item) => item.enabled).length : MODULES.length;
      return '<tr><td><strong>' + esc(hotel.nom) + '</strong></td><td>' +
        enabledCount + ' activés / ' + MODULES.length +
        '</td><td><button class="btn btn-ghost btn-sm" data-action="hotel-modules" data-id="' + esc(hotel.id) + '">Configurer</button></td></tr>';
    }).join('');

    const settingRows = data.settings.map((setting) =>
      '<tr><td><strong>' + esc(setting.key) + '</strong></td><td>' + esc(setting.description || '—') + '</td>' +
      '<td><code>' + esc(JSON.stringify(setting.value)) + '</code></td><td><button class="btn btn-ghost btn-sm" data-action="setting-edit" data-id="' + esc(setting.key) + '">Modifier</button> ' +
      '<button class="btn btn-ghost btn-sm" data-action="setting-delete" data-id="' + esc(setting.key) + '">Supprimer</button></td></tr>'
    ).join('') || '<tr><td colspan="4">Aucun paramètre global défini.</td></tr>';

    const overviewRows = data.audit.slice(0,8).map((event) => {
      const hotel = hotelById[event.hotel_id];
      const actor = data.profiles.find((user) => user.id === event.actor);
      return '<tr><td>' + dateLabel(event.event_at) + '</td><td>' + esc(actor?.nom || 'Système') + '</td>' +
        '<td>' + esc(hotel?.nom || 'Plateforme') + '</td><td>' + esc(event.table_name) + '</td><td>' + esc(event.operation) + '</td></tr>';
    }).join('') || '<tr><td colspan="5">Aucune activité récente.</td></tr>';

    const auditRows = data.audit.map((event) => {
      const hotel = hotelById[event.hotel_id];
      const actor = data.profiles.find((user) => user.id === event.actor);
      return '<tr data-operation="' + esc(event.operation) + '"><td>' + dateLabel(event.event_at) + '</td><td>' + esc(actor?.nom || 'Système') + '</td>' +
        '<td>' + esc(hotel?.nom || 'Plateforme') + '</td><td>' + esc(event.table_name) + '</td>' +
        '<td>' + esc(event.operation) + '</td><td>' + esc(event.entity_id || '—') + '</td>' +
        '<td><button class="btn btn-ghost btn-sm" data-action="audit-detail" data-id="' + esc(event.id) + '">Détails</button></td></tr>';
    }).join('') || '<tr><td colspan="7">Aucun événement enregistré.</td></tr>';

    return '<div class="platform-admin">' +
      '<section class="platform-hero"><div><div class="platform-eyebrow">CONSOLE DE PILOTAGE · HOTEL SOONRÉ</div>' +
      '<h2>Centre de contrôle Super Administrateur</h2>' +
      '<p>Une vue centrale pour administrer tous les hôtels, les utilisateurs, les formules SaaS, les abonnements, les modules et les paramètres de la plateforme.</p></div>' +
      '<div class="platform-actions"><button class="btn btn-gold" data-action="hotel-create">+ Ajouter un hôtel</button></div></section>' +
      '<section class="platform-stats">' +
      '<div class="platform-stat"><strong>' + data.hotels.length + '</strong><span>Hôtels au total</span></div>' +
      '<div class="platform-stat"><strong>' + activeHotels + '</strong><span>Hôtels actifs</span></div>' +
      '<div class="platform-stat"><strong>' + suspendedHotels + '</strong><span>Hôtels suspendus</span></div>' +
      '<div class="platform-stat"><strong>' + data.profiles.length + '</strong><span>Comptes utilisateurs</span></div>' +
      '<div class="platform-stat"><strong>' + activeUsers + '</strong><span>Comptes actifs</span></div>' +
      '<div class="platform-stat"><strong>' + activeSubs + '</strong><span>Abonnements actifs</span></div>' +
      '<div class="platform-stat"><strong>' + esc(money(mrr, 'FCFA')) + '</strong><span>Revenu mensuel théorique (formules XOF uniquement)</span></div>' +
      '</section>' +
      '<nav class="platform-tabs">' +
      '<button class="active" data-platform-tab="overview">Vue générale</button><button data-platform-tab="hotels">Hôtels</button><button data-platform-tab="users">Utilisateurs</button>' +
      '<button data-platform-tab="usage">Consommation & limites</button><button data-platform-tab="roles">Rôles & permissions</button><button data-platform-tab="plans">Formules SaaS</button><button data-platform-tab="subscriptions">Abonnements</button><button data-platform-tab="payments">Paiements & historique</button>' +
      '<button data-platform-tab="modules">Modules</button><button data-platform-tab="settings">Paramètres globaux</button><button data-platform-tab="audit">Journal global</button>' +
      '</nav>' +
      '<section class="platform-panel" id="platform-panel-overview"><div class="platform-section-head"><div><h2>Vue générale de la plateforme</h2><p>Synthèse de l’activité, des établissements et de la configuration SaaS.</p></div><button class="btn btn-ghost btn-sm" data-platform-tab="audit">Consulter le journal complet</button></div>' +
      '<div class="platform-stats platform-overview-grid">' +
      '<div class="platform-stat"><strong>' + data.plans.length + '</strong><span>Formules SaaS définies</span></div>' +
      '<div class="platform-stat"><strong>' + data.subscriptions.length + '</strong><span>Abonnements enregistrés</span></div>' +
      '<div class="platform-stat"><strong>' + data.modules.filter((item) => item.module_key !== 'dashboard' && item.enabled).length + '</strong><span>Modules actifs sur l’ensemble des hôtels</span></div>' +
      '<div class="platform-stat"><strong>' + data.settings.length + '</strong><span>Paramètres globaux</span></div>' +
      '</div>' +
      '<div class="platform-section-head"><div><h2>Dernières opérations</h2><p>Activité récente de tous les établissements et de la plateforme.</p></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Date</th><th>Acteur</th><th>Hôtel / portée</th><th>Table</th><th>Action</th></tr></thead><tbody>' + overviewRows + '</tbody></table></div>' +
      '<div class="platform-actions platform-overview-actions"><button class="btn btn-ghost" data-platform-tab="hotels">Gérer les hôtels</button><button class="btn btn-ghost" data-platform-tab="users">Gérer les comptes</button><button class="btn btn-ghost" data-platform-tab="plans">Configurer les offres SaaS</button><button class="btn btn-ghost" data-platform-tab="modules">Configurer les modules</button></div>' +
      '<p class="platform-note">Les forfaits, abonnements, modules et paramètres sont encore à configurer. Aucun tarif ni paiement n’a été créé automatiquement.</p></section>' +
      '<section class="platform-panel" id="platform-panel-hotels"><div class="platform-section-head"><div><h2>Tous les hôtels</h2><p>Ouvre un espace hôtel ou modifie sa fiche et son statut.</p></div>' +
      '<div class="platform-toolbar"><input class="form-control platform-search" id="platformHotelSearch" type="search" placeholder="Rechercher un hôtel…"></div></div>' +
      '<div class="platform-hotel-grid" id="platformHotelGrid">' + hotelCards + '</div></section>' +
      '<section class="platform-panel" id="platform-panel-usage" hidden><div class="platform-section-head"><div><h2>Consommation & limites</h2><p>Mesures réelles des chambres, comptes actifs et bâtiments, alertes à 80 %, et exceptions temporaires contrôlées.</p></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Hôtel</th><th>Chambres</th><th>Comptes actifs</th><th>Bâtiments</th><th>État</th><th>Exceptions</th></tr></thead><tbody>' + usageRows + '</tbody></table></div>' +
      '<p class="platform-note">Les quotas ne s’appliquent que lorsqu’un abonnement actif est lié à une formule publiée avec une limite définie. Les exceptions Super Administrateur sont journalisées. Le suivi des bâtiments s’appuie sur le registre structuré des bâtiments et étages. Les seuils d’alerte sont informatifs et fixés à 80 % ; ils ne modifient pas les quotas.</p></section>' +
      '<section class="platform-panel" id="platform-panel-users" hidden><div class="platform-section-head"><div><h2>Utilisateurs de la plateforme</h2><p>Comptes de tous les hôtels. Les rôles disponibles restent soumis aux permissions serveur existantes.</p></div>' +
      '<div class="platform-toolbar"><input class="form-control platform-search" id="platformUserSearch" type="search" placeholder="Nom, identifiant ou hôtel…"><button class="btn btn-primary" data-action="user-create">+ Créer un compte</button></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Utilisateur</th><th>Hôtel</th><th>Rôle</th><th>Statut</th><th>Actions</th></tr></thead><tbody id="platformUserRows">' + userRows + '</tbody></table></div>' +
      '<p class="platform-note">Les rôles prédéfinis et personnalisés sont gérés dans ce centre. Les autorisations sont également contrôlées côté base de données par Supabase.</p></section>' +
      '<section class="platform-panel" id="platform-panel-roles" hidden><div class="platform-section-head"><div><h2>Rôles & permissions</h2><p>Crée des rôles par hôtel, personnalise les profils prédéfinis et contrôle chaque action autorisée.</p></div><button class="btn btn-primary" data-action="role-create">+ Créer un rôle</button></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Rôle</th><th>Hôtel</th><th>Profil de départ</th><th>Utilisateurs</th><th>Type</th><th>Actions</th></tr></thead><tbody>' + roleRows + '</tbody></table></div>' +
      '<p class="platform-note">Les rôles prédéfinis sont modifiables mais ne peuvent pas être supprimés. Un rôle personnalisé ne peut pas être supprimé tant qu’il est attribué à un utilisateur. Les autorisations sont vérifiées par Supabase.</p></section>' +
      '<section class="platform-panel" id="platform-panel-plans" hidden><div class="platform-section-head"><div><h2>Formules SaaS</h2><p>Définis les tarifs, limites et options commerciales de tes offres.</p></div><button class="btn btn-primary" data-action="plan-create">+ Nouvelle formule</button></div>' +
      '<div class="platform-plan-grid">' + planCards + '</div><p class="platform-note">MODE PRÉPARATION : crée des formules en brouillon sans prix ni quotas définitifs. Les brouillons sont désactivés et exclus des revenus récurrents. Les limites configurées ici sont descriptives : aucune limite commerciale ne bloque actuellement la création de chambres, de comptes ou de bâtiments. Leur application sera développée séparément après validation des règles. Aucun paiement réel n’est encaissé.</p></section>' +
      '<section class="platform-panel" id="platform-panel-subscriptions" hidden><div class="platform-section-head"><div><h2>Abonnements des hôtels</h2><p>Attribue une formule et gère le statut administratif de chaque abonnement.</p></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Hôtel</th><th>Formule</th><th>Statut</th><th>Fin de période</th><th>Actions</th></tr></thead><tbody>' + subscriptionRows + '</tbody></table></div>' +
      '<p class="platform-note">Le statut d’abonnement est conservé séparément du statut opérationnel de l’hôtel. La suspension d’accès se fait depuis la fiche de l’hôtel.</p></section>' +
      '<section class="platform-panel" id="platform-panel-payments" hidden><div class="platform-section-head"><div><h2>Paiements & historique financier</h2><p>Enregistre les règlements confirmés en dehors de la plateforme et conserve leur historique.</p></div><button class="btn btn-primary" data-action="payment-create">+ Enregistrer un paiement</button></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Enregistré le</th><th>Hôtel</th><th>Montant</th><th>Statut</th><th>Mode déclaré</th><th>Date règlement / échéance</th><th>Actions</th></tr></thead><tbody>' + paymentRows + '</tbody></table></div>' +
      '<p class="platform-note">Registre administratif uniquement : aucun paiement n’est déclenché, vérifié automatiquement ou encaissé par Hotel Soonré. Un statut « Payé » signifie que le règlement a été confirmé et saisi manuellement par un Super Administrateur.</p></section>' +
      '<section class="platform-panel" id="platform-panel-modules" hidden><div class="platform-section-head"><div><h2>Modules par hôtel</h2><p>Active ou désactive les espaces fonctionnels de chaque établissement.</p></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Hôtel</th><th>Modules activés</th><th>Actions</th></tr></thead><tbody>' + moduleRows + '</tbody></table></div></section>' +
      '<section class="platform-panel" id="platform-panel-settings" hidden><div class="platform-section-head"><div><h2>Paramètres globaux</h2><p>Registre de paramètres de la plateforme, modifiable par le Super Administrateur.</p></div><button class="btn btn-primary" data-action="setting-create">+ Ajouter un paramètre</button></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Clé</th><th>Description</th><th>Valeur</th><th>Actions</th></tr></thead><tbody>' + settingRows + '</tbody></table></div>' +
      '<p class="platform-note">Les valeurs sont enregistrées de manière sécurisée. Un paramètre ne modifie le comportement d’un service que lorsque ce service est explicitement branché dessus.</p></section>' +
      '<section class="platform-panel" id="platform-panel-audit" hidden><div class="platform-section-head"><div><h2>Journal global</h2><p>Historique des opérations, changements et suppressions enregistrés.</p></div>' +
      '<div class="platform-toolbar"><input class="form-control platform-search" id="platformAuditSearch" type="search" placeholder="Rechercher dans le journal…"><select class="form-control" id="platformAuditOperation"><option value="">Toutes les actions</option><option value="INSERT">Créations</option><option value="UPDATE">Modifications</option><option value="DELETE">Suppressions</option></select></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Date</th><th>Acteur</th><th>Hôtel / portée</th><th>Table</th><th>Action</th><th>Identifiant</th><th>Détail</th></tr></thead><tbody id="platformAuditRows">' + auditRows + '</tbody></table></div>' +
      '<p class="platform-note">Affichage des ' + data.audit.length + ' événements les plus récents chargés. Ouvre « Détails » pour comparer les données avant et après une modification.</p></section>' +
      '<section class="platform-note">Supervision technique : <a href="https://dashboard.render.com/static/srv-dcnc5huc6qcc73cuc5bg" target="_blank" rel="noopener">ouvrir Render</a> · <a href="https://supabase.com/dashboard/project/gjgknrkwvjmkemcetngc" target="_blank" rel="noopener">ouvrir Supabase</a>. Les comptes Auth et les paramètres d’infrastructure restent protégés dans leurs consoles respectives.</section>' +
      '</div>';
  }

  function ensurePlatformShell() {
    let shell = $('platformConsole');
    if (shell) return shell;
    shell = document.createElement('div');
    shell.id = 'platformConsole';
    shell.innerHTML = `
      <aside class="pc-sidebar">
        <div class="pc-brand"><div class="pc-brand-mark">S</div><div><strong>SOONRÉ</strong><small>PLATFORM CONTROL</small></div></div>
        <div class="pc-profile"><div class="pc-avatar">SA</div><div><strong id="pcUserName">Super Administrateur</strong><small>Accès plateforme</small></div></div>
        <div class="pc-nav-label">PILOTAGE</div>
        <nav class="pc-nav">
          <button class="active" data-pc-tab="overview"><span>◫</span> Vue générale</button>
          <button data-pc-tab="hotels"><span>▦</span> Tous les hôtels</button>
          <button data-pc-tab="users"><span>♙</span> Comptes & accès</button>
          <button data-pc-tab="roles"><span>▣</span> Rôles & permissions</button>
        </nav>
        <div class="pc-nav-label">PRODUIT & SAAS</div>
        <nav class="pc-nav">
          <button data-pc-tab="plans"><span>◇</span> Formules SaaS</button>
          <button data-pc-tab="subscriptions"><span>◷</span> Abonnements</button>
          <button data-pc-tab="payments"><span>▤</span> Paiements & historique</button>
          <button data-pc-tab="modules"><span>▤</span> Modules & fonctionnalités</button>
        </nav>
        <div class="pc-nav-label">CONFIGURATION</div>
        <nav class="pc-nav">
          <button data-pc-tab="settings"><span>⚙</span> Paramètres plateforme</button>
          <button data-pc-tab="audit"><span>⌁</span> Journal & sécurité</button>
        </nav>
        <div class="pc-sidebar-bottom">
          <div class="pc-security"><span class="pc-live-dot"></span><div><strong>Console sécurisée</strong><small>Session Super Administrateur</small></div></div>
          <button class="pc-logout" onclick="logout()">↪ Déconnexion</button>
        </div>
      </aside>
      <main class="pc-main">
        <header class="pc-topbar">
          <div><div class="pc-crumb">HOTEL SOONRÉ <span>/</span> ADMINISTRATION CENTRALE</div><h1>Centre de commandement</h1><p>Contrôle global de la plateforme et de tous ses établissements.</p></div>
          <div class="pc-top-actions"><span class="pc-role-pill">◆ SUPER ADMIN</span><div class="pc-user-chip"><div class="pc-avatar small">SA</div><div><strong id="pcHeaderName">Super Administrateur</strong><small>Administrateur de la plateforme</small></div></div></div>
        </header>
        <div class="pc-content"><div id="platformDashboardMount"></div></div>
        <footer class="pc-footer"><span>HOTEL SOONRÉ · CONSOLE DE GESTION</span><span>Accès global · Actions journalisées</span></footer>
      </main>`;
    document.body.appendChild(shell);
    shell.querySelectorAll('[data-pc-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        shell.querySelectorAll('[data-pc-tab]').forEach((item) => item.classList.toggle('active', item === button));
        const tab = button.dataset.pcTab;
        const target = document.querySelector('#platformDashboardMount .platform-tabs [data-platform-tab="' + tab + '"]');
        if (target) target.click();
        const mount = $('platformDashboardMount');
        if (mount) mount.scrollTo({top:0,behavior:'smooth'});
      });
    });
    return shell;
  }

  function enterPlatformConsole() {
    ensurePlatformShell();
    document.body.classList.add('platform-console-active');
    const name = db.currentUser?.nom || 'Super Administrateur';
    if ($('pcUserName')) $('pcUserName').textContent = name;
    if ($('pcHeaderName')) $('pcHeaderName').textContent = name;
  }

  function leavePlatformConsole() {
    document.body.classList.remove('platform-console-active');
  }

  async function renderPlatformDashboard() {
    if (!isSuperAdmin() || !sb || typeof sb.from !== 'function') return;
    injectStyles();
    enterPlatformConsole();
    const page = $('platformDashboardMount');
    if (!page) return;
    const generation = ++renderGeneration;
    page.innerHTML = '<div class="platform-admin"><div class="platform-hero"><div><div class="platform-eyebrow">HOTEL SOONRÉ</div><h2>Chargement du centre de contrôle…</h2><p>Récupération des données autorisées.</p></div></div></div>';

    const results = await Promise.all([
      sb.from('hotels').select('id,nom,ville,status,created_at').order('nom').limit(500),
      sb.from('profiles').select('id,nom,email,role,actif,hotel_id,custom_role_id').order('nom').limit(1000),
      sb.from('saas_plans').select('*').order('name'),
      sb.from('hotel_subscriptions').select('*').order('updated_at', {ascending:false}),
      sb.from('hotel_modules').select('*'),
      sb.from('platform_settings').select('*').order('key'),
      sb.from('audit_events').select('id,hotel_id,actor,event_at,table_name,operation,entity_id,before_row,after_row').order('event_at', {ascending:false}).limit(100),
      sb.from('app_collections').select('id,hotel_id,name,data').eq('name','config'),
      sb.from('hotel_roles').select('id,hotel_id,name,description,base_role,permissions,is_system,created_at,updated_at').order('name'),
      sb.from('saas_payment_records').select('*').order('created_at', {ascending:false}).limit(500),
      sb.rpc('get_platform_usage'),
      sb.from('saas_limit_overrides').select('*').order('updated_at', {ascending:false})
    ]);
    if (generation !== renderGeneration || !isSuperAdmin()) return;
    const labels = ['hôtels','utilisateurs','formules','abonnements','modules','paramètres','journal','configurations des hôtels','rôles & permissions','paiements','consommation SaaS','exceptions de quotas'];
    const errors = results.map((result, index) => result.error ? labels[index] + ' : ' + result.error.message : null).filter(Boolean);
    if (results[0].error || results[1].error || results[8].error) {
      page.innerHTML = '<div class="card"><h3>Chargement incomplet</h3><p>' + esc(errors.join(' · ')) + '</p><button class="btn btn-primary" id="platformRetry">Réessayer</button></div>';
      $('platformRetry').addEventListener('click', renderPlatformDashboard);
      return;
    }
    platformData = {
      hotels: results[0].data || [], profiles: results[1].data || [],
      plans: results[2].data || [], subscriptions: results[3].data || [],
      modules: results[4].data || [], settings: results[5].data || [],
      audit: results[6].data || [], hotelConfigs: results[7].data || [], hotelRoles: results[8].data || [], paymentRecords: results[9].data || [],
      usage: results[10].data || [], limitOverrides: results[11].data || []
    };
    availableHotels = platformData.hotels;
    if ($('activeHotel') && availableHotels.some((hotel) => hotel.id === db.hotelId)) {
      originalMountHotelSelector(availableHotels, db.hotelId);
      availableHotels = platformData.hotels;
      const selector = $('activeHotel');
      if (selector) selector.onchange = () => switchHotelWorkspace(selector.value, platformWorkspaceMode);
    }
    page.innerHTML = buildPlatformHtml(platformData);
    bindPlatformDashboard(page);
    if (errors.length) {
      const note = document.createElement('p');
      note.className = 'platform-note';
      note.textContent = 'Certaines sections n’ont pas pu être chargées : ' + errors.join(' · ');
      page.append(note);
    }
    const activeNav = document.querySelector('#platformConsole [data-pc-tab].active');
    if (activeNav) activeNav.classList.add('active');
  }

  function bindPlatformDashboard(page) {
    page.querySelectorAll('[data-platform-tab]').forEach((button) => {
      button.addEventListener('click', () => {
        page.querySelectorAll('[data-platform-tab]').forEach((item) => item.classList.toggle('active', item === button));
        page.querySelectorAll('.platform-panel').forEach((panel) => {
          panel.hidden = panel.id !== 'platform-panel-' + button.dataset.platformTab;
        });
      });
    });
    page.onclick = (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const id = button.dataset.id;
      switch (button.dataset.action) {
        case 'limit-override': limitOverrideModal(button.dataset.hotelId, button.dataset.resource); break;
        case 'limit-clear': clearLimitOverride(button.dataset.hotelId, button.dataset.resource); break;
        case 'hotel-create': openHotelModal(); break;
        case 'hotel-open': openHotelWorkspace(id); break;
        case 'hotel-config': hotelConfigModal(id); break;
        case 'hotel-edit': hotelEditModal(id); break;
        case 'hotel-modules': modulesModal(id); break;
        case 'hotel-subscription': subscriptionModal(id); break;
        case 'user-create': createUserModal(); break;
        case 'role-create': roleModal(null); break;
        case 'role-edit': roleModal(id); break;
        case 'role-delete': deletePlatformRole(id); break;
        case 'user-edit': editPlatformUser(id); break;
        case 'user-reset': resetPlatformUser(id); break;
        case 'payment-create': paymentModal(null); break;
        case 'payment-edit': paymentModal(id); break;
        case 'plan-create': planModal(null); break;
        case 'plan-edit': planModal(id); break;
        case 'plan-delete': deletePlan(id); break;
        case 'setting-create': settingModal(null); break;
        case 'setting-edit': settingModal(id); break;
        case 'setting-delete': deleteSetting(id); break;
        case 'audit-detail': auditEventModal(id); break;
      }
    };
    const hotelSearch = $('platformHotelSearch');
    if (hotelSearch) hotelSearch.addEventListener('input', () => {
      const q = hotelSearch.value.toLocaleLowerCase('fr');
      page.querySelectorAll('.platform-hotel').forEach((card) => {
        card.hidden = !card.textContent.toLocaleLowerCase('fr').includes(q);
      });
    });
    const auditSearch = $('platformAuditSearch');
    const auditOperation = $('platformAuditOperation');
    const filterAudit = () => {
      const q = (auditSearch?.value || '').toLocaleLowerCase('fr');
      const op = auditOperation?.value || '';
      page.querySelectorAll('#platformAuditRows tr').forEach((row) => {
        row.hidden = (q && !row.textContent.toLocaleLowerCase('fr').includes(q)) || (op && row.dataset.operation !== op);
      });
    };
    if (auditSearch) auditSearch.addEventListener('input', filterAudit);
    if (auditOperation) auditOperation.addEventListener('change', filterAudit);
    const userSearch = $('platformUserSearch');
    if (userSearch) userSearch.addEventListener('input', () => {
      const q = userSearch.value.toLocaleLowerCase('fr');
      page.querySelectorAll('#platformUserRows tr').forEach((row) => {
        row.hidden = !row.textContent.toLocaleLowerCase('fr').includes(q);
      });
    });
  }

  window.renderPlatformDashboard = renderPlatformDashboard;
  window.openHotelWorkspace = openHotelWorkspace;
  window.platformReturnToCenter = returnToPlatformDashboard;

  window.renderDashboard = function () {
    if (isSuperAdmin()) {
      if (platformWorkspaceMode) {
        leavePlatformConsole();
        restoreHotelDashboardMarkup();
        return originalRenderDashboard();
      }
      enterPlatformConsole();
      return renderPlatformDashboard();
    }
    leavePlatformConsole();
    return originalRenderDashboard();
  };

  window.showPage = function (name) {
    if (!isSuperAdmin() && Object.prototype.hasOwnProperty.call(moduleFlags, name) && moduleFlags[name] === false) {
      notify('Ce module est désactivé pour cet hôtel.', 'warning');
      return;
    }
    if (isSuperAdmin() && name !== 'dashboard') {
      if (Object.prototype.hasOwnProperty.call(moduleFlags, name) && moduleFlags[name] === false) {
        notify('Ce module est désactivé pour cet hôtel.', 'warning');
        return;
      }
      platformWorkspaceMode = true;
    }
    if (isSuperAdmin() && name === 'dashboard' && !platformWorkspaceMode) {
      ensureReturnButton(false);
      enterPlatformConsole();
      renderPlatformDashboard();
      return;
    }
    leavePlatformConsole();
    if (isSuperAdmin() && name === 'dashboard' && platformWorkspaceMode) {
      restoreHotelDashboardMarkup();
    }
    originalShowPage(name);
    ensureReturnButton(isSuperAdmin() && platformWorkspaceMode);
  };

  window.mountHotelSelector = function (hotels, selected) {
    originalMountHotelSelector(hotels, selected);
    if (!isSuperAdmin()) return;
    availableHotels = (hotels || []).map((hotel) => ({
      id: hotel.id, nom: hotel.nom, ville: hotel.ville || '',
      status: hotel.status || 'active', created_at: hotel.created_at || null
    })).sort((a,b) => a.nom.localeCompare(b.nom, 'fr'));
    const selector = $('activeHotel');
    if (selector) selector.onchange = () => switchHotelWorkspace(selector.value, platformWorkspaceMode);
  };

  window.chargerSessionUtilisateur = async function () {
    const result = await originalChargerSessionUtilisateur.apply(this, arguments);
    if (!result || !db.currentUser) return result;
    if (db.currentUser.role !== 'Super Administrateur' && db.hotelId) {
      const { data: hotel, error: hotelError } = await sb.from('hotels')
        .select('status').eq('id', db.hotelId).maybeSingle();
      if (hotelError || !hotel || hotel.status !== 'active') {
        db.currentUser = null;
        db.hotelId = null;
        return false;
      }
      const { data: subscription, error: subscriptionError } = await sb.from('hotel_subscriptions')
        .select('status').eq('hotel_id', db.hotelId).maybeSingle();
      if (!subscriptionError && subscription && ['suspended','cancelled'].includes(subscription.status)) {
        db.currentUser = null;
        db.hotelId = null;
        return false;
      }
    }
    if (isSuperAdmin()) {
      const { data: hotels, error } = await sb.from('hotels')
        .select('id,nom,ville,status,created_at').order('nom').limit(500);
      if (error) return false;
      availableHotels = hotels || [];
      if (availableHotels.length) window.mountHotelSelector(availableHotels, db.hotelId);
    }
    return true;
  };

  window.loadCloudState = async function () {
    const result = await originalLoadCloudState.apply(this, arguments);
    await loadHotelModuleFlags();
    return result;
  };

  if (typeof originalSaveHotel === 'function') {
    window.saveHotel = async function () {
      const result = await originalSaveHotel.apply(this, arguments);
      if (isSuperAdmin() && !platformWorkspaceMode && sb && typeof sb.from === 'function') await renderPlatformDashboard();
      return result;
    };
  }

  injectStyles();
})();