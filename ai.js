const AI_TYPES = ['expansionist','turtle','opportunist','pirate','berserker','admiral'];
const AI_LABELS = {
  expansionist:'Expansionist',turtle:'Turtle',opportunist:'Opportunist',
  pirate:'Pirate Raider',berserker:'Berserker',admiral:'Admiral'
};

function pickPersonalities(){
  const pool=[...AI_TYPES];
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
  return pool.slice(0,3);
}
let aiPersonalities = pickPersonalities();

const PLAYERS=[
  {name:"General Herrera",color:"#29b6f6",isAI:false,personality:null},
  {name:"Capitán Rojo",color:"#ff5252",isAI:true,personality:aiPersonalities[0]},
  {name:"Almirante Verde",color:"#69f0ae",isAI:true,personality:aiPersonalities[1]},
  {name:"Comandante Oro",color:"#ffd740",isAI:true,personality:aiPersonalities[2]},
];

const TUNING = {
  threatTerrWeight: 3,
  threatTroopWeight: 0.5,
  threatContWeight: 8,
  threatMomentumWeight: 4,
  threatLeaderAggro: 1.5,
  earlyGameThreshold: 0.3,
  lateGameThreshold: 0.5,
  desperationThreshold: 3,
  overconfidenceThreshold: 18,
  surpriseRaidChance: 0.15,
  revengeMemoryTurns: 5,
};

const grudges = { 1:{}, 2:{}, 3:{} };

function calcThreatScores(O, R) {
  const scores = [0, 0, 0, 0];
  const alive = [0,1,2,3].filter(p => O.some(o => o === p));
  alive.forEach(pid => {
    const terrs = O.filter(o => o === pid).length;
    const troops = totalTroops(pid, O, R);
    const conts = getOwnedContinents(pid, O).length;
    const mom = momentumLog[pid]?.conquered || 0;
    scores[pid] =
      terrs * TUNING.threatTerrWeight +
      troops * TUNING.threatTroopWeight +
      conts * TUNING.threatContWeight +
      mom * TUNING.threatMomentumWeight;
  });
  return scores;
}

function getLeader(O, R) {
  const scores = calcThreatScores(O, R);
  let max = -1, leader = -1;
  scores.forEach((s, i) => { if (s > max && O.some(o => o === i)) { max = s; leader = i; } });
  return leader;
}

function getGamePhase(O, R, turnNum) {
  const alive = [0,1,2,3].filter(p => O.some(o => o === p));
  const maxTerrs = Math.max(...alive.map(p => O.filter(o => o === p).length));
  const maxPct = maxTerrs / 30;
  const eliminated = 4 - alive.length;
  if (turnNum <= 3) return 'early';
  if (eliminated >= 2 || maxPct > TUNING.lateGameThreshold || turnNum > 25) return 'late';
  if (maxPct < TUNING.earlyGameThreshold && turnNum < 10) return 'early';
  return 'mid';
}

function phaseAggroMod(phase) {
  switch (phase) {
    case 'early': return 0.8;
    case 'mid': return 1.0;
    case 'late': return 1.3;
    default: return 1.0;
  }
}

function checkDramaEvent(pid, O, R, personality, phase, turnNum) {
  const myTerrs = O.filter(o => o === pid).length;
  const myTroops = totalTroops(pid, O, R);
  const threats = calcThreatScores(O, R);
  const leader = getLeader(O, R);

  if (myTerrs <= TUNING.desperationThreshold && myTroops > 5 && phase !== 'early') {
    return { type: 'desperation', desc: 'all-in attack on weakest neighbor' };
  }

  if (myTerrs >= TUNING.overconfidenceThreshold && Math.random() < 0.25 && phase !== 'early') {
    return { type: 'overconfidence', desc: 'attacks a strong target carelessly' };
  }

  if ((personality === 'pirate' || Math.random() < TUNING.surpriseRaidChance * 0.5) && phase !== 'early') {
    const myBorders = O.map((o, i) => o === pid ? i : -1).filter(i => i >= 0)
      .filter(t => ADJ[t].some(nb => O[nb] !== pid && O[nb] >= 0 && isSeaRoute(t, nb)));
    if (myBorders.length > 0) {
      return { type: 'naval_raid', territories: myBorders };
    }
  }

  const myGrudges = grudges[pid] || {};
  for (const [enemy, turnsAgo] of Object.entries(myGrudges)) {
    if (turnsAgo <= TUNING.revengeMemoryTurns && +enemy !== pid) {
      if (personality === 'berserker' || personality === 'pirate' || Math.random() < 0.3) {
        return { type: 'revenge', target: +enemy };
      }
    }
  }

  return null;
}

