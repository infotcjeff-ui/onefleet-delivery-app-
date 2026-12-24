import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const cwd = process.cwd(), tmp = mkdtempSync(join(tmpdir(),'gps-'));
try {
 process.chdir(tmp);
 const {saveGps,gpsConfig,InputError}=await import('../src/lib/gps-server.ts');
 writeFileSync('.env.local','OTHER=keep\r\nGPS_808_PASSWORD=test\r\n');
 const config={baseUrl:'https://gps.example.org',account:'demo',password:'A# $TEST!'};
 saveGps(config); assert.deepEqual(gpsConfig(),config);
 saveGps({...config,password:''}); assert.deepEqual(gpsConfig(),config);
 assert.throws(()=>saveGps({...config,baseUrl:'https://other.example.org',password:''}),InputError);
 assert.throws(()=>saveGps({...config,password:'a\nNEW=1'}),InputError);
 assert.ok(readFileSync('.env.local','utf8').startsWith('OTHER=keep\r\n'));
 console.log('GPS settings checks passed');
} finally {process.chdir(cwd);rmSync(tmp,{recursive:true,force:true});}
