// Drive & Seek: boots everything and owns the frame loop.
import * as THREE from 'three';
import RAPIER from 'rapier';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { H, GRAVITY, GROUPS, DRIVERS, clamp } from './config.js?v=mydat5n5';
import { buildCity } from './city.js?v=mydat5n5';
import { buildTrack } from './track.js?v=mydat5n5';
import { Vehicle, STYLES } from './vehicle.js?v=mydat5n5';
import { jokeStyles, setCleanJokes, baseOf } from './jokes.js?v=mydat5n5';
import * as unlocks from './unlocks.js?v=mydat5n5';
import { teach } from './p2p-room.js?v=mydat5n5';
import { Net, defaultsFor } from './net.js?v=mydat5n5';
import { Match } from './match.js?v=mydat5n5';
import { UI } from './ui.js?v=mydat5n5';
import { Input } from './input.js?v=mydat5n5';
import { Audio2 } from './audio.js?v=mydat5n5';
import { BotDriver } from './bots.js?v=mydat5n5';
import { FX, ChaseCam } from './fx.js?v=mydat5n5';
import { Pedestrians } from './peds.js?v=mydat5n5';
import { LensSplat } from './lens.js?v=mydat5n5';
import { PoliceKit } from './police.js?v=mydat5n5';
import * as decalBook from './decals.js?v=mydat5n5';
import { setCleanDrivers } from './vehicle-drivers.js?v=mydat5n5';

const CITY_SEED = 7;
const MAPS = {
  city: { name: 'City', build: buildCity, blurb: 'Alleys, tunnels, traffic and walls you can smash through. Hide, then outrun them.' },
  fernandina: { name: 'Fernandina Beach', build: async (...a) => (await import('./fern.js?v=mydat5n5')).buildFernandina(...a), blurb: 'Downtown on Amelia Island: Centre Street, the harbour and the old depot. City rules.' },
  highway: { name: 'Ten Lane Highway', build: async (...a) => (await import('./hwy.js?v=mydat5n5')).buildHighway(...a), blurb: 'Ten lanes of traffic and no end to the road. Hiders get ten seconds. Weave, blend in, take an exit, do not get caught.' },
  speedway: { name: 'Speedway', build: buildTrack, blurb: 'No hiding, just outrun them. One touch or too much damage and you explode. Land flips to repair.' },
};
const CAMERA_NAMES = { chase: 'Close behind', far: 'Far behind', cockpit: 'Driver’s seat', hood: 'Bonnet', bumper: 'Bumper' };
const UNSTICK_WAIT = 8000, BOOM_MS = 1700;
const SEND_MS = 1000 / 14;
const isTouch = matchMedia('(pointer: coarse)').matches;

// ---------- saved preferences ----------
const prefs = {
  quality: isTouch ? 'low' : 'high', volume: 0.8, invertPitch: false, touchSteer: 'stick', camera: 'chase', style: 0, driver: 0, decals: '', gore: 'red', camShake: 1, camMove: 0.5, lookSpeed: 1, invertLook: false, lookReturn: false, rude: true, chat: true, autoFull: true, padFade: 0.6,
};
try { Object.assign(prefs, JSON.parse(localStorage.getItem('hs-prefs') || '{}')); } catch { /* storage off */ }
const savePrefs = () => { try { localStorage.setItem('hs-prefs', JSON.stringify(prefs)); } catch { /* storage off */ } };

// ---------- shared state ----------
const canvas = document.getElementById('view');
const ui = new UI(document.getElementById('ui') || document.body);
const audio = new Audio2();
const input = new Input(canvas, document.getElementById('ui') || document.body);
teach(Net);
const net = new Net();
const match = new Match(net);

let peds = null, lens = null, mapId = null, mapBusy = false;
let clock = 0, unstickAt = 0, stuckFor = 0;
let ctx, city, fx, cam, composer, eventQueue;
let screen = 'loading';          // what the player is looking at
let paused = false;
let spectate = null;             // id being watched
let dprScale = 1;
let garageView = null;            // the part of the car being decorated
const cars = new Map();          // id -> { id, vehicle, driver, isMe, isBot }
let lastPhase = 'lobby', lastUid = null;
let tagWait = new Map();

const wantedMap = () => (net.lobby && MAPS[match.state.settings?.map || net.lobby.settings?.map] ? (match.state.settings?.map || net.lobby.settings.map) : mapId || 'city');
const onSpeedway = () => mapId === 'speedway';
const inMatch = () => match.state.phase !== 'lobby' && !!net.lobby;
const meId = () => net.lobby?.me ?? null;
const myRow = () => match.state.roster.find((r) => r.id === meId());

// ---------- renderer ----------
function makeRenderer() {
  const q = prefs.quality;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: q !== 'high', powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = q === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  return renderer;
}

function resize() {
  if (!ctx) return;
  const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
  const cap = { low: 1.25, med: 1.5, high: 2 }[ctx.quality];
  const dpr = Math.max(0.6, Math.min(devicePixelRatio || 1, cap) * dprScale);
  ctx.renderer.setPixelRatio(dpr);
  ctx.renderer.setSize(w, h, false);
  composer?.setPixelRatio(dpr);
  composer?.setSize(w, h);
  ctx.camera.aspect = w / Math.max(1, h);
  frameView();
}

// In portrait the thumbs cover the lower screen, so lift the car above them.
function frameView() {
  const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
  // in the garage the menu covers one side, so centre the car in what is left
  if (screen === 'garage') ctx.camera.setViewOffset(w, h, w < h ? 0 : -w * 0.25, w < h ? h * 0.24 : 0, w, h);
  else if (w < h && screen === 'game') ctx.camera.setViewOffset(w, h, 0, h * 0.13, w, h);
  else ctx.camera.clearViewOffset();
}