function getOwnedContinents(pid, O) {
  return CONT.map((c,ci) => c.ids.every(id => O[id] === pid) ? ci : -1).filter(x => x >= 0);
}
function getThreatenedContinents(pid, O) {
  const threats = [];
  CONT.forEach((c, ci) => {
    const enemyCounts = {};
    c.ids.forEach(id => { const ow = O[id]; if (ow !== pid && ow >= 0) enemyCounts[ow] = (enemyCounts[ow] || 0) + 1; });
    for (const [enemy, count] of Object.entries(enemyCounts)) {
      if (count >= c.ids.length - 2 && count > c.ids.length / 2) {
        const myInCont = c.ids.filter(id => O[id] === pid);
        if (myInCont.length > 0) threats.push({ ci, enemy: +enemy, bonus: c.bonus, myTerrs: myInCont });
      }
    }
  });
  return threats;
}
function isChokepoint(tid, pid, O) { return ADJ[tid].some(nb => O[nb] !== pid) && ADJ[tid].filter(nb => O[nb] !== pid).length <= 2; }
function isSeaRoute(a, b) { return SEA_ROUTES.some(([x, y]) => (x === a && y === b) || (x === b && y === a)); }
function totalTroops(pid, O, R) { return O.reduce((s, o, i) => o === pid ? s + R[i] : s, 0); }
function weightedPick(items) { if (!items.length) return null; const total = items.reduce((s, x) => s + x.score, 0); if (total <= 0) return items[Math.floor(Math.random() * items.length)].item; let r = Math.random() * total; for (const x of items) { r -= x.score; if (r <= 0) return x.item; } return items[items.length - 1].item; }

function getAttackThreshold(p, phase) {
  let base;
  switch (p) {
    case 'berserker': base = 1.2 + Math.random() * 0.15; break;
    case 'expansionist': base = 1.25 + Math.random() * 0.2; break;
    case 'pirate': base = 1.3 + Math.random() * 0.2; break;
    case 'opportunist': base = 1.35 + Math.random() * 0.2; break;
    case 'admiral': base = 1.45 + Math.random() * 0.2; break;
    case 'turtle': base = 1.8 + Math.random() * 0.3; break;
    default: base = 1.4;
  }
  if (phase === 'late') base *= 0.9;
  if (phase === 'early') base *= 1.25;
  return base;
}

function getMaxAttacks(p, phase) {
  let base;
  switch (p) {
    case 'berserker': base = 30; break;
    case 'expansionist': base = 22; break;
    case 'pirate': base = 15; break;
    case 'opportunist': base = 10; break;
    case 'admiral': base = 16; break;
    case 'turtle': base = 8; break;
    default: base = 16;
  }
  if (phase === 'late') base += 4;
  if (phase === 'early') base = Math.min(base, 6);
  return base;
}

