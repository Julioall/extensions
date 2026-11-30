import {rankCandidates} from '../modules/ia/ranker.mjs';
// Os pesos e a inferência pertencem à extensão. Nenhuma API externa é chamada.
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(message?.type!=='senai:local-rank')return false;
  let origin='';try{origin=new URL(sender.url).origin;}catch{}
  if(sender.id!==chrome.runtime.id||sender.frameId!==0||!['https://ead.senai.br','https://ead.fieg.com.br'].includes(origin))return false;
  try{
    if(JSON.stringify(message).length>12000)respond({status:'sem_evidencia_textual',id:null});
    else respond(rankCandidates(message));
  }catch{respond({status:'falha_local',id:null});}
  return false;
});
