const CARD_SYM={infantry:"⚔",cavalry:"🐎",artillery:"💣",wild:"★"};
const CARD_CLR={infantry:"#69f0ae",cavalry:"#29b6f6",artillery:"#ff5252",wild:"#ffd740"};
const CARD_TYPES=["infantry","cavalry","artillery"];
const TRADE_VAL=[4,6,8,10,12,15,20,25,30,35,40,45,50,55,60];

function createDeck(){const c=[];for(let i=0;i<30;i++)c.push({territory:i,type:CARD_TYPES[i%3]});c.push({territory:-1,type:"wild"},{territory:-1,type:"wild"});for(let i=c.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[c[i],c[j]]=[c[j],c[i]];}return c;}
function findValidSets(h){if(h.length<3)return[];const s=[],w=h.filter(c=>c.type==="wild"),i=h.filter(c=>c.type==="infantry"),ca=h.filter(c=>c.type==="cavalry"),a=h.filter(c=>c.type==="artillery");if(i.length>=3)s.push(i.slice(0,3));if(ca.length>=3)s.push(ca.slice(0,3));if(a.length>=3)s.push(a.slice(0,3));if(i.length>=1&&ca.length>=1&&a.length>=1)s.push([i[0],ca[0],a[0]]);if(w.length>=1){const nw=h.filter(c=>c.type!=="wild");if(nw.length>=2)s.push([nw[0],nw[1],w[0]]);}return s;}
const roll=()=>Math.floor(Math.random()*6)+1;

const UNDERDOG_THRESHOLD = 5;
const UNDERDOG_MAX_BONUS = 3;
const OVEREXTEND_THRESHOLD = 15;
const OVEREXTEND_PENALTY = 0.85;
const CONTESTED_RADIUS = 1;

const momentumLog = {};

function calcReinf(pid, ow) {
  const owned = ow.filter(o => o === pid).length;
  let r = Math.max(3, Math.floor(owned / 3));

  CONT.forEach(c => {
    if (c.ids.every(id => ow[id] === pid)) {
      const borderTerrs = c.ids.filter(id => ADJ[id].some(nb => ow[nb] !== pid && ow[nb] >= 0));
      const enemyPressure = borderTerrs.reduce((sum, id) =>
        sum + ADJ[id].filter(nb => ow[nb] !== pid && ow[nb] >= 0).length, 0);
      if (enemyPressure >= 4) {
        r += Math.max(Math.ceil(c.bonus * 0.5), Math.floor(c.bonus * (1 - enemyPressure * 0.08)));
      } else {
        r += c.bonus;
      }
    }
  });

  const avgTerr = 30 / [0,1,2,3].filter(p => ow.some(o => o === p)).length;
  if (owned < UNDERDOG_THRESHOLD && owned < avgTerr * 0.6) {
    const gap = avgTerr - owned;
    r += Math.min(UNDERDOG_MAX_BONUS, Math.floor(gap * 0.4));
  }

  if (owned > OVEREXTEND_THRESHOLD) {
    r = Math.max(3, Math.floor(r * OVEREXTEND_PENALTY));
  }

  const mom = momentumLog[pid];
  if (mom && mom.conquered >= 3) {
    r += Math.min(2, Math.floor(mom.conquered * 0.5));
  }

  return r;
}

function resolveCombat(ac,dc){const aD=Array.from({length:ac},roll).sort((a,b)=>b-a);const dD=Array.from({length:dc},roll).sort((a,b)=>b-a);let aL=0,dL=0;for(let i=0;i<Math.min(aD.length,dD.length);i++){if(aD[i]>dD[i])dL++;else aL++;}return{aD,dD,aL,dL};}