function chooseReinforcements(pid, O, R, personality, phase, threatScores) {
  const rn = calcReinf(pid, O);
  const my = O.map((o, i) => o === pid ? i : -1).filter(i => i >= 0);
  const borders = my.filter(t => ADJ[t].some(nb => O[nb] !== pid && O[nb] >= 0));
  const newR = [...R];
  const leader = getLeader(O, R);

  for (let i = 0; i < rn; i++) {
    let target;
    switch (personality) {
      case 'berserker': {
        const scored = borders.map(t => {
          let s = newR[t] + Math.random() * 3;
          if (phase === 'late' && ADJ[t].some(nb => O[nb] === leader)) s += 5;
          return { item: t, score: s };
        });
        target = weightedPick(scored) || my[Math.floor(Math.random() * my.length)];
        break;
      }
      case 'turtle': {
        const scored = borders.map(t => {
          let s = 2;
          if (isChokepoint(t, pid, O)) s += 5;
          const cont = CONT.find(c => c.ids.includes(t));
          if (cont && cont.ids.every(id => O[id] === pid || id === t)) s += 4;
          if (phase === 'late' && ADJ[t].some(nb => O[nb] === leader)) s += 3;
          s += Math.random() * 2;
          return { item: t, score: s };
        });
        target = weightedPick(scored) || my[Math.floor(Math.random() * my.length)];
        break;
      }
      case 'expansionist': {
        const scored = borders.map(t => ({ item: t, score: 3 + Math.random() * 3 - newR[t] * 0.3 }));
        target = weightedPick(scored) || borders[Math.floor(Math.random() * borders.length)];
        break;
      }
      case 'opportunist': {
        const scored = borders.map(t => {
          const weakest = Math.min(...ADJ[t].filter(nb => O[nb] !== pid && O[nb] >= 0).map(nb => R[nb]).concat([99]));
          return { item: t, score: 5 - weakest + Math.random() * 2 };
        });
        target = weightedPick(scored) || borders[0];
        break;
      }
      case 'pirate': {
        const scored = borders.map(t => {
          let s = 2 + Math.random() * 2;
          if (ADJ[t].some(nb => O[nb] !== pid && isSeaRoute(t, nb))) s += 5;
          if (ADJ[t].some(nb => O[nb] === leader)) s += 3;
          return { item: t, score: s };
        });
        target = weightedPick(scored) || borders[Math.floor(Math.random() * borders.length)];
        break;
      }
      default: {
        const scored = borders.map(t => {
          const pressure = ADJ[t].filter(nb => O[nb] !== pid && O[nb] >= 0).reduce((s, nb) => s + R[nb], 0);
          let s = pressure - newR[t] + 3 + Math.random() * 2;
          if (phase !== 'early' && ADJ[t].some(nb => O[nb] === leader)) s += 2;
          return { item: t, score: s };
        });
        target = weightedPick(scored) || borders[0];
        break;
      }
    }
    if (target != null) newR[target]++;
  }
  return newR;
}

function evaluateTarget(from, to, pid, O, R, personality, phase, threatScores, dramaEvent) {
  const ratio = R[from] / Math.max(R[to], 1);
  const threshold = getAttackThreshold(personality, phase);
  if (ratio < threshold && (!dramaEvent || dramaEvent.type !== 'desperation')) return -1;

  let score = ratio * 10;
  const targetOwner = O[to];
  const targetTerrCount = O.filter(o => o === targetOwner).length;
  const sea = isSeaRoute(from, to);
  const leader = getLeader(O, R);
  const aggroMod = phaseAggroMod(phase);

  if (targetOwner === leader && phase !== 'early') {
    score *= TUNING.threatLeaderAggro;
  }

  if (dramaEvent) {
    if (dramaEvent.type === 'desperation') score += 15;
    if (dramaEvent.type === 'overconfidence' && R[to] >= 5) score += 10;
    if (dramaEvent.type === 'revenge' && targetOwner === dramaEvent.target) score += 20;
    if (dramaEvent.type === 'naval_raid' && sea) score += 18;
  }

  switch (personality) {
    case 'berserker':
      if (ratio > 3) score += 15;
      if (targetTerrCount <= 3 && phase !== 'early') score += 20;
      score += Math.random() * 8;
      break;
    case 'expansionist': {
      const tCont = TD[to].c;
      const myInCont = CONT[tCont].ids.filter(id => O[id] === pid).length;
      if (myInCont === 0) score += 8;
      if (ADJ[to].filter(nb => O[nb] === targetOwner).length <= 1) score += 5;
      score += Math.random() * 5;
      break;
    }
    case 'turtle': {
      const tCont = TD[to].c;
      const mine = CONT[tCont].ids.filter(id => O[id] === pid).length;
      const sz = CONT[tCont].ids.length;
      if (mine === sz - 1) score += 25;
      else if (mine >= sz - 2) score += 10;
      else score -= 5;
      break;
    }
    case 'opportunist':
      if (R[to] <= 2) score += 12;
      if (targetTerrCount <= 4) score += 8;
      if (R[to] >= 6) score -= 10;
      score += Math.random() * 6;
      break;
    case 'pirate': {
      if (sea) score += 18;
      const pCont = TD[to].c;
      const enemyInCont = CONT[pCont].ids.filter(id => O[id] === targetOwner).length;
      if (enemyInCont === CONT[pCont].ids.length) score += 20;
      if (threatScores[targetOwner] === Math.max(...threatScores)) score += 5;
      score += Math.random() * 10;
      break;
    }
    default: {
      const aCont = TD[to].c;
      const amInCont = CONT[aCont].ids.filter(id => O[id] === pid).length;
      if (amInCont >= CONT[aCont].ids.length - 2) score += 8;
      const postTroops = R[from] - Math.ceil(R[to] * 0.6);
      if (postTroops < 2) score -= 8;
      score += Math.random() * 4;
      break;
    }
  }

  return score * aggroMod;
}

