const AI_TYPES = ['expansionist','turtle','opportunist','pirate','berserker','admiral'];
const AI_LABELS = {
  expansionist:'Expansionist', turtle:'Turtle', opportunist:'Opportunist',
  pirate:'Pirate Raider', berserker:'Berserker', admiral:'Admiral'
};

function pickPersonalities(){
  const pool=[...AI_TYPES];
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]];}
  return pool.slice(0,3);
}
let aiPersonalities = pickPersonalities();

const PLAYERS=[
  {name:"General Herrera",  color:"#29b6f6", isAI:false, personality:null},
  {name:"Capitán Rojo",     color:"#ff5252", isAI:true,  personality:aiPersonalities[0]},
  {name:"Almirante Verde",  color:"#69f0ae", isAI:true,  personality:aiPersonalities[1]},
  {name:"Comandante Oro",   color:"#ffd740", isAI:true,  personality:aiPersonalities[2]},
];

// Weight vectors for each personality type — replaces ad-hoc threshold tuning
const PERSONALITY_WEIGHTS = {
  expansionist: { territorial:2.2, defensive:0.4, troop_adv:1.1, positional:1.8, risk:0.4 },
  turtle:       { territorial:0.4, defensive:2.5, troop_adv:0.8, positional:2.2, risk:2.5 },
  opportunist:  { territorial:1.4, defensive:0.5, troop_adv:2.2, positional:0.9, risk:0.3 },
  pirate:       { territorial:1.2, defensive:0.3, troop_adv:1.0, positional:0.6, risk:0.2 },
  berserker:    { territorial:1.6, defensive:0.2, troop_adv:1.8, positional:0.4, risk:0.1 },
  admiral:      { territorial:1.3, defensive:1.3, troop_adv:1.3, positional:1.3, risk:1.1 },
};

// Max attack iterations per personality
const MAX_ATTACKS = {
  berserker:30, expansionist:22, admiral:16, pirate:15, opportunist:10, turtle:8
};

// March-in troop fraction after conquest
const MARCH_RATIO = {
  berserker:0.6, expansionist:0.5, admiral:0.4, pirate:0.4, opportunist:0.35, turtle:0.25
};

const DECISION_EPSILON = 0.4; // tie-breaking noise range

const grudges = { 1:{}, 2:{}, 3:{} };

// ─── HELPERS ────────────────────────────────────────────────────────────────

function _totalTroops(pid, O, R) {
  return O.reduce((s, o, i) => o === pid ? s + R[i] : s, 0);
}

function _ownedTerrs(pid, O) {
  return O.reduce((acc, o, i) => { if(o===pid) acc.push(i); return acc; }, []);
}

function _getLeader(O, R) {
  let best=-1, bestScore=-1;
  for(let p=0;p<4;p++){
    const s = _ownedTerrs(p,O).length*3 + _totalTroops(p,O,R)*0.5;
    if(s>bestScore){bestScore=s;best=p;}
  }
  return best;
}

function _getGamePhase(O, turnNum) {
  const total = O.length;
  const dominated = [0,1,2,3].some(p => _ownedTerrs(p,O).length/total > 0.5);
  if(turnNum <= 4 || (!dominated && turnNum <= 10)) return 'early';
  if(dominated || turnNum >= 20) return 'late';
  return 'mid';
}

function _getOwnedContinents(pid, O) {
  return CONT.filter(c => c.ids.every(id => O[id]===pid));
}

function _continentCompletion(pid, O) {
  return CONT.map(c => {
    const owned = c.ids.filter(id=>O[id]===pid).length;
    return { cont:c, ratio: owned/c.ids.length };
  });
}

function _borderTerrs(pid, O) {
  return _ownedTerrs(pid,O).filter(t =>
    Object.keys(ADJ[t]||{}).some(nb => O[nb]!==pid)
  );
}

function _enemyNeighbors(t, pid, O) {
  return Object.keys(ADJ[t]||{}).map(Number).filter(nb=>O[nb]!==pid && O[nb]!==-1);
}

function isSeaRoute(a,b){
  return SEA_ROUTES.some(r=>(r[0]===a&&r[1]===b)||(r[0]===b&&r[1]===a)) ||
         OFFSHORE.some(r=>(r[0]===a&&r[1]===b)||(r[0]===b&&r[1]===a));
}

