// Nachgestellte Fehler, die mit Version 2.1.1 behoben wurden
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { S, makeSim, joinPlayer, withSeed } = require('./helpers');

// Gefecht mit zwei Menschen; Gast ist am Zug
function guestTurn(turnTime) {
  const sim = makeSim();
  const host = joinPlayer(sim, 'Host');
  const gast = joinPlayer(sim, 'Gast');
  sim.onMessage(host.conn, { t: 'settings', tanks: 1, map: 'huegel', theme: 0, turnTime });
  sim.onMessage(host.conn, { t: 'start' });
  while (sim.g.teams[sim.g.turnTeam].pid !== gast.p.id) sim.nextTurn();
  for (let i = 0; i < 60; i++) sim.step();
  assert.equal(sim.g.phase, 'turn');
  return { sim, host, gast };
}
const steps = (sim, n) => { for (let i = 0; i < n; i++) sim.step(); };

test('Verbindungsabbruch beim Fahren: der Panzer bleibt stehen', () => {
  withSeed(21, () => {
    const { sim, gast } = guestTurn(30);
    sim.onMessage(gast.conn, { t: 'in', k: { r: true } });
    steps(sim, 5);
    assert.ok(sim.g.fuel < 100, 'Panzer fährt');
    sim.onDisconnect(gast.conn);
    const fuel = sim.g.fuel;
    steps(sim, 60);
    assert.equal(sim.g.fuel, fuel, 'fährt nicht von allein weiter');
  });
});

test('Ohne Zeitlimit: Abbruch im eigenen Zug blockiert das Gefecht nicht', () => {
  withSeed(22, () => {
    const { sim, gast } = guestTurn(0);
    assert.equal(sim.g.timer, Infinity);
    const turn = sim.g.turnCount;
    sim.onDisconnect(gast.conn);
    steps(sim, 60 * 60);
    assert.ok(sim.g.turnCount > turn, 'der nächste Spieler ist dran');
  });
});

test('Ohne Zeitlimit: wer rechtzeitig zurückkommt, spielt seinen Zug ohne Zeitlimit weiter', () => {
  withSeed(23, () => {
    const { sim, gast } = guestTurn(0);
    const turn = sim.g.turnCount;
    sim.onDisconnect(gast.conn);
    steps(sim, 120);
    joinPlayer(sim, 'Gast', { token: gast.p.token });
    assert.equal(sim.g.timer, Infinity);
    steps(sim, 60 * 60);
    assert.equal(sim.g.turnCount, turn, 'immer noch derselbe Zug');
  });
});

test('Mit Zeitlimit: ein kurzer Abbruch verändert die Zugzeit nicht', () => {
  withSeed(24, () => {
    const { sim, gast } = guestTurn(30);
    const timer = sim.g.timer;
    sim.onDisconnect(gast.conn);
    assert.equal(sim.g.timer, timer);
    joinPlayer(sim, 'Gast', { token: gast.p.token });
    assert.equal(sim.g.timer, timer);
  });
});

test('Trefferquote: Rammen zählt nicht als Treffer ohne Schuss, echte Treffer zählen weiter', () => {
  withSeed(25, () => {
    const { sim, gast } = guestTurn(30);
    const g = sim.g, t = g.active, team = g.teams[g.turnTeam];
    const foe = g.tanks.find((k) => k.team !== t.team);
    foe.x = t.x + t.face * 30; foe.y = t.y;
    sim.onMessage(gast.conn, { t: 'weapon', w: 'ram' });
    sim.onMessage(gast.conn, { t: 'fire' });
    assert.equal(team.st.dmg, 20, 'Rammstoß hat getroffen');
    assert.equal(team.st.shots, 0);
    assert.equal(team.st.hits, 0);

    sim.beginTurn();
    sim.onMessage(gast.conn, { t: 'weapon', w: 'shell' });
    sim.onMessage(gast.conn, { t: 'fire' });
    sim.damage(foe, 10, { team: team.idx, ox: t.x, oy: t.y });
    sim.damage(foe, 10, { team: team.idx, ox: t.x, oy: t.y });
    assert.equal(team.st.shots, 1);
    assert.equal(team.st.hits, 1, 'höchstens ein Treffer pro Schuss');
  });
});

test('Lobby: wird ein Platz frei, rückt der Zuschauer nach', () => {
  for (const how of ['kick', 'disconnect']) {
    const sim = makeSim();
    const host = joinPlayer(sim, 'Host');
    const p = [];
    for (let i = 1; i < S.MAX_PLAYERS; i++) p.push(joinPlayer(sim, 'P' + i));
    const zu = joinPlayer(sim, 'Wartender');
    const zu2 = joinPlayer(sim, 'Zweiter');
    assert.equal(zu.p.spec, true);
    const color = p[2].p.color;
    if (how === 'kick') sim.onMessage(host.conn, { t: 'kick', id: p[2].p.id });
    else sim.onDisconnect(p[2].conn);
    assert.equal(zu.p.spec, false, how);
    assert.equal(zu.p.color, color, 'bekommt die frei gewordene Farbe');
    assert.equal(zu2.p.spec, true, 'nur so viele, wie Plätze frei sind');
    assert.equal(zu.conn.last('lobby').players.find((q) => q.id === zu.p.id).spec, false, 'alle erfahren davon');
  }
});

test('Zerstörter Panzer (0 Panzerung) wird durch eine Kiste nicht wiederbelebt', () => {
  withSeed(26, () => {
    const { sim } = guestTurn(30);
    const g = sim.g, foe = g.tanks.find((k) => k !== g.active);
    const crate = () => ({ id: g.nextId++, kind: 'crate', x: foe.x, y: foe.y, vx: 0, vy: 0, grounded: true, alive: true, r: 8, content: 'heal', bounces: 0 });
    foe.hp = 50;
    g.objs = [crate()];
    sim.step();
    assert.equal(foe.hp, 75, 'lebender Panzer sammelt die Kiste ein');
    sim.damage(foe, 200, null);
    g.objs = [crate()];
    sim.step();
    assert.equal(foe.hp, 0);
  });
});