function chooseFortify(pid, O, R, personality, phase) {
  const newR = [...R];
  const my = O.map((o, i) => o === pid ? i : -1).filter(i => i >= 0);
  const interior = my.filter(t => ADJ[t].every(nb => O[nb] === pid));
  const borders = my.filter(t => ADJ[t].some(nb => O[nb] !== pid && O[nb] >= 0));

  const maxStackSize = phase === 'early' ? 10 :
                       phase === 'mid' ? 15 :
                       personality === 'berserker' ? 18 : 14;

  let bestFrom = null, bestTo = null, bestScore = -1;

  for (const t of interior) {
    if (newR[t] <= 1) continue;
    const adjBorders = borders.filter(b => ADJ[t].includes(b));
    for (const b of adjBorders) {
      let score = 0;
      switch (personality) {
        case 'berserker': score = newR[t] + Math.random() * 3; break;
        case 'turtle': score = (isChokepoint(b, pid, O) ? 8 : 2) + Math.random() * 2; break;
        case 'pirate': score = ADJ[b].some(nb => O[nb] !== pid && isSeaRoute(b, nb)) ? 8 : 2; break;
        default: score = ADJ[b].filter(nb => O[nb] !== pid && O[nb] >= 0).length * 2 + Math.random() * 3; break;
      }
      if (score > bestScore) { bestScore = score; bestFrom = t; bestTo = b; }
    }
  }

  if (bestFrom !== null && bestTo !== null) {
    const canMove = newR[bestFrom] - 1;
    const spaceLeft = maxStackSize - newR[bestTo];
    const mv = Math.min(canMove, Math.max(0, spaceLeft));
    if (mv > 0) {
      newR[bestTo] += mv;
      newR[bestFrom] -= mv;
    }
  }

  return newR;
}

function countAllTroops(O, R) {
  let total = 0;
  for (let i = 0; i < 30; i++) { if (O[i] >= 0) total += R[i]; }
  return total;
}