function weightedPick(items){
  const total=items.reduce((s,it)=>s+(it.weight||1),0);
  let r=Math.random()*total;
  for(const it of items){r-=(it.weight||1);if(r<=0)return it;}
  return items[items.length-1];
}

// ─── MODULE 1: STATE EVALUATOR ───────────────────────────────────────────────

function evaluateState(pid, O, R, turnNum) {
  const phase = _getGamePhase(O, turnNum);
  const myTerrs = _ownedTerrs(pid, O);
  const myTroops = _totalTroops(pid, O, R);
  const leader = _getLeader(O, R);

  // Border pressure: sum of (enemy troops on adjacent terr - my troops)
  const borderPressure = {};
  myTerrs.forEach(t => {
    const enemyNbs = _enemyNeighbors(t, pid, O);
    const inboundThreat = enemyNbs.reduce((s,nb)=>s+R[nb],0);
    borderPressure[t] = inboundThreat - R[t];
  });

  // Expansion value: for each enemy territory adjacent to mine, how much do we gain?
  const expansionValue = {};
  myTerrs.forEach(t => {
    const enemyNbs = _enemyNeighbors(t, pid, O);
    enemyNbs.forEach(nb => {
      if(expansionValue[nb] !== undefined) return;
      // Base value = troop advantage ratio, plus continent completion bonus
      const ratio = R[t] / Math.max(R[nb], 1);
      let contBonus = 0;
      CONT.forEach(c => {
        if(!c.ids.includes(nb)) return;
        const owned = c.ids.filter(id=>O[id]===pid).length;
        const total = c.ids.length;
        // Near-complete bonus: quadratic
        contBonus += c.bonus * Math.pow((owned+1)/total, 2);
        // Disruption bonus: enemy owns full continent
        if(c.ids.every(id=>O[id]===O[nb])) contBonus += c.bonus * 2.0;
      });
      expansionValue[nb] = ratio + contBonus;
    });
  });

  // Per-player metrics for coalition/grudge bonuses
  const playerMetrics = {};
  [0,1,2,3].forEach(p => {
    if(p===pid) return;
    if(!O.some(o=>o===p)) return;
    playerMetrics[p] = {
      terrs: _ownedTerrs(p,O).length,
      troops: _totalTroops(p,O,R),
      isLeader: p===leader,
      hasGrudge: !!(grudges[pid]&&grudges[pid][p]),
    };
  });

  return { phase, myTerrs, myTroops, leader, borderPressure, expansionValue, playerMetrics };
}

// ─── MODULE 2: ACTION GENERATOR ──────────────────────────────────────────────

function generateReinforceTargets(pid, O, R, pool, stateEval) {
  const { phase, borderPressure } = stateEval;
  const stackCap = phase==='early' ? 10 : (phase==='mid' ? 15 : 14);
  const myTerrs = _ownedTerrs(pid, O);
  const actions = [];

  myTerrs.forEach(t => {
    const maxAdd = stackCap - R[t];
    if(maxAdd <= 0) return;
    const canAdd = Math.min(maxAdd, pool);
    if(canAdd <= 0) return;
    // Split into 1..canAdd options; scorer will pick best amount
    actions.push({ type:'reinforce', terr:t, amount:canAdd });
  });

  return actions;
}

function generateAttackActions(pid, O, R, stateEval) {
  const actions = [];
  stateEval.myTerrs.forEach(from => {
    if(R[from] < 2) return; // need at least 2 to attack
    const enemyNbs = _enemyNeighbors(from, pid, O);
    enemyNbs.forEach(to => {
      if(O[to] === pid) return;
      actions.push({ type:'attack', from, to,
        attackers: R[from]-1, defenders: R[to] });
    });
  });
  return actions;
}

function generateFortifyActions(pid, O, R, stateEval) {
  const actions = [];
  const myTerrs = stateEval.myTerrs;

  // BFS reachability within owned territories
  function canReach(a, b) {
    const visited = new Set([a]);
    const queue = [a];
    while(queue.length) {
      const cur = queue.shift();
      if(cur===b) return true;
      Object.keys(ADJ[cur]||{}).map(Number).forEach(nb => {
        if(!visited.has(nb) && O[nb]===pid) { visited.add(nb); queue.push(nb); }
      });
    }
    return false;
  }

  myTerrs.forEach(from => {
    if(R[from] < 2) return;
    const moveable = R[from] - 1;
    myTerrs.forEach(to => {
      if(from===to) return;
      if(!canReach(from, to)) return;
      actions.push({ type:'fortify', from, to, amount: moveable });
    });
  });
  return actions;
}

