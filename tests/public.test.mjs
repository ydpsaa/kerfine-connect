import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { parseWorkBrief } from '../sdk/index.mjs';

const doc = name => new URL('../docs/' + name, import.meta.url);
const read = name => readFileSync(doc(name), 'utf8');
const html = read('index.html');
const js = read('languages.js') + '\n' + read('connect.js');

function page(lang) {
  const elements = {};
  const data = [...html.matchAll(/data-t="([^"]+)"/g)].map(([, t]) => ({ dataset: { t } }));
  for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
    elements[id] = { value:'', addEventListener(name, fn) { this[name] = fn; } };
  }
  for (const id of ['minutes', 'rate']) {
    elements[id].value = html.match(new RegExp('id="'+id+'"[^>]*value="(\\d+)"'))[1];
  }
  elements.currency.value = 'CZK';
  const saves = [];
  let blob;
  const document = {
    documentElement: {}, getElementById: id => elements[id], querySelectorAll: () => data,
    body: { appendChild() {} },
    createElement() { return { click() { saves.push({ blob, filename: this.download }); }, remove() {} }; },
  };
  runInNewContext(js, {
    document, navigator: { language: 'en-US' }, location: { search:'?lang=' + lang },
    URLSearchParams, Blob, setTimeout() {}, URL: { createObjectURL(value) { blob = value; return 'blob:local'; } },
  });
  assert.ok(data.length > 40 && data.every(e => e.textContent?.trim()));
  return { elements, document, saves };
}

for (const lang of ['cs','en','uk','ru']) {
  test(lang + ' — local downloads round-trip through the SDK', async () => {
    const { elements: e, saves, document } = page(lang);
    assert.equal(document.documentElement.lang, lang);
    assert.ok(e.export.disabled);
    assert.equal(e.result.textContent.replace(/\D/g, ''), '102917');
    e.client.value = 'Demo Studio';
    e.service.value = 'Product photography';
    e.service.input();
    assert.equal(e.export.disabled, false);
    e.export.click();
    e.currency.value = 'EUR';
    e.minutes.value = '30';
    e.rate.value = '12,01';
    e.rate.input();
    e.export.click();
    assert.equal(saves.length, 2);
    for (const [i, file] of saves.entries()) {
      assert.equal(file.filename, 'work.kerfine.json');
      const brief = JSON.parse(await file.blob.text());
      assert.deepEqual(brief, parseWorkBrief(brief));
      assert.equal(brief.currency, i ? 'EUR' : 'CZK');
      assert.equal(brief.amountMinor, i ? 601 : 102917);
    }
    for (const [id, value] of [['rate','1.009'],['rate','-8'],['minutes','0'],['minutes','600001'],['client','<b>'],['service',' ']]) {
      const previous = e[id].value;
      e[id].value = value;
      e[id].input();
      assert.ok(e.export.disabled);
      e.export.click();
      e[id].value = previous;
    }
    assert.equal(saves.length, 2);
  });
}

test('self-contained site, no API access and valid local links', () => {
  assert.equal(page('unknown').document.documentElement.lang, 'en');
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest|sendBeacon\(|localStorage|document\.cookie/);
  for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (url.startsWith('#')) assert.ok(html.includes('id="' + url.slice(1) + '"'), url);
    else if (url.startsWith('https:')) assert.ok(url.startsWith('https://github.com/ydpsaa/kerfine-connect'), url);
    else assert.ok(existsSync(doc(url)), url);
  }
  for (const name of ['README.md','API.md','SECURITY.md','sdk/README.md','skills/README.md','examples/README.md','sdk/integrations/README.md']) {
    const url = new URL('../' + name, import.meta.url);
    for (const [, target] of readFileSync(url,'utf8').matchAll(/\]\(([^)]+)\)/g)) {
      if (!target.startsWith('https:')) assert.ok(existsSync(new URL(target, url)), name + ' ' + target);
    }
  }
});

test('public API reference only describes the six billing paths and uses a placeholder', () => {
  const spec = JSON.parse(read('openapi.json'));
  assert.equal(spec.info.version,'1.3.0');
  assert.equal(spec.servers[0].url,'https://example.invalid/api/v1');
  assert.equal(Object.keys(spec.paths).length, 6);
  assert.ok(Object.keys(spec.paths).every(p => p.startsWith('/billing/')));
  for (const [, ref] of JSON.stringify(spec).matchAll(/"\$ref":"#\/([^"]+)"/g)) {
    assert.ok(ref.split('/').reduce((s, key) => s?.[key], spec), ref);
  }
});

test('published skill download checksums match', () => {
  const lines = read('downloads/SHA256SUMS').trim().split('\n');
  assert.equal(lines.length, 3);
  for (const line of lines) {
    const [checksum, name] = line.split('  ');
    assert.ok(html.includes('href="downloads/' + name + '"'));
    assert.equal(createHash('sha256').update(readFileSync(doc('downloads/'+name))).digest('hex'), checksum);
  }
});