function aiPlay(pid, ow, tr, turnNum) {
  const O = [...ow];
  const personality = PLAYERS[pid].personality || 'admiral';
  const minTroopToAttack = 4;

  const phase = getGamePhase(O, tr, turnNum || 1);
  const threatScores = calcThreatScores(O, tr);
  const dramaEvent = checkDramaEvent(pid, O, tr, personality, phase, turnNum || 1);

  const troopsBefore = countAllTroops(O, tr);
  const expectedReinf = calcReinf(pid, O);

  let R = chooseReinforcements(pid, O, tr, personality, phase, threatScores);

  const troopsAfterReinf = countAllTroops(O, R);
  const actualReinf = troopsAfterReinf - troopsBefore;
  if (actualReinf !== expectedReinf) {
    console.error(`[TROOP CHEAT DETECTED] Player ${pid}: expected +${expectedReinf}, got +${actualReinf}`);
    R = [...tr];
    const rn = expectedReinf;
    const my = O.map((o, i) => o === pid ? i : -1).filter(i => i >= 0);
    const borders = my.filter(t => ADJ[t].some(nb => O[nb] !== pid && O[nb] >= 0));
    for (let i = 0; i < rn; i++) {
      const pool = borders.length > 0 ? borders : my;
      R[pool[Math.floor(Math.random() * pool.length)]]++;
    }
  }

  const troopsStartAttack = countAllTroops(O, R);
  const maxAtk = getMaxAttacks(personality, phase);
  let atkCount = 0, conqueredThisTurn = 0;
  const conqueredThisTurnSet = new Set();

  const tn = turnNum || 1;
  const maxConquests = tn <= 1 ? 1 :
                       tn <= 2 ? 1 :
                       phase === 'early' ? 2 :
                       phase === 'mid' ? 3 :
                       personality === 'berserker' ? 6 : 4;

  while (atkCount < maxAtk) {
    if (conqueredThisTurn >= maxConquests) break;

    const my = O.map((o, i) => o === pid ? i : -1).filter(i => i >= 0);
    const candidates = [];

    for (const t of my) {
      if (conqueredThisTurnSet.has(t)) continue;
      if (O[t] !== pid || R[t] < minTroopToAttack) continue;
      for (const nb of ADJ[t]) {
        if (O[nb] === pid || O[nb] < 0) continue;
        let score = evaluateTarget(t, nb, pid, O, R, personality, phase, threatScores, dramaEvent);
        if (score <= 0) continue;

        const targetPid = O[nb];
        const targetTerrCount = O.filter(x => x === targetPid).length;
        if (phase === 'early' || tn <= 3) {
          if (targetTerrCount <= 5) score *= 0.3;
          if (targetTerrCount <= 3) score *= 0.1;
        }

        if (tn <= 2 && targetPid === 0) score *= 0.4;

        candidates.push({ from: t, to: nb, score });
      }
    }
    if (candidates.length === 0) break;

    if (personality === 'opportunist' && conqueredThisTurn >= 1 && Math.random() < 0.5) break;
    if (personality === 'turtle' && conqueredThisTurn >= 1 && Math.random() < 0.5) break;
    if (conqueredThisTurn >= 2 && Math.random() < 0.4) break;

    candidates.sort((a, b) => b.score - a.score);
    const topN = Math.min(3, candidates.length);
    const pick = candidates[Math.floor(Math.random() * topN)];

    let at = R[pick.from], dt = R[pick.to];
    const targetOwner = O[pick.to];

    while (at > 1 && dt > 0) {
      const ac = Math.min(3, at - 1), dc = Math.min(2, dt);
      const { aL, dL } = resolveCombat(ac, dc);
      at -= aL; dt -= dL;

      if (dramaEvent?.type !== 'desperation') {
        if ((personality === 'turtle' || personality === 'admiral') && at <= 2 && dt > 0) break;
        if (personality === 'opportunist' && at <= 3 && dt > 1) break;
      }
    }

    R[pick.from] = at;
    if (dt <= 0) {
      const moveRatio = phase === 'early' ? 0.3 :
                        personality === 'berserker' ? 0.6 :
                        personality === 'expansionist' ? 0.5 :
                        personality === 'turtle' ? 0.25 :
                        personality === 'pirate' ? 0.4 : 0.4;
      const mv = Math.max(1, Math.floor(at * moveRatio));
      O[pick.to] = pid; R[pick.to] = mv; R[pick.from] -= mv;
      conqueredThisTurn++;
      conqueredThisTurnSet.add(pick.to);

      if (targetOwner >= 1 && targetOwner <= 3 && grudges[targetOwner]) {
        grudges[targetOwner][pid] = 0;
      }
    } else {
      R[pick.to] = dt;
    }
    atkCount++;
  }

  const troopsAfterAttack = countAllTroops(O, R);
  if (troopsAfterAttack > troopsStartAttack) {
    console.error(`[TROOP CHEAT IN ATTACK] Player ${pid}: had ${troopsStartAttack}, now ${troopsAfterAttack} — fixing`);
    let excess = troopsAfterAttack - troopsStartAttack;
    const myTerrs = O.map((o, i) => o === pid ? i : -1).filter(i => i >= 0 && R[i] > 1);
    while (excess > 0 && myTerrs.length > 0) {
      const t = myTerrs[Math.floor(Math.random() * myTerrs.length)];
      if (R[t] > 1) { R[t]--; excess--; }
    }
  }

  const troopsStartFortify = countAllTroops(O, R);
  R = chooseFortify(pid, O, R, personality, phase);
  const troopsAfterFortify = countAllTroops(O, R);
  if (troopsAfterFortify !== troopsStartFortify) {
    console.error(`[TROOP CHEAT IN FORTIFY] Player ${pid}: had ${troopsStartFortify}, now ${troopsAfterFortify}`);
  }

  momentumLog[pid] = { conquered: conqueredThisTurn };

  if (grudges[pid]) {
    for (const k of Object.keys(grudges[pid])) {
      grudges[pid][k]++;
      if (grudges[pid][k] > TUNING.revengeMemoryTurns + 2) delete grudges[pid][k];
    }
  }

  return { owners: O, troops: R, conquered: conqueredThisTurn };
}