// ─── MODULE 3: UTILITY SCORER ────────────────────────────────────────────────

// Sigmoid win-probability calibrated to RISK dice statistics
function combatWinProbability(attackers, defenders) {
  const ratio = attackers / Math.max(defenders, 0.5);
  return 1 - 1 / (1 + Math.pow(ratio / 1.35, 2.3));
}

function scoreReinforce(action, pid, O, R, stateEval, weights) {
  const { t, amount } = action;
  const { borderPressure, expansionValue, phase } = stateEval;

  // Defensive value: how threatened is this territory?
  const pressure = borderPressure[t] || 0;
  const defValue = Math.max(0, pressure) / Math.max(amount, 1);

  // Offensive value: does adding troops here enable attacks?
  const newTroops = R[t] + amount;
  const enemyNbs = _enemyNeighbors(t, pid, O);
  let offValue = 0;
  enemyNbs.forEach(nb => {
    const before = combatWinProbability(R[t]-1, R[nb]);
    const after  = combatWinProbability(newTroops-1, R[nb]);
    const expVal = stateEval.expansionValue[nb] || 1;
    offValue += (after - before) * expVal;
  });

  // Positional: border territory bonus
  const isBorder = enemyNbs.length > 0;
  const positional = isBorder ? 1.2 : 0.5;

  const territorial = offValue;
  const defensive = defValue;
  const troop_adv = amount / Math.max(_totalTroops(pid,O,R), 1);
  const risk = pressure > 0 ? 0.5 : 0.0; // risk = we need to reinforce here

  return (
    weights.territorial * territorial +
    weights.defensive   * defensive +
    weights.troop_adv   * troop_adv +
    weights.positional  * positional +
    weights.risk        * (-risk) // higher risk weight → prefer defensive plays
  );
}

function scoreAttack(action, pid, O, R, stateEval, weights, phase) {
  const { from, to, attackers, defenders } = action;
  const winP = combatWinProbability(attackers, defenders);

  // Territorial gain
  let contBonus = 0;
  CONT.forEach(c => {
    if(!c.ids.includes(to)) return;
    const owned = c.ids.filter(id=>O[id]===pid).length;
    const total = c.ids.length;
    contBonus += c.bonus * Math.pow((owned+1)/total, 2);
    if(c.ids.every(id=>O[id]===O[to])) contBonus += c.bonus * 2.0;
  });

  const territorialGain = winP * (1 + contBonus);

  // Expected troop advantage after combat
  const expectedAtLoss = attackers * (1 - winP) * 0.4;
  const expectedDefLoss = defenders * winP * 0.7;
  const troopAdv = (expectedDefLoss - expectedAtLoss) / Math.max(R[from], 1);

  // Grudge / leader bonus
  const targetOwner = O[to];
  let grudgeBonus = 0;
  if(grudges[pid]&&grudges[pid][targetOwner]) grudgeBonus = 0.4;
  if(stateEval.leader===targetOwner && targetOwner!==pid) grudgeBonus += 0.5;

  // Risk: probability of leaving from exposed
  const remainAfterAttack = R[from] - attackers; // always 1
  const fromEnemyNbs = _enemyNeighbors(from, pid, O).filter(nb=>nb!==to);
  const exposureRisk = fromEnemyNbs.reduce((s,nb)=>s+R[nb],0) / Math.max(R[from], 1);

  // Positional: does taking this territory close off a continent?
  let positional = winP * 0.5;
  CONT.forEach(c => {
    if(!c.ids.includes(to)) return;
    const owned = c.ids.filter(id=>O[id]===pid).length;
    if(owned === c.ids.length - 1) positional += c.bonus * 0.8; // one away from complete
  });

  return (
    weights.territorial * territorialGain +
    weights.defensive   * (-exposureRisk * 0.3) +
    weights.troop_adv   * troopAdv +
    weights.positional  * positional +
    weights.risk        * (-exposureRisk * 0.5)
  ) + grudgeBonus;
}

