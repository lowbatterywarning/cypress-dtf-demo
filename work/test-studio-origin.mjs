import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { approvalText, quote } from './cypress-local-preview/studio/rules.mjs';

const origin = 'https://cypress-demo.zamfara.org';
const publicHost = new URL(origin).host;

function request(base, route, headers, payload) {
  return new Promise((resolve, reject) => {
    const req = http.request(base + route, { method: payload ? 'POST' : 'GET', headers }, res => {
      let body = '';
      res.setEncoding('utf8').on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(payload && JSON.stringify(payload));
  });
}

for (const hosted of [true, false]) {
  test(hosted ? 'Hosted HTTPS behind the proxy' : 'Local HTTP development', {timeout:30000}, async t => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'studio-origin-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const settings = hosted ? path.join(dir, 'unusable') : dir;
    if (hosted) await writeFile(settings, 'Hosted startup must skip user settings');
    const env = { ...process.env, CYPRESS_PREVIEW_PORT:'0', CYPRESS_PREVIEW_HOST:'127.0.0.1', CYPRESS_STUDIO_SETTINGS_DIR:settings };
    if (hosted) env.CYPRESS_STUDIO_PUBLIC_ORIGIN = origin;
    else delete env.CYPRESS_STUDIO_PUBLIC_ORIGIN;
    const child = spawn(process.execPath, [fileURLToPath(new URL('./test-cypress-pilot.mjs', import.meta.url)), '--preview'], {
      env, windowsHide:true, stdio:['ignore','pipe','inherit']
    });
    const stopped = once(child, 'exit');
    t.after(async () => { child.kill(); await stopped; });
    const base = await Promise.race([
      once(child.stdout, 'data').then(([data]) => data.toString().trim()),
      stopped.then(() => { throw Error('Preview exited before listening'); })
    ]);
    const headers = { host:hosted ? publicHost : new URL(base).host, origin:hosted ? origin : base };
    for (const route of ['/operator','/operator?sleeves=long','/studio/operator.mjs']) {
      assert.equal((await request(base, route, headers)).status, 200);
    }
    for (const model of ['C1717','6014']) {
      const api = '/studio-api/' + model;
      const { catalog, config } = JSON.parse((await request(base, api+'/catalog', headers)).body);
      const variant = catalog.variants.find(v => v.stock && catalog.sizes[v.o[1]]);
      const [color,size] = variant.o;
      const design = {id:'origin-test', revision:1, color, method:'dtf', shared:true, qty:{[size]:1},
        areas:{front:[{type:'text',text:'Test',x:0,y:0,w:1,h:1,rotation:0}]}};
      const payload = { design, approved:{revision:1,text:approvalText}, total:quote(catalog,config,design).total,
        files:{[variant.id]:{front:{proof:'proof.png',production:'print.png'}}} };
      const order = h => request(base, api+'/order', h, payload);
      const accepted = await order(headers);
      assert.equal(accepted.status, 200, accepted.body);
      assert.equal(JSON.parse(accepted.body).quote.total, payload.total);
      assert.equal((await order({host:headers.host})).status, 403);
      assert.equal((await order({...headers, origin:'https://other.example'})).status, 403);
      if (hosted) {
        const id='Font'+'a'.repeat(32);
        const bytes=(await readFile(new URL('./cypress-theme-pilot/assets/Whisper-Regular.ttf',import.meta.url))).toString('base64');
        assert.equal((await request(base,api+'/fonts',headers,{add:{id,filename:'Whisper.ttf',bytes}})).status,200);
        assert.equal(JSON.parse((await request(base,'/studio-api/6014/fonts',headers)).body).fonts[0].bytes,bytes);
        assert.equal((await request(base,api+'/fonts',headers,{remove:id})).status,200);
        assert.equal((await order({...headers, host:'other.example'})).status, 403);
        assert.equal((await order({...headers, origin:'http://'+publicHost})).status, 403);
        assert.equal((await request(base, api+'/settings', {host:new URL(base).host,origin:base},config)).status,403);
      }
      config.notice = "Public demo artwork notice";
      const saved = await request(base, api+'/settings',headers,config);
      assert.equal(saved.status, 200, saved.body);
      assert.equal(JSON.parse((await request(base,api+"/catalog",headers)).body).config.notice,config.notice);
      if (!hosted) assert.deepEqual(JSON.parse(await readFile(path.join(dir,model+'.json'),'utf8')),config);
    }
  });
}
