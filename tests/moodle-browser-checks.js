async function checks() {
  const expect = (actual, wanted, test) => {
    if (JSON.stringify(actual) !== JSON.stringify(wanted)) {
      throw Error(test + ' · esperado ' + JSON.stringify(wanted) + ' · obtido ' + JSON.stringify(actual));
    }
  };
  const doc = id => new DOMParser().parseFromString(document.getElementById(id).innerHTML,'text/html');
  const fieg = location.origin;
  const dn = 'https://ead.senai.br';
  const courseIds = page => {
    const snapshot = ModulesDashboard.snapshot(ModulesDashboard.select(page));
    return [snapshot.courses.map(c => c.courseId), snapshot.limited];
  };
  const filtered = doc('cursos-fieg');
  expect(courseIds(filtered),[['101'],true],'lista FIEG com filtro');
  filtered.querySelector('input').value = '';
  expect(courseIds(filtered),[['101','102'],true],'lista FIEG sem filtro');
  location.origin = dn;
  location.href = dn + '/my/';
  expect(courseIds(doc('cursos-dn')),[['201'],false],'lista DN e cartão oculto');

  const category = dn + '/course/index.php?categoryid=9';
  expect(IMN.pages.collectCourses(doc('categoria'),category).map(c=>c.courseId),['301'],'categoria');
  expect(IMN.pages.collectCategoryPages(doc('categoria'),category).length,1,'paginação da categoria');
  const assignments = IMN.pages.collectAssignments(doc('curso-dn'),dn+'/course/view.php?id=201');
  expect(assignments.map(a=>[a.assignmentId,a.fromIndex]),[['401',false],['402',true]],'atividade e índice');
  expect(IMN.pages.parsePendingInfo(doc('atividade')),{kind:'count',count:2},'resumo de pendências');

  const gradingUrl = dn + '/mod/assign/view.php?id=401&action=grading';
  const submissions = doc('envios');
  expect(IMN.moodle.readSubmissionFiles(submissions).get('501'),1,'arquivos na lista de envios');
  expect(IMN.moodle.readiness(submissions,{href:gradingUrl}).quickEnabled,false,'avaliação rápida desativada');
  const grading = doc('lancamento');
  expect(IMN.moodle.readiness(grading,{href:gradingUrl}).ok,true,'tela de lançamento');
  const rows = IMN.moodle.readRows(grading);
  expect(rows.map(r=>[r.userId,r.release,Boolean(r.gradeIssue)]),[
    ['501','released',false],['502','pending',true],['503','unknown',true]
  ],'evidências de bloqueio e liberação');
  const record = id => ({id,issues:[],grade:{empty:false,canonical:'90'},feedback:''});
  const plan = IMN.plan.buildPlan(rows.map(r=>record(r.userId)),rows,{overwriteGrade:true});
  expect(plan.items.map(i=>i.status),['ready','blocked','blocked'],'prévia de lançamento');
  const fields = IMN.reconcile.classify([
    {userId:'501',field:'grade',to:'80'}, {userId:'502',field:'grade',to:'80'}
  ],{found:new Map(rows.map(r=>[r.userId,r]))});
  expect(fields.map(f=>[f.status,f.release]),[['conferido','released'],['nao_verificado','pending']],'conferência separada da liberação');

  const completion = await ModulesCompletion.load(201,dn,new AbortController().signal,async url=>({
    url,text:document.getElementById('conclusao').innerHTML
  }));
  expect(ModulesCompletion.label(completion,501),'1/2 concluídas · 1 pendentes · Pendentes (1): Atividade B','conclusão por ID');
  expect(ModulesCompletion.label(completion,502).includes('Sem aprovação (1): Atividade A'),true,'sem aprovação');
  expect(ModulesCompletion.label(completion,999),'Não verificado no relatório de conclusão','aluno fora do relatório');
  expect(ModulesCompletion.label(null,501),'Conclusão indisponível','relatório não disponível');
  const blob = await modulesReportXlsx.build({units:[
    {name:'UC A',rows:[{id:501,name:'Estudante A',access:'Ontem',grade:80,completion:ModulesCompletion.label(completion,501)}]},
    {name:'UC B',rows:[{id:501,name:'Estudante A',access:'Nunca',grade:null,completion:'Conclusão indisponível'}]}
  ]});
  const xlsx = new TextDecoder().decode(await blob.arrayBuffer());
  expect(xlsx.includes('autoFilter ref="A2:G3"') && xlsx.includes('mergeCell ref="E1:G1"'),true,'agrupamento das colunas XLSX');
  expect(xlsx.includes('CONCLUSÃO DAS ATIVIDADES') && xlsx.includes('Conclusão indisponível'),true,'conteúdo do XLSX');
}
checks().then(()=>'PASS',error=>error.message).then(result=>{
  const out=document.createElement('pre');
  out.id='test-result';
  out.textContent=result;
  document.body.replaceChildren(out);
});
