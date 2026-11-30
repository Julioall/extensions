import {features} from './features.mjs';
import {WEIGHTS,BIAS} from './model-weights.mjs';
export const MODEL = 'SENAI Local PT v1 (classificador textual)';
const no = status => ({status,id:null});
const clean = (s,n=1200) => String(s||'').split(/\n\s*Links do conteúdo:/i)[0].replace(/https?:\/\/[^\s]+/gi,' ').replace(/\s+/g,' ').trim().slice(0,n);
export function rankCandidates(input) {
  if (!Array.isArray(input?.candidates)||input.candidates.length<2||input.candidates.length>4) return no('sem_evidencia_textual');
  const target=clean(input.targetText);
  const candidates=input.candidates.map(c=>({id:String(c?.id||''),excerpt:clean(c?.excerpt)}));
  if (target.length<45||candidates.some(c=>!/^\d{1,30}$/.test(c.id)||c.excerpt.length<45)||new Set(candidates.map(c=>c.id)).size!==candidates.length) return no('sem_evidencia_textual');
  const scores=features(target,candidates.map(c=>c.excerpt)).map((f,i)=>{
    const z=BIAS+f.reduce((sum,v,j)=>sum+v*WEIGHTS[j],0);
    return {id:candidates[i].id,score:1/(1+Math.exp(-z)),distinct:f[4]};
  }).sort((a,b)=>b.score-a.score);
  const [best,second]=scores;
  // Conservador: não decide por título, semelhança genérica, empate ou pouca evidência.
  if(best.score<0.80||best.score-second.score<0.35||best.distinct<3/8) return no('inconclusivo');
  return {status:'sugerido',id:best.id,mode:'pt-local',model:MODEL,score:Math.round(best.score*1000)/1000};
}
