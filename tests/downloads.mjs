// Run with node --test tests/downloads.mjs. Test the actual script and links.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = html.match(/<script id="desktop-downloads">([\s\S]+?)<\/script>/)[1];
const x64 = {architecture:'x86', bitness:'64'};
const arm = {architecture:'arm', bitness:'64'};
const mac = {...arm, platformVersion:'14.1'};
const formats = {Mac:'arm64.dmg', Windows:'win-x64.exe', Linux:'linux-x64.deb'};

for (const [label, platform, cpu, buttonOS, direct, extra] of [
  ['Apple silicon', 'macOS', mac, 'Mac', true],
  ['Intel Mac', 'macOS', x64],
  ['old macOS', 'macOS', {...arm, platformVersion:'12.6'}],
  ['Mac without version', 'macOS', arm, 'Mac'],
  ['Safari hides chip', 'MacIntel', null, 'Mac'],
  ['iPad desktop mode', 'MacIntel', null, 'iPhone', false, {maxTouchPoints:5}],
  ['iPhone', 'iPhone', null, 'iPhone', false, {userAgent:'iPhone'}],
  ['Windows x64', 'Windows', x64, 'Windows', true],
  ['Windows ARM', 'Windows', arm],
  ['Windows 32-bit', 'Windows', {...x64, bitness:'32'}],
  ['Windows hidden CPU', 'Win32', null, 'Windows'],
  ['Linux x64, unknown distribution', 'Linux', x64, 'Linux'],
  ['Linux ARM', 'Linux', arm],
  ['Linux ARM without hints', 'Linux aarch64', null],
  ['ChromeOS', 'Linux', x64, null, false, {userAgent:'CrOS'}],
  ['Android', 'Linux', x64, 'Android', false, {userAgent:'Android'}],
  ['blocked hints', 'Linux', 'denied', 'Linux'],
  ['unknown', 'Other', x64],
]) {
  test(label, async () => {
    const navigator = {platform,...extra};
    if (cpu) navigator.userAgentData = {platform, async getHighEntropyValues(){
      if (cpu === 'denied') throw Error('denied');
      return cpu;
    }};
    const elements = {};
    for (const id of ['install','choose','footer-download','downloads','compat','others','iPhone','Android','get-iphone','get-android','on-phone',...Object.keys(formats)]) {
      const tag = html.match(new RegExp('<[^>]+ id="'+id+'"[^>]*>'))[0];
      elements[id] = {
        href:tag.match(/href="([^"]+)"/)?.[1],
        hidden:tag.includes(' hidden'),
        classList:{add(name){elements[id].className = name;}, remove(){elements[id].className = undefined;}},
        querySelector(){return {textContent:'Requirements'};},
        addEventListener(type, cb){this[type] = cb;},
        removeEventListener(type, cb){if(this[type] === cb) delete this[type];},
        setAttribute(name, val){this[name] = val;},
        removeAttribute(name){delete this[name];},
      };
    }
    runInNewContext(source, {navigator, location:{hash:''}, document:{getElementById:id=>elements[id]}});
    await new Promise(resolve=>setImmediate(resolve));
    const {install,choose} = elements;
    const phone = ['iPhone','Android'].includes(buttonOS);
    // The dialog opens on the device in use; "Other devices" shows the rest.
    assert.equal(elements.downloads.className, phone || direct ? 'phones' : undefined);
    if (phone || direct) assert.equal(elements[buttonOS]['aria-current'], 'true');
    assert.equal(install.textContent, buttonOS ? 'Install for '+buttonOS : undefined);
    assert.equal(choose.hidden, !direct);
    assert.equal(elements['on-phone'].hidden, phone);
    const links = [elements['footer-download'], direct ? choose : install];
    for (const link of links) {
      let prevented = false;
      const event = { preventDefault(){prevented=true;} };
      link.click(event);
      assert.equal(prevented, false);
      let opened = 0;
      elements.downloads.showModal = () => opened++;
      link.click(event);
      assert.equal(prevented, true);
      assert.equal(opened, 1);
      delete elements.downloads.showModal;
    }
    if (direct) {
      assert.ok(install.href.endsWith(formats[buttonOS]));
      assert.equal(install.click, undefined);
      assert.equal(elements[buttonOS]['aria-current'], 'true');
    } else {
      assert.equal(install.href, '#downloads');
      assert.equal(typeof install.click, 'function');
    }
  });
}

function page(hash, extra = {}) {
  const elements = {};
  const el = id => elements[id] ??= {current:false, opened:0,
    addEventListener(type, cb){this[type] = cb;}, removeEventListener(){},
    setAttribute(name){if (name === 'aria-current') this.current = true;},
    removeAttribute(){this.current = false;},
    querySelector(){return {textContent:'Requirements'};},
    classList:{add(){elements[id].focused = true;}, remove(){elements[id].focused = false;}},
    showModal(){this.opened++;}};
  const navigator = {platform:'macOS', userAgentData:{platform:'macOS', async getHighEntropyValues(){return mac;}}, ...extra};
  runInNewContext(source, {navigator, location:{hash}, document:{getElementById:el}});
  const shown = () => ['iPhone','Android','Mac','Windows','Linux'].filter(id => el(id).current);
  return {el, shown};
}

for (const [hash, id] of [['#android','Android'], ['#iphone','iPhone']]) {
  test(hash + ' opens only its own steps, also after the computer is known', async () => {
    const {el, shown} = page(hash);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(el('downloads').opened, 1);
    assert.equal(el('downloads').focused, true);
    assert.deepEqual(shown(), [id]);
  });
}

test('the phone links on a computer show one phone, then the computer again', async () => {
  const {el, shown} = page('');
  await new Promise(resolve=>setImmediate(resolve));
  el('get-android').click({preventDefault(){}});
  assert.deepEqual(shown(), ['Android']);
  el('footer-download').click({preventDefault(){}});
  assert.deepEqual(shown(), ['Mac']);
});

test('a link for another phone does not replace the device of the visitor', async () => {
  const {el, shown} = page('#android', {userAgent:'iPhone', userAgentData:undefined});
  assert.deepEqual(shown(), ['Android']);
  el('footer-download').click({preventDefault(){}});
  assert.deepEqual(shown(), ['iPhone']);
});

test('a choice before the computer check ends stays', async () => {
  const {el, shown} = page('');
  el('get-android').click({preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(shown(), ['Android']);
});
