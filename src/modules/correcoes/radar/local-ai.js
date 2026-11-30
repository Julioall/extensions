// Classificador incorporado ao service worker; pronto sem configuração ou downloads.
(function(root){
  'use strict';
  const MODEL='SENAI Local PT v1 (classificador textual)';
  const clean=(s,n)=>String(s||'').split(/\n\s*Links do conteúdo:/i)[0].replace(/https?:\/\/[^\s]+/gi,' ').trim().slice(0,n);
  async function chooseStatement(assignment,candidates,{targetText=''}={}){
    const no=status=>({status,id:null});
    if(!Array.isArray(candidates)||candidates.length<2)return no('nao_necessario');
    if(candidates.length>4)return no('candidatos_excedidos');
    const target=clean(targetText,1200);
    const reduced=candidates.map(c=>({id:String(c.id),excerpt:clean(c.excerpt,1200)}));
    if(target.length<45||reduced.some(c=>c.excerpt.length<45))return no('sem_evidencia_textual');
    if(!root.chrome?.runtime?.sendMessage)return no('falha_local');
    return new Promise(resolve=>{
      const timer=setTimeout(()=>resolve(no('tempo_esgotado')),10000);
      const finish=r=>{clearTimeout(timer);resolve(r);};
      try{
        root.chrome.runtime.sendMessage({type:'senai:local-rank',targetText:target,candidates:reduced},r=>{
          if(root.chrome.runtime.lastError||!r)return finish(no('falha_local'));
          if(r.status==='sugerido'&&reduced.some(c=>c.id===r.id)&&r.mode==='pt-local')return finish({status:'sugerido',id:r.id,mode:r.mode,model:MODEL,score:r.score});
          return finish(no(['sem_evidencia_textual','inconclusivo','falha_local'].includes(r.status)?r.status:'inconclusivo'));
        });
      }catch{finish(no('falha_local'));}
    });
  }
  root.IMN.localAI={MODEL,chooseStatement};
})(globalThis);
