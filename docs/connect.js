'use strict';
const byId = id => document.getElementById(id);
const language = byId('lang');
const preferred = new URLSearchParams(location.search).get('lang') || navigator.language.slice(0,2);
language.value = languageColumns.includes(preferred) ? preferred : 'en';
const translate = key => labels[key][languageColumns.indexOf(language.value)];

function preview() {
  const minutes = byId('minutes').value.trim();
  const raw = byId('rate').value.trim().replace(',', '.');
  const currency = byId('currency').value;
  const client = byId('client').value.trim();
  const description = byId('service').value.trim();
  const output = byId('result');
  const disable = why => {
    byId('message').textContent = translate(why);
    byId('export').disabled = true;
    return null;
  };
  output.textContent = '—';
  if (!/^\d{1,6}$/.test(minutes) || Number(minutes) < 1 || Number(minutes) > 600000 ||
      !/^\d{1,7}(\.\d{1,2})?$/.test(raw) || !['CZK','EUR'].includes(currency)) return disable('invalid');
  const [whole, fraction=''] = raw.split('.');
  const hourlyMinor = Number(whole)*100 + Number(fraction.padEnd(2,'0'));
  const amountMinor = Number((BigInt(minutes)*BigInt(hourlyMinor)+30n)/60n);
  if (hourlyMinor > 100000000 || amountMinor > 10000000000) return disable('invalid');
  output.textContent = new Intl.NumberFormat(language.value, {style:'currency', currency, minimumFractionDigits:2}).format(amountMinor / 100);
  if (!client || !description) return disable('wait');
  if (client.length > 180 || description.length > 300 || /[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(client+description)) return disable('plain');
  byId('export').disabled = false;
  byId('message').textContent = translate('ready');
  return {format:'kerfine.work.v1', client, description, currency, minutes:Number(minutes), hourlyMinor, amountMinor};
}
function render() {
  document.documentElement.lang = language.value;
  document.title = 'KERFINE Connect · ' + translate('calc');
  for (const element of document.querySelectorAll('[data-t]')) element.textContent = translate(element.dataset.t);
  byId('service').placeholder = translate('sample');
  preview();
}
language.addEventListener('change', render);
for (const id of ['minutes','rate','currency','client','service']) byId(id).addEventListener('input', preview);
byId('export').addEventListener('click', () => {
  const brief = preview();
  if (!brief) return;
  const file = new Blob([JSON.stringify(brief,null,2)+'\n'], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = 'work.kerfine.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});
render();
