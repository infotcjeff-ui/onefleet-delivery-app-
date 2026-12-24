import {test} from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {createOption,createRecord,updateRecord,deleteRecord,restoreRecord,getRecord,listFleet,uploadDocument,readMedia} from '../src/lib/fleet-server/store';

const root=mkdtempSync(join(tmpdir(),'onefleet-test-'));
process.env.ONEFLEET_FLEET_DIR=root;
test.after(()=>rmSync(root,{force:true,recursive:true}));
const tenantId=createOption('tenant','Test').id;
const otherTenant=createOption('tenant','Another tenant').id;
const insurer=createOption('insurer','Test insurer');
const base={tenantId,licensePlate:' test123 ',make:'make',model:'model',taxPaid:0};
const vehicleId=createRecord('vehicles',base).row.id;
const vehicle=()=>getRecord('vehicles',vehicleId)!;
const policy={vehicleId,tenantId,provider:insurer.name,insurerId:insurer.id,policyNumber:'001',coverageType:'COMPREHENSIVE',startDate:'2025-01-01',endDate:'2026-01-01',premium:0,excess:0,namedDrivers:['A',' B ','A','']};
const licence={vehicleId,tenantId,licenceType:'Vehicle Licence',issueDate:'2025-01-01',expiryDate:'2026-01-01',fee:0};

test('new vehicle and duplicate plate',()=>{
  assert.equal(vehicle().licensePlate,'TEST123');assert.equal(vehicle().taxPaid,0);
  assert.equal(vehicle().insuranceEndDate,null);assert.equal(vehicle().licenseEndDate,null);
  assert.throws(()=>createRecord('vehicles',base));
});
test('independent policies, zero values, retries and expiry cache',async()=>{
  const requestId=crypto.randomUUID();
  const first=createRecord('insurance',{...policy,requestId}).row;
  assert.equal(createRecord('insurance',{...policy,requestId}).row.id,first.id);
  const later=createRecord('insurance',{...policy,policyNumber:'002',endDate:'2027-12-31'}).row;
  assert.equal(vehicle().insuranceEndDate,'2027-12-31');
  updateRecord('vehicles',vehicleId,{colour:'blue'});
  const changed=updateRecord('insurance',first.id,{notes:'updated'});
  assert.equal(changed.id,first.id);assert.equal(changed.premium,0);assert.equal(changed.excess,0);
  assert.equal(getRecord('insurance',later.id)?.policyNumber,'002');
  const list=await listFleet('insurance',new URLSearchParams({vehicleId}));assert.equal(list.total,2);
  deleteRecord('insurance',later.id);assert.equal(vehicle().insuranceEndDate,'2026-01-01');
  deleteRecord('insurance',first.id);assert.equal(vehicle().insuranceEndDate,null);
  restoreRecord('insurance',first.id);assert.equal(vehicle().insuranceEndDate,'2026-01-01');
  assert.deepEqual(changed.namedDrivers,['A','B']);
});
test('licence periods are inclusive and scoped by type',async()=>{
  const first=createRecord('licence',licence).row;
  assert.equal(first.licenceNumber,null);assert.equal(first.fee,0);
  updateRecord('licence',first.id,{notes:'updated',...licence});
  assert.throws(()=>createRecord('licence',{...licence,issueDate:licence.expiryDate,expiryDate:'2027-01-01'}),/2025-01-01/);
  for(const licenceType of ['Movement Permit','Closed Road Permit'])createRecord('licence',{...licence,licenceType});
  assert.equal((await listFleet('licence',new URLSearchParams({vehicleId}))).total,3);
  deleteRecord('vehicles',vehicleId);restoreRecord('vehicles',vehicleId);
  assert.equal(vehicle().licenseEndDate,licence.expiryDate);
  assert.equal((await listFleet('licence',new URLSearchParams({vehicleId}))).total,3);
});
test('photo association is explicit, document ownership enforced',()=>{
  const data=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
  const photo=uploadDocument({kind:'vehicles',vehicleId,mimeType:'image/png',data});
  assert.equal(vehicle().mainImageId,null);
  assert.equal(updateRecord('vehicles',vehicleId,{mainImageId:photo.id,photoIds:[photo.id]}).mainImageId,photo.id);
  assert.deepEqual(vehicle().photoIds,[photo.id]);
  const other=createRecord('vehicles',{...base,tenantId:otherTenant,licensePlate:'test456'}).row;
  assert.throws(()=>updateRecord('vehicles',other.id,{photoIds:[photo.id],mainImageId:photo.id}));
  assert.throws(()=>createRecord('insurance',{...policy,documentPath:photo.storagePath}));
  const doc=uploadDocument({kind:'insurance',vehicleId,mimeType:'image/png',data});
  assert.throws(()=>createRecord('insurance',{...policy,tenantId:otherTenant,vehicleId:other.id,documentPath:doc.storagePath}));
  const linked=createRecord('insurance',{...policy,documentPath:doc.storagePath}).row;
  assert.equal(linked.documentId,doc.id);assert.equal(updateRecord('insurance',linked.id,{documentPath:null}).documentPath,null);
  assert.deepEqual(Buffer.from(readMedia(doc.id).data),data);
});
test('tenant, date and amount validation',()=>{
  assert.throws(()=>updateRecord('vehicles',vehicleId,{tenantId:otherTenant}));
  assert.throws(()=>createRecord('insurance',{...policy,tenantId:otherTenant}));
  assert.throws(()=>createRecord('insurance',{...policy,startDate:'2025-02-30'}));
  assert.throws(()=>createRecord('insurance',{...policy,premium:1.555}));
  assert.throws(()=>createRecord('insurance',{...policy,ncdPercentage:101}));
  assert.throws(()=>updateRecord('vehicles',vehicleId,{year:1899}));
});
