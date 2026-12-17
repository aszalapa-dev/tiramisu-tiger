const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.resolve(__dirname, '../revendeurs.js'), 'utf8');

function page(reply, changes = {}, valid = true) {
  const values = {
    access_key: 'fictitious', commerce: ' Épicerie exemple ', ville: 'Liège', type: 'Épicerie',
    nom: 'Camille', email: 'camille@example.com', telephone: '', message: 'Bonjour !',
    ...changes
  };
  const handlers = {}, fields = { disabled: true };
  const status = { dataset: {}, focus() {}, scrollIntoView() {} };
  const button = { textContent: 'Envoyer ma demande' }, calls = [];
  let resets = 0;
  const form = {
    elements: {namedItem: name => ({value: values[name]})},
    action: 'https://form.invalid/essai',
    querySelector: () => button,
    querySelectorAll: () => ['commerce', 'ville', 'type', 'nom', 'email', 'message']
      .map(name => ({ value: values[name], focus() {} })),
    addEventListener(type, cb) { handlers[type] = cb; },
    reportValidity: () => valid,
    reset() { resets++; }
  };
  const dom = { '#dealer-form': form, '#dealer-fields': fields, '#form-status': status };
  class Values extends FormData {
    constructor() {
      super();
      assert.equal(fields.disabled, false);
      for (const [k,v] of Object.entries(values)) this.append(k, v);
    }
  }
  vm.runInNewContext(source, {
    document: { querySelector: selector => dom[selector] },
    FormData: Values, AbortController, setTimeout, clearTimeout,
    fetch: async (target, options) => {
      calls.push({target, options});
      return reply(options);
    }
  });
  const submit = async () => {
    let prevented = false;
    await handlers.submit({preventDefault(){ prevented = true; }});
    assert.ok(prevented);
  };
  return {calls,submit,button,fields,status,handlers,resets: () => resets};
}

const accepted = () => ({ ok: true, json: async () => ({ success: true }) });

test('native validity failures do not send or reset the form', async () => {
  const p = page(accepted, { email: 'incorrect' }, false);
  await p.submit();
  assert.equal(p.calls.length, 0);
  assert.equal(p.resets(), 0);
  assert.equal(p.fields.disabled, false);
});

test('one explicit submission, no redirect, no second send, optional phone', async () => {
  const p = page(accepted);
  p.handlers.input();
  assert.equal(p.calls.length, 0);
  const a = p.submit();
  assert.equal(p.fields.disabled, true);
  assert.equal(p.resets(), 0);
  await Promise.all([a, p.submit()]);
  await p.submit();
  assert.equal(p.calls.length, 1);
  const {target, options} = p.calls[0];
  assert.equal(target, 'https://form.invalid/essai');
  assert.equal(options.method, 'POST');
  assert.equal(options.headers.Accept, 'application/json');
  assert.equal(options.redirect, 'error');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.body.get('email'), 'camille@example.com');
  assert.equal(options.body.get('commerce'), 'Épicerie exemple');
  assert.equal(options.body.get('message'), 'Bonjour !');
  assert.equal(options.body.get('telephone'), '');
  assert.equal(options.body.get('access_key'), 'fictitious');
  assert.equal(p.button.disabled, true);
  assert.equal(p.resets(), 1);
  assert.equal(p.status.dataset.state, 'success');
  p.handlers.input();
  assert.equal(p.button.disabled, false);
  assert.equal(p.status.textContent, '');
});

test('no activation or transmission without a form identifier', () => {
  const p = page(accepted, {access_key:''});
  assert.equal(p.fields.disabled, true);
  assert.match(p.status.textContent, /indisponible/);
  assert.equal(p.calls.length, 0);
});

test('the honeypot does not trigger a request', async () => {
  const p = page(accepted, {botcheck:'on'});
  await p.submit();
  assert.equal(p.calls.length, 0);
  assert.equal(p.resets(), 0);
});

test('reject whitespace-only requests without calling any service', async () => {
  for (const key of ['commerce','ville','type','nom','email','message']) {
    const p = page(accepted, {[key]:'  '});
    await p.submit();
    assert.equal(p.calls.length, 0);
    assert.equal(p.fields.disabled, false);
    assert.equal(p.resets(), 0);
  }
});

for (const [name, fail] of Object.entries({
  offline: () => { throw Error('offline'); },
  refused: () => ({ok:true, json:async()=>({success:false})}),
  quota: () => ({ok:false, status:429, json:async()=>({success:true})}),
  malformed: () => ({ok:true, json:async()=>{throw Error('not JSON');}}),
  incomplete: () => ({ok:true, json:async()=>({})}),
  timeout: () => { throw Error('aborted'); }
})) {
  test(name + ' preserves all inputs and allows a manual retry', async () => {
    let first = true;
    const p = page(() => {
      if (!first) return accepted();
      first = false;
      return fail();
    });
    await p.submit();
    assert.equal(p.status.dataset.state, 'error');
    assert.equal(p.resets(), 0);
    assert.equal(p.fields.disabled, false);
    assert.equal(p.calls.length, 1);
    await p.submit();
    assert.equal(p.calls.length, 2);
    assert.equal(p.status.dataset.state, 'success');
    assert.equal(p.resets(), 1);
  });
}
