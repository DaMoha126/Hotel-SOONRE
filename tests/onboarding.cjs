const assert = require('node:assert/strict');
const model = require('../onboarding-model.js');

const empty = model.createEmptyConfig();
assert.equal(empty.schemaVersion, 1);
assert.equal(model.validateConfig(empty).valid, false);

const valid = {
  hotel:{name:'Hôtel Démo',city:'Boromo'},
  buildings:[{id:'b1',name:'Bâtiment A',floors:2,rooms:[{number:'101'},{number:'102',type:'Suite',capacity:2}]}],
  facilities:{restaurant:{enabled:true,name:'Le Patio',quantity:1}},
  departments:['reception','housekeeping','reception'],
  operations:{acceptedPayments:['cash','mobile_money','invalid'],checkIn:'14:30',checkOut:'11:00'}
};
const result = model.validateConfig(valid);
assert.equal(result.valid, true, result.errors.join('\n'));
assert.deepEqual(result.totals,{buildings:1,rooms:2,floors:2});
assert.deepEqual(result.config.departments,['reception','housekeeping']);
assert.deepEqual(result.config.operations.acceptedPayments,['cash','mobile_money']);
assert.equal(result.config.facilities.restaurant.enabled,true);
assert.equal(result.config.facilities.pool.enabled,false);

const duplicate = structuredClone(valid);
duplicate.buildings[0].rooms.push({number:'101'});
assert.equal(model.validateConfig(duplicate).valid,false);
assert.ok(model.validateConfig(duplicate).errors.some(e=>e.includes('double')));

const unsafe = model.normalizeConfig({buildings:[{name:'A',floors:999,rooms:[{number:'1',capacity:99,nightlyRate:-5}]}]});
assert.equal(unsafe.buildings[0].floors,100);
assert.equal(unsafe.buildings[0].rooms[0].capacity,20);
assert.equal(unsafe.buildings[0].rooms[0].nightlyRate,0);
console.log('✓ Modèle onboarding : validation, normalisation, capacités et doublons');