function scoreFortify(action, pid, O, R, stateEval, weights) {
  const { from, to, amount } = action;
  const { borderPressure } = stateEval;

  const fromPressure = borderPressure[from] || 0;
  const toPressure   = borderPressure[to]   || 0;

  // Moving troops from low-threat to high-threat = good
  const pressureDelta = toPressure - fromPressure;

  // Consolidating: enemy neighbors count of destination
  const toEnemyNbs = _enemyNeighbors(to, pid, O).length;
  const fromEnemyNbs = _enemyNeighbors(from, pid, O).length;

  // Defensive: moving to border territory
  const defensive = toEnemyNbs > 0 ? Math.max(pressureDelta, 0) / Math.max(amount,1) : 0;

  // Offensive: stacking for a future attack (to has neighbors we want to attack)
  const offPotential = toEnemyNbs * amount / Math.max(_totalTroops(pid,O,R),1);

  // Risk: leaving from undefended
  const fromRemainder = R[from] - amount;
  const riskLeaving = fromEnemyNbs > 0 && fromRemainder < 2 ? 0.8 : 0.0;

  return (
    weights.territorial * offPotential * 0.4 +
    weights.defensive   * defensive +
    weights.troop_adv   * (amount / Math.max(_totalTroops(pid,O,R),1)) * 0.3 +
    weights.positional  * (toEnemyNbs > fromEnemyNbs ? 0.5 : -0.2) +
    weights.risk        * (-riskLeaving)
  );
}

// ─── MODULE 4: DECISION SELECTOR ─────────────────────────────────────────────

function selectBestAction(scoredActions) {
  if(!scoredActions.length) return null;
  const best = Math.max(...scoredActions.map(a=>a.score));
  // Tie-breaking: pick randomly among all within EPSILON of best
  const candidates = scoredActions.filter(a => a.score >= best - DECISION_EPSILON);
  return candidates[Math.floor(Math.random()*candidates.length)];
}

// ─── AI PLAY ─────────────────────────────────────────────────────────────────

