const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../public/js/item.js'), 'utf8');

function setup(withObserver) {
  let callback, disconnected = false, observed = null;
  class Observer {
    constructor(fn) { callback = fn; }
    observe(frame) { observed = frame; }
    disconnect() { disconnected = true; }
  }
  const window = withObserver ? { IntersectionObserver: Observer } : {};
  const context = vm.createContext({ window, IntersectionObserver: Observer, document: { addEventListener() {} } });
  vm.runInContext(script, context);
  const frame = new EventTarget();
  let starts = 0;
  context.deferReaderPreview(frame, '/api/render-html/example', () => starts++);
  return { frame, intersect: visible => callback([{ isIntersecting: visible }]),
    starts: () => starts, disconnected: () => disconnected, observed: () => observed };
}

test('preview waits for visibility and loads only once', () => {
  const state = setup(true);
  assert.equal(state.frame.src, undefined);
  assert.equal(state.observed(), state.frame);
  state.intersect(false);
  assert.equal(state.starts(), 0);
  state.intersect(true);
  state.frame.dispatchEvent(new Event('request-reader-preview'));
  assert.equal(state.frame.src, '/api/render-html/example');
  assert.equal(state.starts(), 1);
  assert.equal(state.disconnected(), true);
});

test('contents request opens preview immediately and older browsers still work', () => {
  const state = setup(true);
  state.frame.dispatchEvent(new Event('request-reader-preview'));
  assert.equal(state.starts(), 1);
  assert.equal(state.disconnected(), true);
  assert.equal(setup(false).starts(), 1);
});

