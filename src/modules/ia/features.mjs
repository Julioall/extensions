// Extração de atributos textuais em português, sem dependências ou rede.
const stop = new Set('a o as os um uma uns umas de do da dos das em no na nos nas ao aos por para com sem sob sobre entre e ou que se sua seu suas seus este esta esse essa isto isso ele ela eles elas voce voces como qual quais quando onde ser estar ter sao seja foi mais menos muito cada todo toda todos todas atividade tarefa enunciado material aluno alunos envio resposta respostas realizar realize fazer faca elaborar elabore apresentar apresente entregar entregue desenvolver desenvolva utilizar utilize conforme seguir seguinte orientacao orientacoes exemplo exemplos curso modulo etapa etapas arquivo documento texto trabalho exercicio pratica praticas produza produzir anexe anexar analise analisar descreva descrever explique explicar identifique identificar liste listar informe informar'.split(' '));
const normalize = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function stem(w) {
  if (w.length > 5 && w.endsWith('oes')) return w.slice(0,-3)+'ao';
  if (w.length > 5 && w.endsWith('ais')) return w.slice(0,-3)+'al';
  if (w.length > 4 && w.endsWith('s') && !w.endsWith('is')) return w.slice(0,-1);
  return w;
}
function tokens(text) { return (normalize(text).match(/[a-z][a-z0-9]{2,}/g)||[]).filter(w=>!stop.has(w)).map(stem); }
const set = arr => new Set(arr);
const common = (a,b) => [...a].filter(t=>b.has(t));
const pairs = arr => set(arr.slice(1).map((w,i)=>arr[i]+' '+w));
export const FEATURE_NAMES = ['shared_words','target_coverage','candidate_coverage','cosine','distinct_words','distinct_coverage','shared_pairs','distinct_pairs'];
export function features(target, candidates) {
  const t=tokens(target), ts=set(t), tp=pairs(t);
  const cs=candidates.map(text=>{const words=tokens(text);return {words:set(words),pairs:pairs(words)};});
  return cs.map((c,i)=>{
    const shared=common(ts,c.words), bigrams=common(tp,c.pairs);
    const distinct=shared.filter(w=>!cs.some((other,j)=>j!==i&&other.words.has(w)));
    const distinctPairs=bigrams.filter(w=>!cs.some((other,j)=>j!==i&&other.pairs.has(w)));
    return [Math.min(shared.length,12)/12,shared.length/Math.max(1,ts.size),shared.length/Math.max(1,c.words.size),shared.length/Math.sqrt(Math.max(1,ts.size*c.words.size)),Math.min(distinct.length,8)/8,distinct.length/Math.max(1,ts.size),Math.min(bigrams.length,6)/6,Math.min(distinctPairs.length,5)/5];
  });
}