function aiPlay(pid, ow, tr, turnNum) {
  const O = ow.slice();
  const R = tr.slice();
  const personality = PLAYERS[pid].personality || 'admiral';
  let weights = { ...PERSONALITY_WEIGHTS[personality] || PERSONALITY_WEIGHTS.admiral };

  const phase = _getGamePhase(O, turnNum);
  const myTerrCount = _ownedTerrs(pid, O).length;

  // Desperation mode: boost territorial, suppress risk aversion
  if(myTerrCount <= 3 && phase !== 'early') {
    weights = { ...weights,
      territorial: weights.territorial * 1.6,
      risk: weights.risk * 0.5
    };
  }

  const troopsBefore = _totalTroops(pid, O, R);

  // ── REINFORCE ──────────────────────────────────────────────────────────────
  {
    let pool = calcReinf(pid, O);
    const stateEval = evaluateState(pid, O, R, turnNum);

    const actions = generateReinforceTargets(pid, O, R, pool, stateEval);
    const scored = actions.map(a => ({
      ...a, score: scoreReinforce(a, pid, O, R, stateEval, weights)
    }));

    // Greedy: keep reinforcing one territory at a time until pool exhausted
    let remaining = pool;
    while(remaining > 0 && scored.length > 0) {
      const best = selectBestAction(scored);
      if(!best) break;
      const add = Math.min(best.amount, remaining);
      R[best.terr] += add;
      remaining -= add;
      // Remove this option so we don't stack infinitely
      const idx = scored.indexOf(best);
      scored.splice(idx, 1);
      // Re-score remaining after placement
      scored.forEach(a => {
        const freshState = evaluateState(pid, O, R, turnNum);
        a.score = scoreReinforce(a, pid, O, R, freshState, weights);
        a.amount = Math.min(a.amount, remaining);
      });
    }

    // Troop accounting guard
    const afterReinf = _totalTroops(pid, O, R);
    if(afterReinf !== troopsBefore + pool) {
      // Correct any accounting error silently
      const diff = (troopsBefore + pool) - afterReinf;
      const myTerrs = _ownedTerrs(pid, O);
      if(diff > 0 && myTerrs.length) R[myTerrs[0]] += diff;
    }
  }

  const troopsAfterReinf = _totalTroops(pid, O, R);
  let conquered = 0;

  // ── ATTACK ─────────────────────────────────────────────────────────────────
  {
    const maxIter = MAX_ATTACKS[personality] || 12;
    const marchRatio = MARCH_RATIO[personality] || 0.4;

    // Conquest cap
    let conquestCap;
    if(turnNum <= 2)          conquestCap = 1;
    else if(phase==='early')  conquestCap = personality==='berserker' ? 3 : 2;
    else if(phase==='mid')    conquestCap = personality==='berserker' ? 6 : 3;
    else                      conquestCap = personality==='berserker' ? 8 : 4;

    // Phase stack cap
    const stackCap = phase==='early' ? 10 : (personality==='berserker' ? 18 : (phase==='mid' ? 15 : 14));

    let iter = 0;
    while(iter < maxIter && conquered < conquestCap) {
      const stateEval = evaluateState(pid, O, R, turnNum);
      const actions = generateAttackActions(pid, O, R, stateEval);
      if(!actions.length) break;

      const scored = actions.map(a => ({
        ...a, score: scoreAttack(a, pid, O, R, stateEval, weights, phase)
      }));

      const best = selectBestAction(scored);
      if(!best) break;

      // Retreat check for cautious personalities
      const at = best.attackers;
      if((personality==='turtle'||personality==='admiral') && at<=2) break;
      if(personality==='opportunist' && at<=3) break;

      // Win probability gate — don't attack suicidally
      const winP = combatWinProbability(best.attackers, best.defenders);
      if(winP < 0.15) break;

      // Resolve combat
      const result = resolveCombat(best.attackers, best.defenders);
      if(result.attackerWins) {
        const marchTroops = Math.max(1, Math.floor(best.attackers * marchRatio));
        const actualMarch = Math.min(marchTroops, R[best.from]-1);
        R[best.from] -= actualMarch;
        O[best.to] = pid;
        R[best.to] = actualMarch;
        conquered++;

        // Record grudge against defeated owner (use original ow, since O is mutated)
        const prevO = ow[best.to];
        if(grudges[pid] && prevO !== pid) {
          grudges[pid][prevO] = (grudges[pid][prevO]||0) + 1;
        }
      } else {
        // Attacker loses troops proportionally
        const atLoss = Math.max(1, Math.floor(best.attackers * (1-winP) * 0.6));
        R[best.from] = Math.max(1, R[best.from] - atLoss);
      }

      iter++;
    }

    // Troop accounting guard after attack phase
    const afterAttack = _totalTroops(pid, O, R);
    // Allow troop loss (combat), but no creation
    if(afterAttack > troopsAfterReinf) {
      const overflow = afterAttack - troopsAfterReinf;
      const myTerrs = _ownedTerrs(pid, O);
      if(myTerrs.length) R[myTerrs[0]] = Math.max(1, R[myTerrs[0]] - overflow);
    }
  }

  const troopsAfterAttack = _totalTroops(pid, O, R);

  // ── FORTIFY ────────────────────────────────────────────────────────────────
  {
    const stateEval = evaluateState(pid, O, R, turnNum);
    const actions = generateFortifyActions(pid, O, R, stateEval);
    if(actions.length) {
      const scored = actions.map(a => ({
        ...a, score: scoreFortify(a, pid, O, R, stateEval, weights)
      }));
      const best = selectBestAction(scored);
      if(best && best.score > 0.1) {
        R[best.to]   += best.amount;
        R[best.from] -= best.amount;
      }
    }

    // Troop accounting guard after fortify
    const afterFortify = _totalTroops(pid, O, R);
    if(afterFortify !== troopsAfterAttack) {
      const diff = troopsAfterAttack - afterFortify;
      const myTerrs = _ownedTerrs(pid, O);
      if(myTerrs.length) R[myTerrs[0]] += diff;
    }
  }

  // Age and prune grudges
  if(grudges[pid]) {
    Object.keys(grudges[pid]).forEach(k => {
      grudges[pid][k]--;
      if(grudges[pid][k] <= 0) delete grudges[pid][k];
    });
  }

  // Record momentum
  momentumLog[pid] = { conquered };

  return { owners: O, troops: R, conquered };
}