test('fullscreen reader works with unavailable storage and progress without headings', () => {
  const elements = {};
  const listeners = {};
  const frameWindow = {
    innerHeight: 500, scrollY: 250,
    addEventListener(name, fn) { listeners[name] = fn; }
  };
  elements['reader-iframe'] = {
    style: {}, contentWindow: frameWindow,
    contentDocument: {
      readyState: 'complete', location: { href: '/book' },
      querySelectorAll: () => [], documentElement: { scrollHeight: 1500 }
    },
    addEventListener() {}
  };
  elements['reading-progress-bar'] = { style: {} };
  elements['btn-line-height'] = { addEventListener(_, fn) { this.click = fn; } };
  const context = {
    document: {
      addEventListener() {}, getElementById: id => elements[id], querySelectorAll: () => []
    },
    window: {}, requestAnimationFrame: fn => fn(),
    localStorage: {
      getItem: () => '{"lineHeightIdx":0.5}',
      setItem() { throw new Error('Storage disabled'); }
    },
    getMaterialFileUrl: () => '/book', recordReadHistory() {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/reader.js'), 'utf8'), context);
  context.initFullscreenReader({ htmlFile: 'book.html' });
  assert.equal(elements['reading-progress-bar'].style.width, '25.0%');
  frameWindow.scrollY = 1000;
  listeners.scroll();
  assert.equal(elements['reading-progress-bar'].style.width, '100.0%');
  elements['btn-line-height'].click();
  assert.match(elements['btn-line-height'].textContent, /واسع/);
});

test('data saver waits for a deliberate preview request even when visible', () => {
  const button = new EventTarget();
  button.remove = () => { button.removed = true; };
  const frame = Object.assign(new EventTarget(), { parentElement: {}, before(el) { this.trigger = el; } });
  const context = vm.createContext({
    window: { navigator: { connection: { saveData: true } } },
    document: { addEventListener() {}, createElement: () => button }
  });
  vm.runInContext(script, context);
  let starts = 0;
  context.deferReaderPreview(frame, '/book.html', () => starts++);
  assert.equal(frame.src, undefined);
  assert.equal(frame.hidden, true);
  frame.trigger.dispatchEvent(new Event('click'));
  frame.dispatchEvent(new Event('request-reader-preview'));
  assert.equal(starts, 1);
  assert.equal(frame.src, '/book.html');
  assert.equal(frame.hidden, false);
  assert.equal(button.removed, true);
});

test('a temporary item API failure keeps the visitor on the material page', async () => {
  const window = { location: { href: '/item.html?id=example' } };
  let notice;
  const context = vm.createContext({
    window, document: { addEventListener() {} },
    fetch: async () => ({ ok: false, status: 503 }),
    setTimeout: callback => callback(),
    console: { error() {} },
    showToast: message => { notice = message; }
  });
  vm.runInContext(script, context);
  await context.loadItemDetails('example');
  assert.match(notice, /أعد تحميل الصفحة/);
  assert.equal(window.location.href, '/item.html?id=example');
});

test('scrolling past Drive does not load it and explicit actions share one preview', () => {
  const button = new EventTarget();
  button.remove = () => {};
  const frame = new EventTarget();
  frame.parentElement = {};
  frame.before = el => assert.equal(el, button);
  const context = vm.createContext({
    window: {}, document: { addEventListener() {}, createElement: () => button }
  });
  vm.runInContext(script, context);
  let starts = 0;
  context.deferReaderPreview(frame, '/api/render-html/doc?v=1', () => starts++);
  assert.equal(frame.hidden, true);
  assert.equal(frame.src, undefined);
  button.dispatchEvent(new Event('click'));
  frame.dispatchEvent(new Event('request-reader-preview'));
  assert.equal(frame.hidden, false);
  assert.equal(frame.src, '/api/render-html/doc?v=1');
  assert.equal(starts, 1);
});

const wird = require('../public/js/wird.js');
test('daily goals count once, preserve earned days, and roll over at local midnight', () => {
  const state = wird.read();
  const date = new Date(2026,11,31,23,59);
  assert.equal(wird.update(state,date,59,5),false);
  assert.equal(state.active,0);
  assert.equal(wird.update(state,date,241),true);
  assert.equal(wird.update(state,date,5,20),false);
  assert.equal(state.days[0].completedGoal,5);
  assert.equal(state.wins,1);
  assert.equal(state.active,1);
  assert.equal(wird.day(date,1),20270101);
  assert.equal(wird.update(state,new Date(2027,0,1),301),false);
  assert.equal(state.active,2);
  assert.equal(state.wins,1);
  assert.equal(state.total,606);
});

test('reading history keeps seven days and lifetime awards without retaining document ids', () => {
  const state = wird.read();
  for (let i=1; i<=15; i++) wird.update(state,new Date(2026,4,i),600);
  assert.equal(state.days.length,7);
  assert.equal(state.days[0].id,20260509);
  assert.equal(state.active,15);
  assert.equal(state.wins,15);
  assert.equal(state.total,9000);
});

test('reader counts only focused chapters and pauses after inactivity', () => {
  let tick, now=1000000, stored;
  const document = {currentScript:{hasAttribute:()=>true},body:{dataset:{v:'home'}},
    hasFocus:()=>true,addEventListener(){}};
  const window = {addEventListener(){}};
  window.top=window;
  class Clock extends Date { static now(){return now;} }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/js/wird.js'),'utf8'),{
    document,window,Date:Clock,setInterval(fn){tick=()=>{now+=5000;fn();};},
    localStorage:{getItem:()=>stored,setItem:(k,v)=>{stored=v;}}
  });
  tick();
  assert.equal(stored,undefined);
  document.body.dataset.v='read';
  tick();
  assert.equal(JSON.parse(stored).total,5);
  document.hidden=true;
  tick();
  document.hidden=false;
  document.hasFocus=()=>false;
  tick();
  document.hasFocus=()=>true;
  now+=120000;
  tick();
  tick();
  assert.equal(JSON.parse(stored).total,5);
});

test('custom goals accept Arabic, Persian and Latin minutes and reject invalid input', () => {
  for (const goal of ['٣٥', ' ۳۵ ', '35']) assert.equal(wird.parseGoal(goal),35);
  for (const goal of ['1441','0','-3','١.٥','1e2','']) assert.equal(wird.parseGoal(goal),null);
  const data=wird.read();
  wird.update(data,Date.now(),300,5);
  wird.update(data,Date.now(),0,35);
  assert.equal(data.goal,35);
  assert.equal(data.wins,1);
  assert.equal(data.days[0].seconds,300);
});

