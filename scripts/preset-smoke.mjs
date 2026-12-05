import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { streamFixture } from './provider-fixtures.ts';

const cases = [
  ['OpenAI', 'openai-responses', 'https://api.openai.com/v1', '/v1/responses', 'gpt-6.1-terra'],
  ['Anthropic', 'anthropic-messages', 'https://api.anthropic.com', '/v1/messages', 'claude-haiku-5-5'],
  ['DeepSeek', 'openai-responses', 'https://api.deepseek.com', '/responses', 'deepseek-flash'],
];
for (const [provider, protocol, base, path, model] of cases) {
  const dir = await mkdtemp(join(tmpdir(), 'jobtarget-preset-'));
  let calls = 0, denied = false, listings = 0;
  const perModel = new Map();
  const server = createServer(async (req, res) => {
    try {
      if(provider==='Anthropic' && req.method==='GET'){
        assert.equal(req.headers['x-api-key'],'fixture');
        assert.ok(req.headers['anthropic-version']);
        if(req.url==='/v1/models')res.end(JSON.stringify({data:[{id:model}],has_more:true,last_id:model}));
        else {assert.equal(req.url,'/v1/models?after_id='+model);res.end(JSON.stringify({data:[{id:'fixture-page-2',max_input_tokens:180000,max_tokens:20000}],has_more:false}));}
        return;
      }
      if (provider === 'DeepSeek' && req.method === 'GET') {
        assert.equal(req.url,'/models'); res.end(JSON.stringify({data:[{id:model}]})); return;
      }
      if (provider === 'OpenAI' && req.method === 'GET') {
        assert.equal(req.url, '/v1/models');
        assert.equal(req.headers.authorization, 'Bearer fixture');
        listings++;
        if (listings === 2) { res.writeHead(403); res.end('{}'); return; }
        const ids = [model, model, listings === 1 ? 'fixture-retired' : 'fixture-chat',
          ...Array.from({length:64}, (_, i) => 'catalog-' + i)];
        res.writeHead(200, {'content-type':'application/json'});
        res.end(JSON.stringify({object:'list', data:ids.map(id=>id==='fixture-chat'?{id,context_length:96000,top_provider:{max_completion_tokens:6144}}:id===model?{id,context_length:88888}:{id})}));
        return;
      }
      assert.equal(req.url, path);
      assert.equal(protocol === 'anthropic-messages' ? req.headers['x-api-key'] : req.headers.authorization,
        protocol === 'anthropic-messages' ? 'fixture' : 'Bearer fixture');
      let raw = '';
      for await (const part of req) raw += part;
      const body = JSON.parse(raw);
      assert.ok(body.model === model || provider === 'OpenAI' && body.model === 'fixture-chat');
      assert.equal(body.stream, true);
      if (provider === 'DeepSeek') {
        assert.equal(body.include, undefined);
        if (!denied) { denied = true; res.writeHead(401); res.end('{}'); return; }
      }
      calls++;
      const round = (perModel.get(body.model) ?? 0) + 1;
      perModel.set(body.model, round);
      const proofTool = body.tools?.some(t => t.name === 'capability_probe');
      if (round <= 2) assert.ok(proofTool);
      let answer;
      if (round === 2) {
        const last = (body.input ?? body.messages).at(-1);
        answer = JSON.parse(last.output ?? last.content[0].content).proof;
        assert.match(answer, /^proof-/);
      } else if (round > 2) {
        answer = '预设聊天成功';
      }
      res.writeHead(200, {'content-type':'text/event-stream'});
      res.end(await streamFixture(protocol, answer).text());
    } catch (e) { console.error(e); res.destroy(); process.exitCode = 1; }
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  try {
    const app = spawn(resolve(process.env.JT_SMOKE_BINARY ?? 'src-tauri/target/debug/jobtarget'), [], {
      env: {...process.env, JT_TEST_MODE: 'preset-' + provider, JT_TEST_DIR: dir, JT_PRESET_PORT: String(server.address().port)},
      stdio: 'inherit', timeout: 65000,
    });
    assert.equal(await new Promise((ok, fail) => {app.on('error', fail); app.on('exit', ok);}), 0);
    assert.ok(calls >= 3);
    const db = new DatabaseSync(join(dir, 'models.sqlite'), {readOnly:true});
    try {
      const rows = db.prepare('SELECT name,model,base_url,capabilities_tested_at FROM model_profiles').all();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].base_url, base);
      assert.ok(rows[0].capabilities_tested_at);
      assert.equal(rows[0].model, model);
      if (provider === 'OpenAI') {
        assert.equal(listings, 3);
        const catalog = JSON.parse(db.prepare('SELECT model_ids FROM openai_catalogs').get().model_ids);
        assert.equal(catalog.length, 66);
        assert.ok(catalog.includes('fixture-chat') && !catalog.includes('fixture-retired'));
        assert.equal(perModel.get(model), 2);
        assert.ok(perModel.get('fixture-chat') >= 3);
      }
    } finally { db.close(); }
    console.log(provider, 'preset OK');
  } finally {server.closeAllConnections(); server.close();}
}

// Upgrade a saved v6 connection, then reopen offline using the same isolated database.
{
  const dir = await mkdtemp(join(tmpdir(), 'jobtarget-catalog-upgrade-'));
  const db = new DatabaseSync(join(dir, 'models.sqlite'));
  db.exec(await readFile('src-tauri/src/model-schema.sql', 'utf8'));
  db.prepare('INSERT INTO model_profiles(id,name,protocol,base_url,model,version,credential,capabilities_tested_at) VALUES(?,?,?,?,?,?,?,?)')
    .run('old','OpenAI','openai-responses','https://api.openai.com/v1','default',4,Buffer.from('fixture'),'2025-01-01');
  db.exec(`INSERT INTO model_variants VALUES ('v','old','manual-model',NULL,'2025-01-01','{"efforts":["high"],"fast":true}');
    INSERT INTO model_contexts VALUES('old','manual-model',32000)`);
  db.close();
  let listings = 0;
  const server = createServer((req,res) => {
    listings++;
    assert.equal(req.method,'GET');
    assert.equal(req.url,'/v1/models');
    assert.equal(req.headers.authorization,'Bearer fixture');
    res.end(JSON.stringify({object:'list',data:[{id:'new-catalog-model'}]}));
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const port = String(server.address().port);
  const launch = async () => {
    const app = spawn(resolve(process.env.JT_SMOKE_BINARY ?? 'src-tauri/target/debug/jobtarget'), [], {
      env:{...process.env, JT_TEST_MODE:'preset-saved-OpenAI', JT_TEST_DIR:dir, JT_PRESET_PORT:port},
      stdio:'inherit', timeout:65000,
    });
    assert.equal(await new Promise((ok,fail)=>{app.on('error',fail);app.on('exit',ok)}),0);
  };
  try { await launch(); assert.equal(listings,1); }
  finally { server.closeAllConnections(); await new Promise(ok=>server.close(ok)); }
  await launch();
  console.log('Saved OpenAI connection and offline catalog OK');
}