function makeComposer() {
  if (ctx.quality !== 'high') return null;
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const c = new EffectComposer(ctx.renderer, target);
  c.addPass(new RenderPass(ctx.scene, ctx.camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.5, 1.0), high = bloom.materialHighPassFilter;
  // One invalid pixel would be blurred into a big black square: the glow only takes real, sane numbers.
  high.fragmentShader = high.fragmentShader.replace(/vec4 texel = texture2D\( ?tDiffuse, vUv ?\);/, (m) => m + '\n texel = vec4( mix( vec3( 0.0 ), min( texel.rgb, vec3( 200.0 ) ), lessThan( abs( texel.rgb ), vec3( 60000.0 ) ) ), 1.0 );');
  if (!high.fragmentShader.includes('lessThan')) console.warn('bloom guard missing');
  c.addPass(bloom);
  c.addPass(new OutputPass());
  return c;
}

// ---------- cars ----------
function spawnFor(row, i) {
  const list = (row.spawnTeam || row.startTeam || row.team) === 'red' ? city.spawns.seekers : city.spawns.hiders;
  return list[(row.spawn ?? i) % list.length];
}

// On the highway the hunters are the law: light bar on the roof, siren once the chase is on.
function police(car, on) {
  if (on === !!car.police) return;
  if (on) { if (car.vehicle.mesh) car.police = new PoliceKit(car.vehicle); } else { car.police.dispose(); car.police = null; car.vehicle.siren = false; }
}
const decalsOf = (row) => (row.isBot ? decalBook.packDecals(decalBook.randomDecals(strHash(row.id + row.style))) : row.decals || '');
const strHash = (s) => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
function addCar(row, i) {
  const isBot = !!row.isBot;
  const mode = row.isMe ? 'local' : isBot && net.lobby?.isHost ? 'bot' : 'remote';
  const sp = spawnFor(row, i);
  const vehicle = new Vehicle(ctx, { mode, team: row.team === 'red' ? 'red' : 'blue', style: row.style | 0, driver: row.driver | 0, decals: decalsOf(row), pos: sp.pos, yaw: sp.yaw });
  const car = { id: row.id, vehicle, mode, isMe: !!row.isMe, isBot, driver: null, ghost: false };
  if (mode === 'bot') car.driver = new BotDriver(ctx, city, vehicle, { skill: 0.35 + ((i * 37) % 50) / 100, seed: i + 1 });
  vehicle.on('impact', (e) => {
    if (e.car && car.team === 'blue') { // remember which red car did it
      for (const o of cars.values()) if (o.team === 'red' && !o.boom && o.vehicle.position.distanceToSquared(vehicle.position) < 64) { car.hitBy = o.id; car.hitAt = performance.now(); }
    }
    const p = clamp(e.strength / 25, 0, 1);
    if (p > 0.06) audio.play('impact', { pos: e.point, power: p });
    fx.burst('sparks', e.point, e.normal, p);
    if (p > 0.35) fx.burst('debris', e.point, e.normal, p);
  });
  vehicle.on('land', (e) => {
    const p = clamp(e.speed / 16, 0, 1);
    audio.play('land', { pos: vehicle.position.toArray(), power: p });
    fx.burst('dust', vehicle.position.toArray(), [0, 1, 0], p);
  });
  vehicle.on('launch', (e) => audio.play('launch', { pos: vehicle.position.toArray(), power: e.fit }));
  vehicle.on('repair', () => {
    audio.play('repair', { pos: vehicle.position.toArray(), power: 1 });
    fx.burst('repair', vehicle.position.toArray(), [0, 1, 0], 1);
  });
  vehicle.on('explode', () => {
    const p = vehicle.position.toArray();
    fx.burst('explode', p, [0, 1, 0], 1);
    audio.play('explode', { pos: p, power: 1 });
  });
  if (car.isMe) vehicle.mesh?.joke?.seeThrough(true);
  vehicle.on('flip', (e) => {
    if (!car.isMe) return;
    if (e.kind !== 'spin' && flipsPaid < 10 && match.state.phase === 'seek') { flipsPaid++; earn(unlocks.REWARD.flip); }
    const many = e.count >= 3 ? 'Triple ' : e.count === 2 ? 'Double ' : '';
    const name = { front: 'front flip', back: 'back flip', roll: 'barrel roll', spin: 'spin' }[e.kind] || 'flip';
    const text = many ? many + name : name[0].toUpperCase() + name.slice(1);
    ui.trick?.(e.healed > 0.005 ? `${text}. Boost and ${Math.round(e.healed * 100)}% repair!` : `${text}. Boost!`);
    audio.play('trick', { power: 1 });
  });
  vehicle.on('wrecked', () => { // too much damage on the speedway
    if (car.mode === 'remote' || car.boom || match.state.phase !== 'seek') return;
    if (car.team === 'red') { // seekers just start again from the garage
      car.boom = performance.now() + BOOM_MS;
      vehicle.explode();
      if (car.isMe) ui.banner('Wrecked', 'Back to the garage', 'red', 2200);
      return;
    }
    match.reportWreck(car.id, car.hitBy && performance.now() - car.hitAt < 4000 ? car.hitBy : null);
  });
  vehicle.on('marooned', () => { if (car.isMe && screen === 'game') unstick(); });   // tried both ways for seven seconds: back to the road
  vehicle.on('detach', () => audio.play('glass', { pos: vehicle.position.toArray(), power: 0.6 }));
  fx.addVehicle(vehicle);
  cars.set(row.id, car);
  return car;
}

function removeCar(id) {
  const car = cars.get(id);
  if (!car) return;
  fx.removeVehicle(car.vehicle);
  car.police?.dispose();
  car.vehicle.dispose();
  cars.delete(id);
}
const clearCars = () => [...cars.keys()].forEach(removeCar);

// Bring the cars in the world in line with the roster everyone agrees on.
function syncRoster() {
  if (!city || mapBusy) return;
  if (!inMatch()) { clearCars(); return; }
  if (wantedMap() !== mapId) return; // cars arrive once the map has loaded
  const st = match.state;
  const wanted = new Set(st.roster.map((r) => r.id));
  for (const id of [...cars.keys()]) if (!wanted.has(id)) removeCar(id);
  st.roster.forEach((row, i) => {
    let car = cars.get(row.id);
    const shouldBe = row.isMe ? 'local' : row.isBot && net.lobby?.isHost ? 'bot' : 'remote';
    if (car && car.mode !== shouldBe) { // host moved: take over (or give up) this bot where it stands
      const { x, y, z } = car.vehicle.position;
      const e = new THREE.Euler().setFromQuaternion(car.vehicle.quaternion, 'YXZ');
      removeCar(row.id);
      car = addCar(row, i);
      car.vehicle.respawn([x, y + 0.2, z], e.y);
    }
    if (!car) car = addCar(row, i);
    const team = row.team === 'red' ? 'red' : row.team === 'blue' ? 'blue' : 'grey';
    if (car.boom) return; // turns red when it leaves the garage again
    car.vehicle.mortal = onSpeedway();
    car.vehicle.flipHeal = onSpeedway() || mapId === 'highway' ? 0.25 : 0;   // a landed flip mends a quarter
    car.vehicle.repairLocked = onSpeedway() || (mapId === 'highway' && team !== 'red');   // out there only the hunters may patch themselves up
    car.vehicle.gearing = mapId === 'highway' ? (team === 'red' ? 1.24 : 1.2) : 1;   // tall gears for the open road, a touch taller for the hunters
    car.vehicle.durability = onSpeedway() ? (car.isBot ? 1.8 : 1) : mapId === 'highway' ? (car.isBot ? 0.9 : 0.6) : 1; // bots bump into more things than people do
    const art = decalsOf(row);
    if (car.art !== art) { car.art = art; car.vehicle.setDecals?.(art); }
    if (car.team !== team) { car.team = team; car.vehicle.setTeam(team); }
    police(car, mapId === 'highway' && team === 'red' && row.alive !== false);
    if (car.driver) car.driver.role = team === 'red' ? 'seeker' : 'hider';
    const ghost = row.alive === false;
    if (car.ghost !== ghost) { car.ghost = ghost; car.vehicle.setGhost(ghost); }
  });
}

function startRound() {
  city.resetProps();
  city.resetBreaks?.();
  match.state.roster.forEach((row, i) => {
    const car = cars.get(row.id);
    if (!car || car.mode === 'remote') return;
    const sp = spawnFor(row, i);
    car.boom = 0; car.safe = null;
    car.vehicle.respawn(sp.pos, sp.yaw);
  });
  lens?.clear(); stuckFor = 0;
  tagWait.clear();
  spectate = null;
}

// ---------- match flow ----------
function onPhase() {
  const { phase, uid } = match.state, inGameBefore = lastPhase !== 'lobby';
  if (!city) return;
  if (inMatch() && (mapBusy || wantedMap() !== mapId)) { ensureMap(); return; } // runs again when loaded
  syncRoster();
  const fresh = uid !== lastUid && (phase === 'hide' || phase === 'seek');
  if (fresh) { startRound(); syncBreaks(); }
  if ((phase === 'hide' && lastPhase !== 'hide' && myRow()?.team !== 'red') || (phase === 'seek' && lastPhase !== 'seek' && (onSpeedway() || myRow()?.team === 'red'))) cam?.sweep();
  const row = myRow();
  if (phase === 'hide') {
    go('game');
    if (row?.team === 'red') ui.banner('You seek', 'Wait for the blue cars to scatter', 'red', 3200);
    else ui.banner('You hide', 'Drive. Find somewhere out of sight', 'blue', 3200);
    audio.play('start', { power: 1 });
  } else if (phase === 'seek') {
    if (screen !== 'paused' || fresh) go('game');
    if (fresh && onSpeedway()) {
      ui.banner(row?.team === 'red' ? 'Run them down' : 'Drive for your life', row?.team === 'red' ? 'One touch and they blow up. You can wreck too' : 'One red touch and you explode. Flips repair you', row?.team === 'red' ? 'red' : 'blue', 3000);
      audio.play('go', { power: 1 });
    } else if (lastPhase === 'hide') {
      ui.banner(row?.team === 'red' ? 'Hunt them down' : 'Red cars are loose', row?.team === 'red' ? 'Ram a blue car to catch it' : 'Stay hidden, or outrun them', row?.team === 'red' ? 'red' : 'blue', 2600);
      audio.play('go', { power: 1 });
    }
  } else if (phase === 'over') {
    if (lastPhase === 'seek') payRound();
    ui.results([...match.state.roster].sort((a, b) => b.score - a.score), match.state.winner, !!net.lobby?.isHost);
    go('results');
    audio.play(match.state.winner === row?.team ? 'win' : 'lose', { power: 1 });
  } else if (phase === 'lobby') {
    clearCars();
    if (net.lobby && !net.lobby.solo) { go('lobby'); if (inGameBefore && !net.lobby.isHost) ui.toast('The host ended the game', 'info'); }
    else if (net.lobby?.solo && lastPhase !== 'lobby') { net.leaveLobby(); go('home'); }
  }
  lastPhase = phase; lastUid = uid;
}

match.addEventListener('phase', onPhase);
match.addEventListener('roster', syncRoster);
match.addEventListener('caught', (ev) => {
  if (ev.detail.by === meId() && ev.detail.victim !== meId()) earn(unlocks.REWARD.catch);
  botSays(ev.detail.victim, [16, 17, 20, 23, 30], 0.6); botSays(ev.detail.by, [0, 1, 3, 6, 7], 0.5);
  const { victim, by, blowout, cause } = ev.detail;
  const car = cars.get(victim);
  if (blowout) { blowUp(car, victim, by, cause); return; }
  if (car) {
    const p = car.vehicle.position.toArray();
    fx.burst('tag', p, [0, 1, 0], 1);
    audio.play('caught', { pos: p, power: 1 });
    car.vehicle.mesh?.driver?.react?.('caught');
  }
  if (victim === meId()) {
    ui.tagFlash();
    if (match.state.settings?.mode === 'classic') ui.banner('Caught', 'You can watch the rest of the round', 'red', 2600);
    else ui.banner('Caught', 'You are red now. Go get the others', 'red', 2600);
  } else if (by === meId()) ui.banner('Got one', '', 'red', 1400);
  syncRoster();
});

// Speedway: a caught blue car explodes, then drives out of the garage as a red one.
function blowUp(car, victim, by, cause) {
  if (car && !car.boom) {
    car.boom = performance.now() + BOOM_MS;
    car.vehicle.explode();
  }
  if (victim === meId()) {
    ui.tagFlash();
    ui.banner(cause === 'wreck' ? 'Wrecked' : 'Boom', 'You are red now. Leaving the garage', 'red', 2600);
  } else if (by === meId()) ui.banner('Boom. Got one', '', 'red', 1400);
}
function finishBooms(now) {
  for (const car of cars.values()) {
    if (!car.boom || now < car.boom) continue;
    car.boom = 0; car.safe = null;
    const i = match.state.roster.findIndex((r) => r.id === car.id);
    if (i < 0 || match.state.phase === 'over') continue;
    const sp = spawnFor(match.state.roster[i], i);
    car.vehicle.setTeam('red'); car.team = 'red';
    car.vehicle.respawn(sp.pos, sp.yaw);
    syncRoster();
  }
}

// A red car touching a blue car is a catch. Each client checks the seekers it simulates.
function checkTags(now) {
  if (match.state.phase !== 'seek') return;
  for (const s of cars.values()) {
    if (s.team !== 'red' || s.ghost || s.boom || s.mode === 'remote') continue;
    for (const v of cars.values()) {
      if (v.team !== 'blue' || v.ghost || v.boom) continue;
      if (s.vehicle.position.distanceToSquared(v.vehicle.position) > 49) continue;
      const reach = v.mode === 'remote' ? 0.45 : 0.2;
      if (s.vehicle.obbDistance(v.vehicle) > reach) continue;
      if ((tagWait.get(v.id) || 0) > now) continue;
      tagWait.set(v.id, now + 700);
      match.reportTag(s.id, v.id);
    }
  }
}

// ---------- screens ----------
function go(name, data) {
  if (name !== 'garage') garageView = null;
  screen = name;
  paused = name === 'paused';
  ui.show(name, data);
  input.setEnabled(name === 'game');
  if (name !== 'game') input.freeMouse();
  document.body.dataset.screen = name;
  if (ctx) frameView();
  if (name === 'game' || name === 'results' || name === 'paused') hideGarage();
}

const refreshNet = () => ui.setNet({ status: net.status, lobbies: net.lobbies, name: net.name });
function refreshLobby() {
  const l = net.lobby;
  ui.setLobby(l, l ? match.state.settings || l.settings : null, match.canStart);
}

net.addEventListener('status', refreshNet);
net.addEventListener('lobbies', refreshNet);
net.addEventListener('players', () => { refreshLobby(); ensureMap(); syncRoster(); });
net.addEventListener('lobby', () => { refreshLobby(); ensureMap(); syncRoster(); });
let toldWaiting = false;
net.addEventListener('state', () => ensureMap());
match.addEventListener('roster', () => {
  const waiting = match.state.starting > 0;
  if (waiting && !toldWaiting) ui.toast('Starting as soon as everyone has the map', 'info');
  toldWaiting = waiting; refreshLobby();
});
net.addEventListener('left', (ev) => {
  const why = ev.detail?.reason;
  paused = false; match.paused = false; lastPhase = 'lobby'; lastUid = null;
  clearCars();
  if (why === 'replaced') return; // a new lobby is already opening
  go('home');
  if (why !== 'left') ui.toast(why === 'full' ? 'That lobby filled up.' : 'Lost the connection to that lobby.', 'error');
});
net.addEventListener('cars', (ev) => {
  const car = cars.get(ev.detail.id);
  if (car?.mode === 'remote') car.vehicle.pushNet(ev.detail.net, performance.now());
});

const say = (e) => e?.code !== 'cancelled' && ui.toast({
  not_found: 'No lobby with that code. Check it with your friend.',
  full: 'That lobby is full.',
  unavailable: 'Could not connect to other players. Try another network. Solo still works.',
}[e?.code] || 'Could not connect. Try again in a moment.', 'error');

const onUI = (type, fn) => ui.addEventListener(type, (ev) => { audio.unlock(); fn(ev.detail || {}); });
onUI('solo', async ({ settings }) => {
  try {
    await net.createSolo({ ...defaultsFor(settings?.map), bots: 5, ...settings });
    net.setSelf({ style: prefs.style, driver: prefs.driver, decals: prefs.decals, ready: true, loaded: mapId });
    await ensureMap();
    if (net.lobby?.solo) match.start();
  } catch (e) { say(e); }
});
onUI('create', async (d) => {
  try {
    await net.createLobby({ name: d.name, isPublic: d.isPublic, max: d.max || 8, settings: { ...defaultsFor(d.settings?.map), ...d.settings } });
    net.setSelf({ style: prefs.style, driver: prefs.driver, decals: prefs.decals, ready: true, loaded: mapId });
    refreshLobby(); go('lobby');
  } catch (e) { say(e); }
});
async function joinCode(code) {
  try {
    await net.joinLobby(String(code || '').trim());
    net.setSelf({ style: prefs.style, driver: prefs.driver, decals: prefs.decals, ready: true, loaded: mapId });
    refreshLobby();
    await ensureMap();
    if (!net.lobby) return;
    if (inMatch()) onPhase(); else go('lobby');
  } catch (e) { say(e); }
}
onUI('join', ({ code }) => joinCode(code));
onUI('leave', async () => { await net.leaveLobby(); clearCars(); lastPhase = 'lobby'; go('home'); });
onUI('start', () => { if (match.start() === false) ui.toast('You need one more player, or add a bot in the rules.', 'info'); });
onUI('rematch', () => match.start());
onUI('restart', () => match.restart());
onUI('endgame', () => { if (match.stop()) go('lobby'); });
onUI('ready', ({ ready }) => net.setSelf({ ready }));
onUI('style', ({ style }) => { prefs.style = style | 0; savePrefs(); net.setSelf({ style: prefs.style }); audio.preload?.(baseOf(prefs.style)); showGarage(); });
onUI('driver', ({ driver }) => { prefs.driver = driver | 0; savePrefs(); net.setSelf({ driver: prefs.driver }); garage?.v.setDriver(prefs.driver); });
onUI('decals', ({ decals }) => { prefs.decals = String(decals || ''); savePrefs(); net.setSelf({ decals: prefs.decals }); garage?.v.setDecals?.(prefs.decals); });
onUI('decalslot', ({ slot }) => { garageView = slot || null; turnGarage(); });
onUI('name', ({ name }) => { net.setName(name); refreshNet(); });
onUI('resume', () => { go('game'); input.lockMouse(); });
onUI('pause', () => go('paused'));
onUI('unstuck', () => unstick());
onUI('spectate', ({ dir }) => cycleSpectate(dir || 1));
onUI('settings', (s) => {
  const oldQ = prefs.quality;
  if (s.matchSettings) match.setSettings?.(s.matchSettings);
  for (const k of ['quality', 'volume', 'invertPitch', 'touchSteer', 'camera', 'gore', 'camShake', 'camMove', 'lookSpeed', 'invertLook', 'lookReturn', 'rude', 'chat', 'autoFull', 'padFade']) if (s[k] !== undefined) prefs[k] = s[k];
  savePrefs(); applyPrefs();
  if (prefs.quality !== oldQ) ui.toast('Graphics change applies next time you open the game', 'info');
});
ui.addEventListener('screen', (ev) => { // UI-only navigation (browse, garage, help...)
  const n = ev.detail?.name;
  if (!n) return;
  setTimeout(() => ctx && frameView());
  if (!(n === 'settings' && inMatch())) screen = n;
  document.body.dataset.screen = n;
  if (n === 'garage') showGarage(); else hideGarage();
});

function applyPrefs() {
  audio.setVolume(prefs.volume);
  input.options.invertPitch = prefs.invertPitch;
  input.options.touchSteer = prefs.touchSteer;
  input.setOptions({ invertPitch: prefs.invertPitch, touchSteer: prefs.touchSteer, lookSpeed: prefs.lookSpeed, invertLook: prefs.invertLook, lookReturn: prefs.lookReturn });
  document.documentElement.style.setProperty('--po', String(clamp(prefs.padFade ?? 0.6, 0.2, 1)));
  lens?.clear();
  if (fx) fx.gore = prefs.gore;
  const clean = prefs.rude === false;
  if (clean !== applyPrefs.clean) {
    applyPrefs.clean = clean;
    decalBook.setClean?.(clean); setCleanDrivers(clean); setCleanJokes(clean);
    ui.setStyles?.([...STYLES, ...jokeStyles(clean)], prefs.style);
    ui.setDrivers?.(DRIVERS.map((d) => (clean && d.clean) || d), prefs.driver);
  }
  if (cam) { cam.shakeAmount = prefs.camShake; cam.move = prefs.camMove ?? 0.5; if (cam.mode !== 'orbit') cam.setMode(prefs.camera); }
}

function cycleSpectate(dir) {
  const alive = [...cars.values()].filter((c) => !c.ghost);
  if (!alive.length) { spectate = null; return; }
  const i = alive.findIndex((c) => c.id === spectate);
  spectate = alive[(i + dir + alive.length) % alive.length].id;
}

// ---------- garage preview: a parked real car, so it can sit in the city light ----------
let garage = null;
function showGarage() {
  if (!city || (inMatch() && screen !== 'garage')) return;
  if (screen !== 'garage' && screen !== 'home' && screen !== 'lobby') return;
  const sp = city.spawns.menu;
  const turn = screen === 'garage' ? 2.86 : 0; // nose towards the garage camera
  if (garage?.style !== prefs.style || garage.turn !== turn) {
    hideGarage();
    garage = { style: prefs.style, turn, v: new Vehicle(ctx, { mode: 'local', team: 'blue', style: prefs.style, driver: prefs.driver, decals: prefs.decals, pos: sp.pos, yaw: sp.yaw + turn }) };
    garage.v.headlights?.(true);
  }
}
const SIDE_ON = { bonnet: 0.8, sides: -0.4, roof: 0.4, boot: 4 };   // how far the garage car turns to show the part being decorated
function turnGarage() {
  if (!garage) return;
  const sp = city.spawns.menu;
  garage.v.respawn(sp.pos, sp.yaw + garage.turn + (screen === 'garage' && SIDE_ON[garageView] || 0));
}
function hideGarage() { if (garage) { garage.v.dispose(); garage = null; } }

// ---------- frame loop ----------
let last = performance.now(), acc = 0, sendAt = 0, menuT = 0, slow = 0, fast = 0;
const focus = new THREE.Vector3();
const tmp = new THREE.Vector3();
const EMPTY = { throttle: 0, steer: 0, drift: false, boost: false, pitch: 0, roll: 0, wheelie: false, honk: false };

function driveMine(pad, dt) {
  const me = cars.get(meId());
  const row = myRow();
  if (!me) return;
  const v = me.vehicle, phase = match.state.phase;
  const canDrive = screen === 'game' && !me.ghost && !me.boom && (phase === 'seek' || (phase === 'hide' && row?.team !== 'red'));
  const src = canDrive ? pad : EMPTY;
  Object.assign(v.input, {
    throttle: src.throttle, steer: src.steer, drift: src.drift, boost: src.boost, pitch: src.pitch, roll: src.roll, wheelie: !!src.wheelie,
  });
  v.honk = !!src.honk || (match.pulseActive && row?.team === 'blue' && row.alive !== false && phase === 'seek');
  if (canDrive) {
    if (pad.repair) v.tryRepair();
    if (pad.recover) v.recover();
    if (pad.lights) { me.lights = !me.lights; v.headlights(me.lights); }
  }
  input.setAirborne(!v.grounded && !v.leaning);
  watchStuck(dt, v, canDrive);
  if (!me.boom && isLost(v)) { putBack(me); ui.toast('Back on the road', 'info'); }
}

// Off the map or in the river: return to the nearest road to the last good spot, damage kept.
function isLost(v) {
  const p = v.position;
  return !Number.isFinite(p.x + p.y + p.z) || p.y < city.killY || !!city.outOfBounds?.(p.x, p.y, p.z);
}
function putBack(car, from) {
  const [x, y, z] = from || car.safe || spawnFor({ team: car.team }, 0).pos;
  const { nodes, edges } = city.graph;
  let best = 0, bd = Infinity;
  nodes.forEach((n, i) => {
    const d = (n[0] - x) ** 2 + (n[2] - z) ** 2 + 9 * (n[1] - y) ** 2;
    if (d < bd) { bd = d; best = i; }
  });
  const n = nodes[best], e = edges.find((k) => k[0] === best || k[1] === best);
  const t = nodes[e[0] === best ? e[1] : e[0]];
  car.vehicle.unstick([n[0], n[1] + 0.3, n[2]], Math.atan2(-(t[0] - n[0]), -(t[2] - n[2])));
}

function unstick() {
  const me = cars.get(meId()), now = performance.now();
  const phase = match.state.phase, held = phase === 'hide' && myRow()?.team === 'red';
  if (!me || me.boom || me.ghost || held || (phase !== 'hide' && phase !== 'seek') || now < unstickAt) return;
  unstickAt = now + UNSTICK_WAIT; stuckFor = 0;
  putBack(me, isLost(me.vehicle) ? null : me.vehicle.position.toArray());
  ui.offerUnstuck(false);
  go('game');
}
let unstuckShown = -1;
function watchStuck(dt, v, driving) { // offer the button when the car is trying to move and cannot
  const left = Math.max(0, Math.ceil((unstickAt - performance.now()) / 1000));
  if (left !== unstuckShown) { unstuckShown = left; ui.setUnstuck({ ready: left === 0, left }); }
  const trying = driving && Math.abs(v.input.throttle) > 0.4 && v.velocity.length() < 1.2;
  const flipped = driving && !v.grounded && v.velocity.length() < 0.6;
  stuckFor = trying || flipped ? stuckFor + dt : 0;
  ui.offerUnstuck(stuckFor > 2.5 && left === 0);
}

// Walls that give way: open them just before contact, so the car bursts through instead of stopping dead.
function smashWalls() {
  if (!city.testSmash || match.state.phase === 'over') return;
  for (const c of cars.values()) {
    if (c.mode === 'remote' || c.ghost || c.boom) continue;
    const v = c.vehicle, vel = v.velocity;
    if (vel.x * vel.x + vel.z * vel.z < 100) continue;
    const d = v.dims || {};
    const hit = city.testSmash([v.position.x, v.position.y, v.position.z], [vel.x, vel.y, vel.z], [(d.W || 1.9) / 2, (d.H || 1.4) / 2, (d.L || 4.5) / 2], yawOf(v));
    if (!hit || !match.reportBreak(hit.id, c.id)) continue; // refused once the round has as many holes as everyone can track
    const speed = Math.hypot(vel.x, vel.z);
    city.breakBay(hit.id, { dir: [vel.x / speed, 0, vel.z / speed], power: clamp(speed / 40, 0.3, 1) });
    v.smash(0.72, speed);
  }
}
const syncBreaks = () => { if (city?.setBroken && inMatch()) city.setBroken(match.state.broken || []); };
match.addEventListener('break', syncBreaks);
match.addEventListener('pulse', () => { if (myRow()?.team === 'red') ui.toast('Horns! Every hider is marked on your map.', 'info'); });

function step() {
  const st = match.state;
  const list = [];
  for (const c of cars.values()) list.push({ id: c.id, vehicle: c.vehicle, team: c.team, alive: !c.ghost });
  for (const c of cars.values()) {
    if (c.driver) {
      const self = list.find((l) => l.id === c.id);
      c.driver.step(H, { phase: st.phase, cars: list, self });
      if (!c.boom && isLost(c.vehicle)) putBack(c);
    }
    c.vehicle.setFrozen(c.mode !== 'remote' && (st.phase === 'hide' ? c.team === 'red' : st.phase === 'over'));
    c.vehicle.preStep(H);
  }
  garage?.v.preStep(H);
  smashWalls();
  clock += H;
  if (inMatch()) { // follow the round's shared clock, easing out small differences
    const off = match.clock - clock;
    clock += Math.abs(off) > 0.5 ? off : off * 0.05;
  }
  city.preStep(H, clock);
  peds?.preStep(H, clock);
  ctx.physics.step(eventQueue);
  for (const c of cars.values()) {
    c.vehicle.postStep(H);
    if (c.mode !== 'remote' && c.vehicle.wheelsDown === 4 && !isLost(c.vehicle)) c.safe = c.vehicle.position.toArray();
  }
  garage?.v.postStep(H);
  city.postStep(H);
  peds?.postStep(H, [...cars.values()].filter((c) => !c.ghost && !c.boom));
}

function frame(now) {
  requestAnimationFrame(frame);
  if (mapBusy || !city) { last = now; match.update(0.016); return; }
  const raw = (now - last) / 1000;
  last = now;
  const dt = clamp(raw, 0.001, 0.1);
  adaptResolution(raw);

  const pad = input.poll();
  if (pad.pause && inMatch()) go(screen === 'game' ? 'paused' : 'game');
  if (pad.chat && screen === 'game') ui.openChat();
  hearChat();
  if (pad.camera && screen === 'game') { { const all = ChaseCam.VIEWS; prefs.camera = all[(all.indexOf(prefs.camera) + 1) % all.length]; } ui.toast(CAMERA_NAMES[prefs.camera], 'info'); savePrefs(); applyPrefs(); ui.setPrefs?.(prefs); }
  match.paused = !!(paused && net.lobby?.solo);
  match.update(dt);
  countdown();
  pulseBots();
  driveMine(pad, dt);

  const freeze = paused && net.lobby?.solo;
  if (!freeze) acc += dt;
  let n = 0;
  while (acc >= H && n < 5) { step(); acc -= H; n++; }
  if (n === 5) acc = 0;
  const alpha = acc / H;
  for (const c of cars.values()) c.vehicle.sync(alpha, dt);
  garage?.v.sync(alpha, dt);
  city.sync(alpha);
  checkTags(now);
  finishBooms(now);
  sendState(now);

  const subject = placeCamera(dt, pad), chase = match.state.phase === 'seek';
  for (const c of cars.values()) { c.vehicle.siren = !!c.police && chase && !c.vehicle.wrecked && !freeze; c.police?.update(freeze ? 0 : dt, ctx.camera); }
  city.update(dt, focus);
  fx.update(dt, ctx.camera);
  peds?.update(dt, ctx.camera, clock);
  lens.update(dt, subject?.vehicle.speed || 0);
  audio.update(dt, subject?.vehicle || null, [...cars.values()].map((c) => c.vehicle), ctx.camera, city.hazards);
  if (inMatch()) hud(subject);
  if (composer) composer.render(dt); else ctx.renderer.render(ctx.scene, ctx.camera);
}

// ---------- points and quick chat ----------
let flipsPaid = 0, chatAt = 0, chatSeq = (Math.random() * 1e6) | 0; const heardChat = new Map(), saidChat = [];   // the last few lines go out together, so one lost message loses nothing
function earn(n) { const got = unlocks.earn(n); if (got.length) { ui.unlocked(got); audio.play('trick', { power: 1 }); } }
function payRound() { // at the scoreboard
  const row = myRow(); if (!row) return; flipsPaid = 0; if (!row.start && !row.team) return;
  earn(unlocks.REWARD.round + (match.state.winner && match.state.winner === row.team ? unlocks.REWARD.win : 0) + (row.team === 'blue' && row.alive !== false ? unlocks.REWARD.survive : 0));
}
function speak(id, name, team, i) { ui.chatLine(name, team, i); const c = cars.get(id); c?.vehicle.mesh?.driver?.swear?.(); }
onUI('chat', ({ i }) => {
  const now = performance.now(), me = myRow(); if (now - chatAt < 1500) return; chatAt = now;
  chatSeq = (chatSeq + 1) % 1e6; saidChat.push([chatSeq, i]); if (saidChat.length > 3) saidChat.shift(); net.setChat?.(saidChat.slice()); speak(meId(), me?.name || prefs.name || 'You', me?.team, i);
});
function hearChat() { // a line rides along with each player's details: a number that goes up, and which line
  const l = net.lobby; if (!l) { heardChat.clear(); return; }
  for (const p of l.players.values()) {
    if (p.isMe) continue;
    const said = (Array.isArray(p.chat) ? p.chat.slice(-3) : []).filter((x) => Array.isArray(x) && Number.isInteger(x[0]) && Number.isInteger(x[1]) && x[1] >= 0 && x[1] < 64);
    const was = heardChat.get(p.id), last = said.length ? said[said.length - 1][0] : -1;
    if (was === undefined) { heardChat.set(p.id, last); continue; }        // what was said before we met stays unsaid
    if (last === was || last < 0) continue; heardChat.set(p.id, last);
    const at = said.findIndex((x) => x[0] === was), team = match.state.roster.find((r) => r.id === p.id)?.team;
    for (const x of said.slice(at + 1)) speak(p.id, p.name, team, x[1]);
  }
}
const pickOf = (l) => l[(Math.random() * l.length) | 0];
function botSays(id, lines, odds) { const r = match.state.roster.find((q) => q.id === id); if (r?.isBot && net.lobby?.solo && Math.random() < odds) setTimeout(() => speak(id, r.name, r.team, pickOf(lines)), 500 + Math.random() * 900); }

function countdown() { // beeps for the last seconds of hiding and of the hunt
  const { phase, timeLeft } = match.state;
  const s = Math.ceil(timeLeft);
  if ((phase === 'hide' && s <= 5 || phase === 'seek' && s <= 10) && s > 0 && s !== countdown.last) audio.play('beep', { power: s <= 3 ? 1 : 0.6 });
  countdown.last = s;
}

function pulseBots() { // hiding bots answer the forced honk too
  const on = !!match.pulseActive;
  if (on === pulseBots.on) return;
  pulseBots.on = on;
  for (const c of cars.values()) if (c.driver && c.team === 'blue') c.vehicle.honk = on;
}

function sendState(now) {
  if (!inMatch() || net.lobby.solo || now < sendAt || net.carsDue === false) return;
  sendAt = now + SEND_MS;
  const me = cars.get(meId());
  const bots = net.lobby.isHost ? [...cars.values()].filter((c) => c.mode === 'bot').map((c) => ({ id: c.id, net: c.vehicle.getNet() })) : [];
  net.sendCars(me ? me.vehicle.getNet() : null, bots);
}

function placeCamera(dt, pad) {
  if (inMatch()) {
    const me = cars.get(meId());
    let subject = me;
    if (!me || me.ghost) {
      if (!spectate || !cars.has(spectate) || cars.get(spectate).ghost) cycleSpectate(1);
      subject = cars.get(spectate) || me;
    }
    if (subject) {
      for (const c of cars.values()) c.vehicle.hideDriver = c === subject && cam.firstPerson;
      const over = match.state.phase === 'over';   // the end of a round circles the car like a replay
      if (over !== (cam.mode === 'orbit')) cam.setMode(over ? 'orbit' : prefs.camera);
      cam.update(dt, subject.vehicle, input.look, { reverse: subject.vehicle.speed < -2, back: !!pad.back && screen === 'game' });
      if (cam.cut) input.recentre(true);          // new car, respawn or new view: start from behind
      focus.copy(subject.vehicle.position);
      return subject;
    }
  }
  // menu: slow orbit round the hero spot, closer in the garage
  menuT += dt;
  const sp = city.spawns.menu, close = screen === 'garage' || screen === 'lobby';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1;
  const inGarage = screen === 'garage';
  const a = sp.yaw + 2.5 + Math.sin(menuT * 0.12) * 0.55 * calm + (inGarage ? 4.2 + Math.sin(menuT * 0.25) * 0.55 * calm : close ? 0.25 : 0);
  const r = inGarage ? 7.4 : close ? 6.6 : 8.5, h = inGarage ? (garageView === 'roof' ? 4.6 : garageView === 'bonnet' || garageView === 'boot' ? 3.2 : 2) : close ? 1.7 : 2.1;
  tmp.set(sp.pos[0] + Math.sin(a) * r, sp.pos[1] + h, sp.pos[2] + Math.cos(a) * r);
  // stay on this side of any wall
  const d = new THREE.Vector3(tmp.x - sp.pos[0], h - 1, tmp.z - sp.pos[2]);
  const len = d.length(); d.divideScalar(len);
  const hit = ctx.physics.castRay(new ctx.RAPIER.Ray({ x: sp.pos[0], y: sp.pos[1] + 1, z: sp.pos[2] }, d), len, true, undefined, GROUPS.rayWorld);
  if (hit) tmp.set(sp.pos[0], sp.pos[1] + 1, sp.pos[2]).addScaledVector(d, Math.max(3.2, hit.timeOfImpact - 0.4));
  ctx.camera.position.lerp(tmp, menuT < 0.1 ? 1 : 1 - Math.exp(-3 * dt));
  const portrait = ctx.camera.aspect < 0.8;
  ctx.camera.fov = portrait ? 62 : 46; ctx.camera.updateProjectionMatrix();
  tmp.set(sp.pos[0], sp.pos[1] + (inGarage ? 0.7 : portrait ? 0.2 : 0.9), sp.pos[2]);
  if (!portrait && !inGarage) { // leave room for the menu on the left
    const side = d.set(ctx.camera.position.z - sp.pos[2], 0, sp.pos[0] - ctx.camera.position.x).normalize();
    tmp.addScaledVector(side, close ? -1.5 : -2.0);
  }
  ctx.camera.lookAt(tmp);
  focus.set(...sp.pos);
  return null;
}

// The whole loop as one line, for the strip beside the map: where along the lap everyone known is, 0..1 ahead of us.
function lapView(blips, p) {
  if (!city.lap) return null;
  const { LEN, locate } = city.lap, my = locate(p.x, p.z).s;
  for (const b of blips) { const d = ((locate(b.x, b.z).s - my) % LEN + LEN) % LEN; b.ahead = d > LEN / 2 ? d - LEN : d; }
  return { len: LEN, s: my };
}
const pings = new Map(), PING_MS = 9000;   // id -> last place an unseen car honked
function hud(subject) {
  const st = match.state, row = myRow(), v = subject?.vehicle;
  const me = cars.get(meId());
  if (!v) return;
  const blips = [], now = performance.now();
  for (const c of cars.values()) {
    if (c === subject || c.ghost) continue;
    const p = c.vehicle.position;
    const friend = c.team === row?.team || row?.alive === false;
    // the forced honk is on everybody's clock, so it never depends on a message arriving in time
    const heard = c.vehicle.honk || (match.pulseActive && c.team === 'blue' && st.phase === 'seek');
    if (friend) { blips.push({ x: p.x, z: p.z, yaw: yawOf(c.vehicle), team: c.team, kind: heard ? 'honk' : 'car' }); continue; }
    if (heard) pings.set(c.id, { x: p.x, z: p.z, at: now, uid: st.uid });
    const ping = pings.get(c.id);             // where the horn was heard, not where the car goes afterwards
    if (ping && (now - ping.at > PING_MS || ping.uid !== st.uid)) pings.delete(c.id);
    else if (ping) blips.push({ x: ping.x, z: ping.z, yaw: null, team: c.team, kind: 'ping', age: (now - ping.at) / PING_MS });
  }
  const blue = st.roster.filter((r) => r.team === 'blue' && r.alive !== false).length;
  const red = st.roster.filter((r) => r.team === 'red' && r.alive !== false).length;
  hud.total = st.phase === 'hide' ? blue : Math.max(hud.total || 0, blue);
  const p = v.position;
  ui.updateHUD({
    phase: st.phase, timeLeft: st.timeLeft, honkIn: match.honkIn, honking: match.pulseActive, round: st.round, rounds: st.settings?.rounds, team: row?.team || 'red',
    speedKmh: Math.abs(v.speed) * 3.6, gear: v.speed < -1 ? 'R' : v.gear, rpm: v.rpm,
    boost: v.boostFuel, boosting: v.boosting, damage: v.damage, repairCooldown: v.repairCooldown, repairing: v.repairing,
    hidersLeft: blue, hidersTotal: hud.total, seekers: red, area: city.areaName(p.x, p.z, p.y),
    map: mapId, noRepair: v.repairLocked, mortal: v.mortal,
    airTime: v.grounded ? 0 : v.airTime, drifting: v.drifting,
    blindfold: st.phase === 'hide' && row?.team === 'red' && mapId !== 'highway',   // there they watch the others pull away
    spectating: subject !== me || me?.ghost ? st.roster.find((r) => r.id === subject.id)?.name || 'Driver' : null,
    minimap: { canvas: city.minimap, half: city.half, span: city.lap ? 260 : 78, lap: lapView(blips, p), me: { x: p.x, z: p.z, yaw: yawOf(v) }, blips }, feed: st.feed,
  });
}
const eul = new THREE.Euler();
const yawOf = (v) => eul.setFromQuaternion(v.quaternion, 'YXZ').y;

function adaptResolution(raw) { // trade sharpness for a steady frame rate
  if (document.hidden || raw > 0.4) return;
  if (raw > 1 / 42) { slow++; fast = 0; } else { fast++; if (slow > 0) slow -= 0.5; }
  if (slow > 45 && dprScale > 0.62) { dprScale -= 0.12; slow = 0; resize(); }
  if (fast > 1200 && dprScale < 1) { dprScale = Math.min(1, dprScale + 0.12); fast = 0; resize(); }
}

// ---------- maps ----------
async function buildMap(id, onProgress) {
  city = null;
  const map = await MAPS[id].build(ctx, { seed: CITY_SEED, onProgress });
  ctx.physics.step(eventQueue);
  fx = new FX(ctx, map);
  cam = new ChaseCam(ctx.camera, ctx, map);
  peds = new Pedestrians(ctx, map);
  peds.on('hit', (e) => {
    const p = clamp((e.speed || 0) / 22, 0.15, 1);
    audio.play('thud', { pos: e.point, power: p });
    const hitter = cars.get(e.id);
    if (hitter && hitter.mode !== 'remote') hitter.vehicle.trip({ kind: 'ped', point: e.point, dir: e.dir });
    if (e.isMe && prefs.gore === 'red') { lens.splat(p); audio.play('splat', { power: p }); }
  });
  audio.setMap?.(id);
  map.onBreak?.((e) => {
    audio.play(e.collapse ? 'collapse' : 'smash', { pos: e.point, power: e.power ?? 1, kind: e.kind });
    fx.burst('dust', e.point, [0, 1, 0], e.collapse ? 1 : 0.7);
    if (!e.collapse) fx.burst(e.kind === 'shop' ? 'glass' : 'debris', e.point, [0, 1, 0], e.power ?? 1);
    if (cam.vehicle && cam.vehicle.position.distanceTo(tmp.set(...e.point)) < 40) cam.shake(e.collapse ? 0.6 : 0.35);
  });
  let nearAt = 0, nearRun = 0;
  map.onNearMiss?.((e) => {                       // shaving past traffic pays back a little boost
    const me = cars.get(meId());
    if (!me || e.vehicle !== me.vehicle || match.state.phase === 'over') return;
    const t = performance.now(); nearRun = t - nearAt < 3500 ? nearRun + 1 : 1; nearAt = t;
    me.vehicle.boostFuel = Math.min(1, (me.vehicle.boostFuel || 0) + 0.07);
    ui.trick?.(nearRun > 1 ? `Near miss x${nearRun}. Boost!` : 'Near miss. Boost!');
    audio.play('launch', { pos: me.vehicle.position.toArray(), power: 0.5 });
  });
  map.traffic?.onCrash?.((e) => {
    const p = clamp(e.power ?? 0.6, 0.1, 1);
    audio.play('impact', { pos: e.point, power: p });
    fx.burst('sparks', e.point, [0, 1, 0], p);
    if (p > 0.4) fx.burst('debris', e.point, [0, 1, 0], p);
  });
  mapId = id; city = map;
  applyPrefs();
}

let mapJob = null;
function ensureMap() { // loads whatever map the lobby is set to, one switch at a time
  if (!ctx || (!city && !mapBusy)) return Promise.resolve();
  if (!mapJob && wantedMap() !== mapId) mapJob = switchMap().finally(() => { mapJob = null; });
  return mapJob || Promise.resolve();
}
async function switchMap() {
  mapBusy = true;
  try {
    while (wantedMap() !== mapId) {
      const id = wantedMap(), old = city;
      ui.setMapLoading(0.02, MAPS[id].name); await paint();
      clearCars(); hideGarage();
      peds?.dispose(); fx?.dispose(); old?.dispose();
      await buildMap(id, (p) => ui.setMapLoading(0.05 + p * 0.9, MAPS[id].name));
    }
    net.setSelf({ loaded: mapId });
  } catch (e) {
    console.error(e);
    ui.toast('That map could not load. Reload the page to try again.', 'error');
    throw e;
  } finally {
    mapBusy = false; last = performance.now(); acc = 0; menuT = 0;
    ui.setMapLoading(null);
  }
  if (inMatch()) { onPhase(); syncBreaks(); } else showGarage();
}

// ---------- boot ----------
const paint = () => new Promise((r) => { const t = setTimeout(r, 120); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r); }); });
async function boot() {
  ui.setLoading(0.15, 'Starting physics'); await paint();
  await RAPIER.init();
  const physics = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
  physics.timestep = H;
  eventQueue = new RAPIER.EventQueue(true);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.15, 900);
  ctx = { scene, camera, renderer: makeRenderer(), physics, RAPIER, quality: prefs.quality, events: new EventTarget(), cars: () => [...cars.values()].map((c) => c.vehicle) };
  ui.setLoading(0.25, 'Building the city'); await paint();
  lens = new LensSplat(document.getElementById('lens') || document.body);
  await buildMap('city', (p) => ui.setLoading(0.25 + p * 0.6, 'Building the city'));
  ui.setLoading(0.9, 'Warming up engines'); await paint();
  composer = makeComposer();
  physics.step(eventQueue);
  applyPrefs(); resize();
  showGarageAtStart();
  await ctx.renderer.compileAsync?.(scene, camera).catch(() => {});
  ui.setLoading(1, 'Ready');
  refreshNet();
  ui.setStyles?.([...STYLES, ...jokeStyles(prefs.rude === false)], prefs.style);
  ui.setDrivers?.(DRIVERS.map((d) => (prefs.rude === false && d.clean) || d), prefs.driver);
  ui.setPrefs?.(prefs);
  audio.preload?.(baseOf(prefs.style));
  ui.setMaps?.(Object.entries(MAPS).map(([id, m]) => ({ id, name: m.name, blurb: m.blurb, preview: null })));
  go('home'); showGarage();
  addEventListener('resize', resize); addEventListener('sideways', resize);
  new ResizeObserver(resize).observe(canvas);
  last = performance.now();
  requestAnimationFrame(frame);
  await net.init();
  refreshNet();
  joinFromLink();
  addEventListener('hashchange', joinFromLink);
}