test('mobile rotation uses the host screen and closes only fullscreen it entered on failure', async () => {
  const calls = [];
  const events = {};
  const button = { setAttribute() {}, addEventListener(name, fn) { events[name] = fn; } };
  let rotated = false;
  let expanded = false;
  const hostDoc = {
    createElement: () => ({remove() { expanded = false; }}),
    head: {append(style) {
      assert.ok(style.textContent.includes('width:412px!important;height:796px!important'));
      assert.doesNotMatch(style.textContent, /rotate\(/);
      expanded = true;
    }},
    fullscreenEnabled: true,
    addEventListener(name, fn) { events[name] = fn; },
    async exitFullscreen() { this.fullscreenElement = null; events.fullscreenchange(); }
  };
  const frame = { setAttribute() {}, removeAttribute() {}, async requestFullscreen() { hostDoc.fullscreenElement = frame; } };
  const orientation = {
    type: 'portrait-primary',
    async lock(mode) { calls.push(mode); this.type = mode + '-primary'; },
    unlock() { calls.push('unlock'); }
  };
  const context = {
    document: {
      createElement: () => ({setAttribute(){},append(){},replaceWith(){},remove(){ rotated=false; },scrollTop:0,scrollTo(){}}),
      body:{append(){}}, createDocumentFragment:()=>({}),
      head:{append(style) {
        assert.match(style.textContent, /rotate\(90deg\)/);
        assert.ok(style.textContent.includes('width:796px!important;height:412px!important'));
        rotated = true;
      }},
      getElementById: () => button, querySelectorAll: () => [], scrollingElement: {scrollTop:0,scrollHeight:200,clientHeight:100,scrollTo() {}} },
    window: {
      frameElement: frame, addEventListener() {},
      parent: { visualViewport:{width:412,height:796,addEventListener() {}}, addEventListener() {}, document: hostDoc, screen: { orientation }, matchMedia: () => ({matches:false}) }
    },
    setTimeout() {}, clearTimeout() {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/js/reader-rotate.js'), 'utf8'), context);
  await events.click();
  assert.equal(hostDoc.fullscreenElement, frame);
  await events.click();
  await hostDoc.exitFullscreen();
  assert.deepEqual(calls, ['landscape', 'portrait', 'unlock']);
  orientation.lock = async () => { throw Error('unsupported'); };
  await events.click();
  assert.equal(hostDoc.fullscreenElement, null);
  assert.equal(expanded, true);
  assert.equal(rotated, true);
  await events.click();
  assert.equal(expanded, false);
  assert.equal(rotated, false);
  // Some in-app browsers resolve the lock without changing the viewport.
  orientation.lock = async () => {};
  context.setTimeout = (fn, delay) => { if (delay === 600) fn(); };
  await events.click();
  assert.equal(expanded, true);
  assert.equal(rotated, true);
  await events.click();
  assert.equal(expanded, false);
  assert.equal(rotated, false);
  delete orientation.lock;
  assert.equal(button.disabled, false);
  hostDoc.fullscreenElement = frame;
  await events.click();
  assert.equal(hostDoc.fullscreenElement, frame);
});

test('installed preview opens a cached first-party reader at the visible paragraph on a trusted tap', () => {
  const handlers = {};
  const frame = {
    clientHeight: 500, contentWindow: {scrollY: 320},
    contentDocument: {
      getElementById: () => ({addEventListener(name, fn) {handlers[name]=fn;}}),
      querySelector: () => ({id:'c0', querySelectorAll: () => [
        {id:'p1',getBoundingClientRect:()=>({top:-180,bottom:20})},
        {id:'p2',getBoundingClientRect:()=>({top:80,bottom:180})}
      ]})
    },
    addEventListener(name,fn){handlers[name]=fn;}
  };
  const location = {origin:'https://reader.example',href:'https://reader.example/item.html?id=7',assign(url){this.destination=url;}};
  const history = {state:{keep:1},replaceState(state){this.state=state;}};
  const storage = new Map();
  const context = vm.createContext({
    document:{addEventListener(){},referrer:''}, navigator:{},
    window:{matchMedia:()=>({matches:true})}, location,history,URL,innerWidth:412,innerHeight:796,
    sessionStorage:{setItem:(key,value)=>storage.set(key,value)}
  });
  vm.runInContext(script,context);
  context.installPreviewRotation(frame,'https://other.example/api/render-html/doc');
  assert.equal(handlers.load,undefined);
  const src='/api/render-html/doc?annotationSync=v5';
  context.installPreviewRotation(frame,src);
  handlers.load();
  handlers.click({isTrusted:false});
  assert.equal(location.destination,undefined);
  handlers.click({isTrusted:true,preventDefault(){},stopImmediatePropagation(){}});
  assert.equal(location.destination,location.origin+src+'#p2');
  assert.equal(history.state.keep,1);
  assert.equal(history.state.readerPreview.scroll,320);
  assert.equal(JSON.parse(storage.get('md-open-rotated')).source,src);
  assert.equal(context.installPreviewRotation(frame,src),location.destination);
});
