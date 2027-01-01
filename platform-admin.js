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
    trial: 'Essai', past_due: 'En retard', cancelled: 'Résilié'
  }[status] || status || '—');
  const statusClass = (status) => ({
    active: 'badge-success', trial: 'badge-info', pending: 'badge-warning',
    past_due: 'badge-warning', suspended: 'badge-danger', cancelled: 'badge-neutral'
  }[status] || 'badge-neutral');

  function notify(message, type) {
    if (typeof toast === 'function') toast(message, type || 'info');
  }

  function injectStyles() {
    if ($('platformAdminStyles')) return;
    const style = document.createElement('style');
    style.id = 'platformAdminStyles';
    style.textContent = [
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

  function createUserModal() {
    const hotelOptions = (availableHotels || []).map((hotel) =>
      '<option value="' + esc(hotel.id) + '"' + (hotel.id === db.hotelId ? ' selected' : '') + '>' +
      esc(hotel.nom) + '</option>').join('');
    const roles = ['Directeur Général','Gérant','Accueil / Réception','Ménage','Maintenance'];
    const body = '<form id="platformCreateUserForm">' +
      '<div class="form-group"><label>Hôtel</label><select id="platformUserHotel" class="form-control" required>' + hotelOptions + '</select></div>' +
      '<div class="form-group"><label>Identifiant de connexion</label><input id="platformUserLogin" class="form-control" required maxlength="254"></div>' +
      '<div class="form-group"><label>Nom complet</label><input id="platformUserName" class="form-control" required maxlength="200"></div>' +
      '<div class="form-group"><label>Mot de passe temporaire (12 caractères minimum)</label><input id="platformUserPassword" type="password" class="form-control" required minlength="12" maxlength="128"></div>' +
      '<div class="form-group"><label>Rôle</label><select id="platformUserRole" class="form-control">' +
      roles.map((role) => '<option value="' + esc(role) + '">' + esc(role) + '</option>').join('') +
      '</select></div></form>';
    openModal('Créer un compte dans un hôtel', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformCreateUserSave">Créer le compte</button>');
    $('platformCreateUserSave').addEventListener('click', savePlatformUser);
    $('platformCreateUserForm').addEventListener('submit', (event) => { event.preventDefault(); savePlatformUser(); });
  }

  async function savePlatformUser() {
    const form = $('platformCreateUserForm');
    if (!form) return;
    const login = $('platformUserLogin').value.trim();
    const nom = $('platformUserName').value.trim();
    const password = $('platformUserPassword').value;
    const role = $('platformUserRole').value;
    const hotel_id = $('platformUserHotel').value;
    if (!login || !nom || password.length < 12 || !hotel_id) {
      notify('Complète les champs. Le mot de passe doit contenir au moins 12 caractères.', 'warning');
      return;
    }
    const button = $('platformCreateUserSave');
    button.disabled = true;
    const { data, error } = await sb.functions.invoke('create-user', {
      body: {login, nom, password, role, hotel_id}
    });
    button.disabled = false;
    if (error || !data?.ok) {
      notify('Création impossible : ' + (data?.error || error?.message || 'erreur inconnue'), 'danger');
      return;
    }
    closeModal();
    notify('Compte créé.', 'success');
    await renderPlatformDashboard();
  }

  async function editPlatformUser(userId) {
    const { data: user, error } = await sb.from('profiles')
      .select('id,nom,email,role,actif,hotel_id').eq('id', userId).single();
    if (error || !user || !canManageProfile(user)) {
      notify('Tu ne peux pas modifier ce compte.', 'warning');
      return;
    }
    const roles = ['Directeur Général','Gérant','Accueil / Réception','Ménage','Maintenance'];
    const roleOptions = roles.map((role) => '<option value="' + esc(role) + '"' +
      (role === user.role ? ' selected' : '') + '>' + esc(role) + '</option>').join('');
    const body = '<form id="platformEditUserForm">' +
      '<div class="form-group"><label>Nom complet</label><input id="platformEditUserName" class="form-control" maxlength="200" required value="' + esc(user.nom) + '"></div>' +
      '<div class="form-group"><label>Rôle</label><select id="platformEditUserRole" class="form-control">' + roleOptions + '</select></div>' +
      '<label><input id="platformEditUserActive" type="checkbox"' + (user.actif ? ' checked' : '') + '> Compte actif</label>' +
      '<p class="platform-muted">Hôtel : ' + esc((availableHotels || []).find((h) => h.id === user.hotel_id)?.nom || '—') + '</p></form>';
    openModal('Modifier un compte', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformEditUserSave">Enregistrer</button>');
    $('platformEditUserSave').addEventListener('click', async () => {
      const button = $('platformEditUserSave');
      button.disabled = true;
      const { error: saveError } = await callServerRPC('modifier_utilisateur', {
        p_id: user.id,
        p_nom: $('platformEditUserName').value.trim(),
        p_role: $('platformEditUserRole').value,
        p_actif: $('platformEditUserActive').checked
      });
      button.disabled = false;
      if (saveError) {
        notify('Modification impossible : ' + saveError.message, 'danger');
        return;
      }
      closeModal();
      notify('Compte mis à jour.', 'success');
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

  function planModal(planId) {
    const plan = (platformData.plans || []).find((item) => item.id === planId) || null;
    const body = '<form id="platformPlanForm">' +
      '<div class="platform-modal-grid">' +
      '<div class="form-group"><label>Code unique</label><input id="platformPlanCode" class="form-control" required maxlength="40" value="' + esc(plan?.code || '') + '"></div>' +
      '<div class="form-group"><label>Nom de la formule</label><input id="platformPlanName" class="form-control" required maxlength="100" value="' + esc(plan?.name || '') + '"></div>' +
      '<div class="form-group"><label>Prix</label><input id="platformPlanPrice" type="number" min="0" step="1" class="form-control" required value="' + esc(plan?.price ?? 0) + '"></div>' +
      '<div class="form-group"><label>Devise</label><select id="platformPlanCurrency" class="form-control"><option value="XOF">FCFA (XOF)</option><option value="EUR">EUR</option><option value="USD">USD</option></select></div>' +
      '<div class="form-group"><label>Facturation</label><select id="platformPlanInterval" class="form-control"><option value="monthly">Mensuelle</option><option value="yearly">Annuelle</option></select></div>' +
      '<div class="form-group"><label>Nombre maximum de chambres</label><input id="platformPlanRooms" type="number" min="0" class="form-control" value="' + esc(plan?.max_rooms ?? '') + '" placeholder="Illimité si vide"></div>' +
      '<div class="form-group"><label>Nombre maximum d’utilisateurs</label><input id="platformPlanUsers" type="number" min="0" class="form-control" value="' + esc(plan?.max_users ?? '') + '" placeholder="Illimité si vide"></div>' +
      '<div class="form-group"><label>Nombre maximum de bâtiments</label><input id="platformPlanBuildings" type="number" min="0" class="form-control" value="' + esc(plan?.max_buildings ?? '') + '" placeholder="Illimité si vide"></div>' +
      '</div><div class="form-group"><label>Description</label><textarea id="platformPlanDescription" class="form-control" rows="2">' + esc(plan?.description || '') + '</textarea></div>' +
      '<div class="form-group"><label>Options (JSON)</label><textarea id="platformPlanFeatures" class="form-control" rows="3">' + esc(JSON.stringify(plan?.features || {}, null, 2)) + '</textarea></div>' +
      '<label><input id="platformPlanActive" type="checkbox"' + (plan ? (plan.active ? ' checked' : '') : ' checked') + '> Formule active</label></form>';
    openModal(plan ? 'Modifier une formule SaaS' : 'Créer une formule SaaS', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformPlanSave">Enregistrer</button>');
    $('platformPlanCurrency').value = plan?.currency || 'XOF';
    $('platformPlanInterval').value = plan?.billing_interval || 'monthly';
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
      price: Number($('platformPlanPrice').value),
      currency: $('platformPlanCurrency').value,
      billing_interval: $('platformPlanInterval').value,
      max_rooms: $('platformPlanRooms').value === '' ? null : Number($('platformPlanRooms').value),
      max_users: $('platformPlanUsers').value === '' ? null : Number($('platformPlanUsers').value),
      max_buildings: $('platformPlanBuildings').value === '' ? null : Number($('platformPlanBuildings').value),
      features,
      active: $('platformPlanActive').checked
    };
    if (!payload.code || !payload.name || !Number.isFinite(payload.price) || payload.price < 0) {
      notify('Vérifie le code, le nom et le prix.', 'warning');
      return;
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
    const { error } = await sb.from('saas_plans').delete().eq('id', planId);
    if (error) { notify('Suppression impossible : ' + error.message, 'danger'); return; }
    notify('Formule supprimée.', 'success');
    await renderPlatformDashboard();
  }

  function subscriptionModal(hotelId) {
    const hotel = (availableHotels || []).find((item) => item.id === hotelId);
    const sub = (platformData.subscriptions || []).find((item) => item.hotel_id === hotelId) || null;
    const options = ['<option value="">Aucune formule</option>'].concat(
      (platformData.plans || []).map((plan) => '<option value="' + esc(plan.id) + '"' +
        (plan.id === sub?.plan_id ? ' selected' : '') + '>' + esc(plan.name) + ' — ' +
        esc(money(plan.price, plan.currency)) + '</option>')
    ).join('');
    const statuses = ['trial','active','past_due','suspended','cancelled'];
    const body = '<form id="platformSubscriptionForm">' +
      '<p class="platform-muted">Établissement : ' + esc(hotel?.nom || '—') + '</p>' +
      '<div class="form-group"><label>Formule</label><select id="platformSubscriptionPlan" class="form-control">' + options + '</select></div>' +
      '<div class="form-group"><label>Statut</label><select id="platformSubscriptionStatus" class="form-control">' +
      statuses.map((status) => '<option value="' + status + '"' + (status === (sub?.status || 'trial') ? ' selected' : '') + '>' + esc(statusLabel(status)) + '</option>').join('') +
      '</select></div>' +
      '<div class="platform-modal-grid"><div class="form-group"><label>Fin de l’essai</label><input id="platformTrialEnd" type="date" class="form-control" value="' + esc(sub?.trial_ends_at ? sub.trial_ends_at.slice(0,10) : '') + '"></div>' +
      '<div class="form-group"><label>Fin de période</label><input id="platformPeriodEnd" type="date" class="form-control" value="' + esc(sub?.current_period_end ? sub.current_period_end.slice(0,10) : '') + '"></div></div>' +
      '<div class="form-group"><label>Notes administratives</label><textarea id="platformSubscriptionNotes" class="form-control" rows="3">' + esc(sub?.notes || '') + '</textarea></div></form>';
    openModal('Gérer l’abonnement', body,
      '<button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-primary" id="platformSubscriptionSave">Enregistrer</button>');
    $('platformSubscriptionSave').addEventListener('click', async () => {
      const payload = {
        hotel_id: hotelId,
        plan_id: $('platformSubscriptionPlan').value || null,
        status: $('platformSubscriptionStatus').value,
        trial_ends_at: $('platformTrialEnd').value || null,
        current_period_end: $('platformPeriodEnd').value || null,
        notes: $('platformSubscriptionNotes').value.trim()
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
        hotel_id: hotelId, module_key: key, enabled: checked.has(key), settings: {}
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
        value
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

  let platformData = {hotels:[],profiles:[],plans:[],subscriptions:[],modules:[],settings:[],audit:[]};

  function buildPlatformHtml(data) {
    const hotelById = Object.fromEntries(data.hotels.map((hotel) => [hotel.id, hotel]));
    const planById = Object.fromEntries(data.plans.map((plan) => [plan.id, plan]));
    const activeHotels = data.hotels.filter((hotel) => hotel.status === 'active').length;
    const suspendedHotels = data.hotels.filter((hotel) => hotel.status === 'suspended').length;
    const activeUsers = data.profiles.filter((user) => user.actif).length;
    const activeSubs = data.subscriptions.filter((sub) => sub.status === 'active').length;
    const mrr = data.subscriptions.reduce((sum, sub) => {
      if (sub.status !== 'active') return sum;
      const plan = planById[sub.plan_id];
      if (!plan || plan.currency !== 'XOF') return sum;
      return sum + Number(plan.price || 0) / (plan.billing_interval === 'yearly' ? 12 : 1);
    }, 0);

    const hotelCards = data.hotels.map((hotel) =>
      '<article class="platform-hotel"><div><div class="platform-eyebrow">ÉTABLISSEMENT</div><h3>' + esc(hotel.nom) + '</h3>' +
      '<div class="platform-muted">' + esc(hotel.ville || 'Ville non renseignée') + '</div>' +
      '<div class="platform-muted">Créé le ' + dateLabel(hotel.created_at) + '</div></div>' +
      '<div><span class="badge ' + statusClass(hotel.status) + '">' + esc(statusLabel(hotel.status)) + '</span></div>' +
      '<div class="platform-actions">' +
      '<button class="btn btn-primary btn-sm" data-action="hotel-open" data-id="' + esc(hotel.id) + '">Ouvrir l’espace</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="hotel-edit" data-id="' + esc(hotel.id) + '">Modifier</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="hotel-modules" data-id="' + esc(hotel.id) + '">Modules</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="hotel-subscription" data-id="' + esc(hotel.id) + '">Abonnement</button>' +
      '</div></article>'
    ).join('') || '<p class="platform-note">Aucun hôtel accessible.</p>';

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

    const planCards = data.plans.map((plan) =>
      '<article class="platform-plan"><div><div class="platform-eyebrow">FORMULE SAAS</div><h3>' + esc(plan.name) + '</h3>' +
      '<div class="platform-muted">' + esc(plan.code) + ' · ' + (plan.billing_interval === 'yearly' ? 'Annuel' : 'Mensuel') + '</div></div>' +
      '<strong>' + esc(money(plan.price, plan.currency)) + '</strong>' +
      '<div class="platform-muted">' + esc(plan.description || 'Aucune description') + '</div>' +
      '<div class="platform-muted">Chambres : ' + esc(plan.max_rooms ?? 'Illimité') + ' · Utilisateurs : ' + esc(plan.max_users ?? 'Illimité') + '</div>' +
      '<span class="badge ' + (plan.active ? 'badge-success' : 'badge-neutral') + '">' + (plan.active ? 'Active' : 'Inactive') + '</span>' +
      '<div class="platform-actions"><button class="btn btn-ghost btn-sm" data-action="plan-edit" data-id="' + esc(plan.id) + '">Modifier</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="plan-delete" data-id="' + esc(plan.id) + '">Supprimer</button></div></article>'
    ).join('') || '<p class="platform-note">Aucune formule créée. Ajoute tes formules et tarifs quand ils seront définis.</p>';

    const subscriptionRows = data.hotels.map((hotel) => {
      const sub = data.subscriptions.find((item) => item.hotel_id === hotel.id);
      const plan = sub ? planById[sub.plan_id] : null;
      return '<tr><td><strong>' + esc(hotel.nom) + '</strong></td><td>' + esc(plan?.name || 'Non attribuée') + '</td>' +
        '<td><span class="badge ' + statusClass(sub?.status || 'pending') + '">' + esc(statusLabel(sub?.status || 'Non configuré')) + '</span></td>' +
        '<td>' + dateLabel(sub?.current_period_end) + '</td><td><button class="btn btn-ghost btn-sm" data-action="hotel-subscription" data-id="' + esc(hotel.id) + '">Gérer</button></td></tr>';
    }).join('');

    const moduleRows = data.hotels.map((hotel) => {
      const hotelModules = data.modules.filter((item) => item.hotel_id === hotel.id);
      const enabledCount = hotelModules.length ? hotelModules.filter((item) => item.enabled).length : MODULES.length;
      return '<tr><td><strong>' + esc(hotel.nom) + '</strong></td><td>' +
        enabledCount + ' activés / ' + MODULES.length +
        '</td><td><button class="btn btn-ghost btn-sm" data-action="hotel-modules" data-id="' + esc(hotel.id) + '">Configurer</button></td></tr>';
    }).join('');

    const settingRows = data.settings.map((setting) =>
      '<tr><td><strong>' + esc(setting.key) + '</strong></td><td>' + esc(setting.description || '—') + '</td>' +
      '<td><code>' + esc(JSON.stringify(setting.value)) + '</code></td><td><button class="btn btn-ghost btn-sm" data-action="setting-edit" data-id="' + esc(setting.key) + '">Modifier</button> ' +
      '<button class="btn btn-ghost btn-sm" data-action="setting-delete" data-id="' + esc(setting.key) + '">Supprimer</button></td></tr>'
    ).join('') || '<tr><td colspan="4">Aucun paramètre global défini.</td></tr>';

    const auditRows = data.audit.slice(0,25).map((event) => {
      const hotel = hotelById[event.hotel_id];
      const actor = data.profiles.find((user) => user.id === event.actor);
      return '<tr><td>' + dateLabel(event.event_at) + '</td><td>' + esc(actor?.nom || 'Système') + '</td>' +
        '<td>' + esc(hotel?.nom || 'Plateforme') + '</td><td>' + esc(event.table_name) + '</td>' +
        '<td>' + esc(event.operation) + '</td><td>' + esc(event.entity_id || '—') + '</td></tr>';
    }).join('') || '<tr><td colspan="6">Aucun événement enregistré.</td></tr>';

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
      '<button class="active" data-platform-tab="hotels">Hôtels</button><button data-platform-tab="users">Utilisateurs</button>' +
      '<button data-platform-tab="plans">Formules SaaS</button><button data-platform-tab="subscriptions">Abonnements</button>' +
      '<button data-platform-tab="modules">Modules</button><button data-platform-tab="settings">Paramètres globaux</button><button data-platform-tab="audit">Journal global</button>' +
      '</nav>' +
      '<section class="platform-panel" id="platform-panel-hotels"><div class="platform-section-head"><div><h2>Tous les hôtels</h2><p>Ouvre un espace hôtel ou modifie sa fiche et son statut.</p></div>' +
      '<div class="platform-toolbar"><input class="form-control platform-search" id="platformHotelSearch" type="search" placeholder="Rechercher un hôtel…"></div></div>' +
      '<div class="platform-hotel-grid" id="platformHotelGrid">' + hotelCards + '</div></section>' +
      '<section class="platform-panel" id="platform-panel-users" hidden><div class="platform-section-head"><div><h2>Utilisateurs de la plateforme</h2><p>Comptes de tous les hôtels. Les rôles disponibles restent soumis aux permissions serveur existantes.</p></div>' +
      '<div class="platform-toolbar"><input class="form-control platform-search" id="platformUserSearch" type="search" placeholder="Nom, identifiant ou hôtel…"><button class="btn btn-primary" data-action="user-create">+ Créer un compte</button></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Utilisateur</th><th>Hôtel</th><th>Rôle</th><th>Statut</th><th>Actions</th></tr></thead><tbody id="platformUserRows">' + userRows + '</tbody></table></div>' +
      '<p class="platform-note">Les rôles prédéfinis et l’activation des comptes sont modifiables. La création de rôles entièrement personnalisés nécessite encore l’adaptation des contrôles d’accès de tous les services serveur ; cette interface ne simule pas cette capacité.</p></section>' +
      '<section class="platform-panel" id="platform-panel-plans" hidden><div class="platform-section-head"><div><h2>Formules SaaS</h2><p>Définis les tarifs, limites et options commerciales de tes offres.</p></div><button class="btn btn-primary" data-action="plan-create">+ Nouvelle formule</button></div>' +
      '<div class="platform-plan-grid">' + planCards + '</div><p class="platform-note">Les prix et formules sont enregistrés dans le SaaS. Aucun paiement réel n’est encaissé : la connexion à un prestataire de paiement reste à intégrer.</p></section>' +
      '<section class="platform-panel" id="platform-panel-subscriptions" hidden><div class="platform-section-head"><div><h2>Abonnements des hôtels</h2><p>Attribue une formule et gère le statut administratif de chaque abonnement.</p></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Hôtel</th><th>Formule</th><th>Statut</th><th>Fin de période</th><th>Actions</th></tr></thead><tbody>' + subscriptionRows + '</tbody></table></div>' +
      '<p class="platform-note">Le statut d’abonnement est conservé séparément du statut opérationnel de l’hôtel. La suspension d’accès se fait depuis la fiche de l’hôtel.</p></section>' +
      '<section class="platform-panel" id="platform-panel-modules" hidden><div class="platform-section-head"><div><h2>Modules par hôtel</h2><p>Active ou désactive les espaces fonctionnels de chaque établissement.</p></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Hôtel</th><th>Modules activés</th><th>Actions</th></tr></thead><tbody>' + moduleRows + '</tbody></table></div></section>' +
      '<section class="platform-panel" id="platform-panel-settings" hidden><div class="platform-section-head"><div><h2>Paramètres globaux</h2><p>Registre de paramètres de la plateforme, modifiable par le Super Administrateur.</p></div><button class="btn btn-primary" data-action="setting-create">+ Ajouter un paramètre</button></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Clé</th><th>Description</th><th>Valeur</th><th>Actions</th></tr></thead><tbody>' + settingRows + '</tbody></table></div>' +
      '<p class="platform-note">Les valeurs sont enregistrées de manière sécurisée. Un paramètre ne modifie le comportement d’un service que lorsque ce service est explicitement branché dessus.</p></section>' +
      '<section class="platform-panel" id="platform-panel-audit" hidden><div class="platform-section-head"><div><h2>Journal global</h2><p>Historique récent des interventions et modifications de la plateforme.</p></div></div>' +
      '<div class="platform-table-wrap"><table><thead><tr><th>Date</th><th>Acteur</th><th>Hôtel / portée</th><th>Table</th><th>Action</th><th>Identifiant</th></tr></thead><tbody>' + auditRows + '</tbody></table></div></section>' +
      '<section class="platform-note">Supervision technique : <a href="https://dashboard.render.com/static/srv-dcnc5huc6qcc73cuc5bg" target="_blank" rel="noopener">ouvrir Render</a> · <a href="https://supabase.com/dashboard/project/gjgknrkwvjmkemcetngc" target="_blank" rel="noopener">ouvrir Supabase</a>. Les comptes Auth et les paramètres d’infrastructure restent protégés dans leurs consoles respectives.</section>' +
      '</div>';
  }

  async function renderPlatformDashboard() {
    if (!isSuperAdmin() || !sb || typeof sb.from !== 'function') return;
    injectStyles();
    const page = $('page-dashboard');
    if (!page) return;
    const generation = ++renderGeneration;
    page.dataset.viewMode = 'platform';
    page.innerHTML = '<div class="platform-admin"><div class="platform-hero"><div><div class="platform-eyebrow">HOTEL SOONRÉ</div><h2>Chargement du centre de contrôle…</h2><p>Récupération des données autorisées.</p></div></div></div>';

    const results = await Promise.all([
      sb.from('hotels').select('id,nom,ville,status,created_at').order('nom').limit(500),
      sb.from('profiles').select('id,nom,email,role,actif,hotel_id').order('nom').limit(1000),
      sb.from('saas_plans').select('*').order('name'),
      sb.from('hotel_subscriptions').select('*').order('updated_at', {ascending:false}),
      sb.from('hotel_modules').select('*'),
      sb.from('platform_settings').select('*').order('key'),
      sb.from('audit_events').select('id,hotel_id,actor,event_at,table_name,operation,entity_id').order('event_at', {ascending:false}).limit(100)
    ]);
    if (generation !== renderGeneration || !isSuperAdmin()) return;
    const labels = ['hôtels','utilisateurs','formules','abonnements','modules','paramètres','journal'];
    const errors = results.map((result, index) => result.error ? labels[index] + ' : ' + result.error.message : null).filter(Boolean);
    if (results[0].error || results[1].error) {
      page.innerHTML = '<div class="card"><h3>Chargement incomplet</h3><p>' + esc(errors.join(' · ')) + '</p><button class="btn btn-primary" id="platformRetry">Réessayer</button></div>';
      $('platformRetry').addEventListener('click', renderPlatformDashboard);
      return;
    }
    platformData = {
      hotels: results[0].data || [], profiles: results[1].data || [],
      plans: results[2].data || [], subscriptions: results[3].data || [],
      modules: results[4].data || [], settings: results[5].data || [],
      audit: results[6].data || []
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
    document.getElementById('pageTitle').textContent = 'Centre de contrôle';
    document.getElementById('pageBreadcrumb').textContent = 'Administration globale de Hotel Soonré';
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
    page.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      const id = button.dataset.id;
      switch (button.dataset.action) {
        case 'hotel-create': openHotelModal(); break;
        case 'hotel-open': openHotelWorkspace(id); break;
        case 'hotel-edit': hotelEditModal(id); break;
        case 'hotel-modules': modulesModal(id); break;
        case 'hotel-subscription': subscriptionModal(id); break;
        case 'user-create': createUserModal(); break;
        case 'user-edit': editPlatformUser(id); break;
        case 'user-reset': resetPlatformUser(id); break;
        case 'plan-create': planModal(null); break;
        case 'plan-edit': planModal(id); break;
        case 'plan-delete': deletePlan(id); break;
        case 'setting-create': settingModal(null); break;
        case 'setting-edit': settingModal(id); break;
        case 'setting-delete': deleteSetting(id); break;
      }
    });
    const hotelSearch = $('platformHotelSearch');
    if (hotelSearch) hotelSearch.addEventListener('input', () => {
      const q = hotelSearch.value.toLocaleLowerCase('fr');
      page.querySelectorAll('.platform-hotel').forEach((card) => {
        card.hidden = !card.textContent.toLocaleLowerCase('fr').includes(q);
      });
    });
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
        restoreHotelDashboardMarkup();
        return originalRenderDashboard();
      }
      return renderPlatformDashboard();
    }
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
    if (isSuperAdmin() && name === 'dashboard' && platformWorkspaceMode) {
      restoreHotelDashboardMarkup();
    }
    originalShowPage(name);
    ensureReturnButton(isSuperAdmin() && platformWorkspaceMode);
    if (isSuperAdmin() && name === 'dashboard' && !platformWorkspaceMode) {
      document.getElementById('pageTitle').textContent = 'Centre de contrôle';
      document.getElementById('pageBreadcrumb').textContent = 'Administration globale de Hotel Soonré';
    }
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