// An invite link ends in #join-CODE. Slow connections get time to come up before we give up on it.
async function joinFromLink() {
  const m = /^#join-([a-z0-9]{5})$/i.exec(location.hash);
  if (!m || net.lobby?.code === m[1].toUpperCase()) return;
  ui.toast(`Joining lobby ${m[1].toUpperCase()}`, 'info');
  for (let i = 0; i < 100 && net.status === 'offline'; i++) await new Promise((r) => setTimeout(r, 200));
  await joinCode(m[1]);
}
function showGarageAtStart() { screen = 'home'; showGarage(); }

// Keep the round alive for others while this tab is in the background.
setInterval(() => {
  if (!document.hidden || !ctx || !inMatch()) return;
  match.update(0.25);
  sendState(performance.now());
}, 250);

for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => audio.unlock(), { passive: true });
if (new URLSearchParams(location.search).has('dev') || location.hostname === 'localhost') {
  window.game = { get ctx() { return ctx; }, get city() { return city; }, cars, net, match, ui, input, prefs, get fx() { return fx; }, get peds() { return peds; }, get lens() { return lens; }, get composer() { return composer; }, get cam() { return cam; } };
}
boot().catch((e) => {
  console.error(e);
  const text = 'This browser could not start the game. It needs WebGL 2 and WebAssembly.';
  if (ui.loadFailed) ui.loadFailed(text); else ui.setLoading(0, text);
});
