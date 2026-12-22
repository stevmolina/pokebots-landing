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
    for (const id of ['install','choose','footer-download','downloads','compat','others','iPhone','Android',...Object.keys(formats)]) {
      const tag = html.match(new RegExp('<[^>]+ id="'+id+'"[^>]*>'))[0];
      elements[id] = {
        href:tag.match(/href="([^"]+)"/)?.[1],
        hidden:tag.includes(' hidden'),
        classList:{add(name){elements[id].className = name;}},
        querySelector(){return {textContent:'Requirements'};},
        addEventListener(type, cb){this[type] = cb;},
        removeEventListener(type, cb){if(this[type] === cb) delete this[type];},
        setAttribute(name, val){this[name] = val;},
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

test('the app links open the phone steps', () => {
  const calls = [];
  const el = id => ({addEventListener(){}, setAttribute(name){calls.push(id+' '+name);},
    classList:{add(name){calls.push(id+' '+name);}}, showModal(){calls.push(id+' open');}});
  runInNewContext(source, {navigator:{platform:'Other'}, location:{hash:'#android'}, document:{getElementById:el}});
  assert.deepEqual(calls, ['Android aria-current','downloads phones','downloads open']);
});
