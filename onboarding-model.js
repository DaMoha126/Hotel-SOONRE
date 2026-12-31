/* Hotel Soonré — modèle de configuration dynamique (sans dépendance navigateur). */
(function (root) {
  'use strict';
  const VERSION = 1;
  const FACILITIES = ['restaurant','bar','conference','pool','gym','parking','spa','events','laundry','airport_shuttle'];
  const DEPARTMENTS = ['reception','housekeeping','maintenance','restaurant','accounting','security','sales'];
  const PAYMENT_METHODS = ['cash','mobile_money','card','bank_transfer'];

  function createEmptyConfig() {
    return {
      schemaVersion: VERSION,
      hotel: { name:'', category:'', country:'', city:'', address:'', phone:'', email:'', currency:'XOF', timezone:'Africa/Ouagadougou' },
      buildings: [],
      facilities: {},
      departments: [],
      operations: { checkIn:'14:00', checkOut:'12:00', cancellationPolicy:'', bookingRequiresDeposit:false, acceptedPayments:[] },
      onboarding: { status:'draft', completedSteps:[], updatedAt:null }
    };
  }

  function cleanText(value, max=120) {
    return String(value == null ? '' : value).trim().slice(0,max);
  }

  function normalizeConfig(input) {
    const base = createEmptyConfig();
    const src = input && typeof input === 'object' ? input : {};
    const hotel = src.hotel || {};
    base.hotel = { ...base.hotel, ...Object.fromEntries(Object.keys(base.hotel).map(k => [k, k === 'name' || k === 'city' || k === 'address' || k === 'phone' || k === 'email' || k === 'category' || k === 'country' ? cleanText(hotel[k], k === 'address' ? 240 : 120) : cleanText(hotel[k], 80)])) };
    base.buildings = (Array.isArray(src.buildings) ? src.buildings : []).slice(0,100).map((b,i) => ({
      id: cleanText(b.id || 'building-'+(i+1),80),
      name: cleanText(b.name || 'Bâtiment '+(i+1),80),
      floors: Math.max(1,Math.min(100,Number(b.floors)||1)),
      rooms: (Array.isArray(b.rooms) ? b.rooms : []).slice(0,500).map((r,j) => ({
        number: cleanText(r.number || String(j+1),30),
        type: cleanText(r.type || 'Standard',60),
        capacity: Math.max(1,Math.min(20,Number(r.capacity)||1)),
        nightlyRate: Math.max(0,Number(r.nightlyRate)||0)
      }))
    }));
    base.facilities = {};
    for (const key of FACILITIES) {
      const item = src.facilities && src.facilities[key];
      base.facilities[key] = item && item.enabled === true
        ? { enabled:true, name:cleanText(item.name || '',80), quantity:Math.max(1,Math.min(100,Number(item.quantity)||1)), details:cleanText(item.details || '',500) }
        : { enabled:false };
    }
    base.departments = [...new Set((Array.isArray(src.departments)?src.departments:[]).filter(x=>DEPARTMENTS.includes(x)))];
    const ops = src.operations || {};
    base.operations = {
      checkIn:/^([01]\\d|2[0-3]):[0-5]\\d$/.test(ops.checkIn) ? ops.checkIn : '14:00',
      checkOut:/^([01]\\d|2[0-3]):[0-5]\\d$/.test(ops.checkOut) ? ops.checkOut : '12:00',
      cancellationPolicy:cleanText(ops.cancellationPolicy,1000),
      bookingRequiresDeposit:ops.bookingRequiresDeposit===true,
      acceptedPayments:[...new Set((Array.isArray(ops.acceptedPayments)?ops.acceptedPayments:[]).filter(x=>PAYMENT_METHODS.includes(x)))]
    };
    base.onboarding = { status:src.onboarding?.status==='complete'?'complete':'draft', completedSteps:[], updatedAt:src.onboarding?.updatedAt || null };
    return base;
  }

  function validateConfig(input) {
    const c = normalizeConfig(input), errors = [];
    if (!c.hotel.name) errors.push('Le nom de l’établissement est obligatoire.');
    if (!c.hotel.city) errors.push('La ville est obligatoire.');
    if (!c.buildings.length) errors.push('Ajoutez au moins un bâtiment.');
    const roomNumbers = new Set();
    let roomCount = 0;
    c.buildings.forEach((b,bi) => {
      if (!b.name) errors.push('Chaque bâtiment doit avoir un nom.');
      if (!b.rooms.length) errors.push('Le bâtiment « '+b.name+' » doit contenir au moins une chambre.');
      b.rooms.forEach(r => {
        roomCount++;
        const key = b.id+':'+r.number.toLocaleLowerCase();
        if (!r.number) errors.push('Chaque chambre doit avoir un numéro.');
        if (roomNumbers.has(key)) errors.push('Numéro de chambre en double dans « '+b.name+' » : '+r.number+'.');
        roomNumbers.add(key);
      });
    });
    if (!roomCount) errors.push('Ajoutez au moins une chambre.');
    if (!c.operations.acceptedPayments.length) errors.push('Sélectionnez au moins un moyen de paiement.');
    return { valid:errors.length===0, errors, config:c, totals:{ buildings:c.buildings.length, rooms:roomCount, floors:c.buildings.reduce((n,b)=>n+b.floors,0) } };
  }

  const api = { VERSION, FACILITIES, DEPARTMENTS, PAYMENT_METHODS, createEmptyConfig, normalizeConfig, validateConfig };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HotelSoonreOnboardingModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
