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
  for (const mode of ['cursos-dn','cursos-dn-lista']) {
    const page = doc(mode);
    expect(ModulesDashboard.snapshot(ModulesDashboard.select(page)).courses[0].name,
      'UC de teste DN','nome real da UC em '+mode);
  }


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

  const loadBatchActivity = async (cmid, courseId, course, name) => {
    const batchDoc = doc('lancamento');
    const navigation = batchDoc.createElement('nav');
    navigation.className = 'breadcrumb';
    const courseLink = batchDoc.createElement('a');
    courseLink.href = '/course/view.php?id=' + courseId;
    courseLink.textContent = course;
    navigation.append(courseLink);
    const heading = batchDoc.createElement('h1');
    heading.textContent = name;
    batchDoc.body.append(navigation,heading);
    const grade = batchDoc.querySelector('td.grade');
    for (const target of [
      dn + '/mod/assign/view.php?id=' + cmid + '&action=grader&userid=999',
      'https://example.test/mod/assign/view.php?id=' + cmid + '&action=grader&userid=501',
      '/mod/assign/view.php?id=' + cmid + '&action=grader&userid=501&rownum=0'
    ]) {
      const link = batchDoc.createElement('a');
      link.setAttribute('href',target);
      grade.append(link);
    }
    const info = await IMN.batchLoader.loadActivity(cmid, {
      origin:dn, governor:{run:fn=>fn()}, fetchDoc:async url=>({doc:batchDoc,finalUrl:url})
    });
    const activityPlan = IMN.plan.buildPlan(
      info.rows.map((row,i)=>({...record(row.userId),rowNumber:i+1})), info.rows, {overwriteGrade:true}
    );
    activityPlan.items.forEach(item => { item.alerts = []; });
    return { cmid, info, plan:activityPlan };
  };
  const activities = [
    await loadBatchActivity(401,201,'UC A','Atividade A'),
    await loadBatchActivity(402,201,'UC A','Atividade B'),
    await loadBatchActivity(403,202,'UC B','Atividade C')
  ];
  const bar = document.createElement('div');
  document.body.append(bar);
  const batch = IMN.batchUi.init(document,window,{}, {el:bar});
  Object.assign(batch.state,{ phase:'preview',activities,split:{groups:activities.map(a=>({rows:a.plan.items}))} });
  batch.open();
  const groups = [...batch.backdrop.querySelectorAll('.imn-learner-course')];
  expect(groups.map(group=>[group.querySelector('h3').textContent,
    [...group.querySelectorAll('h4')].map(heading=>heading.textContent)]),
    [['UC A',['Atividade A','Atividade B']],['UC B',['Atividade C']]],'agrupamento da prévia');
  const activity = groups[0].querySelector('.imn-learner-activity');
  expect(activity.querySelector('header a').href,dn+'/mod/assign/view.php?id=401','link da atividade');
  const learnerLinks = [...activity.querySelectorAll('[role=listitem] a')];
  expect(learnerLinks.map(a=>a.textContent),['Conferir entrega','Lista de envios','Lista de envios'],'links por aluno');
  expect(learnerLinks[0].href,dn+'/mod/assign/view.php?id=401&action=grader&userid=501','avaliação do aluno correto');
  expect(learnerLinks[0].target,'_blank','abre em outra aba');
  expect(learnerLinks[1].href.includes('action=grading'),true,'link de fallback para envios');
  const selector = activity.querySelector('input[type=checkbox]');
  selector.click();
  expect(batch.state.excluded.has('401:1'),true,'seleção preservada no agrupamento');
  await batch.start();
  expect(batch.state.phase,'preview','contexto invalidado mantém a prévia');
  expect(batch.state.error.includes('Recarregue esta aba do Moodle'),true,'orientação de recarga antes do envio');
  expect(batch.backdrop.querySelector('.imn-confirm').disabled,true,'confirmação bloqueada sem contexto');

  const blob = await modulesReportXlsx.build({units:[
    {name:'UC A',rows:[{id:501,name:'Estudante A',access:'Ontem',grade:80}]},
    {name:'UC B',rows:[{id:501,name:'Estudante A',access:'Nunca',grade:null}]}
  ]});
  const xlsx = new TextDecoder().decode(await blob.arrayBuffer());
  expect(xlsx.includes('autoFilter ref="A2:E3"') && xlsx.includes('mergeCell ref="D1:E1"'),true,'agrupamento das colunas XLSX');
  expect(xlsx.includes('ÚLTIMO ACESSO') && xlsx.includes('NOTA TOTAL') && !xlsx.includes('CONCLUSÃO DAS ATIVIDADES'),true,'somente acesso e nota por UC');

  const reportGroups = [
    {code:'1',courses:[{id:201,unitName:'UC atual'},{id:202,unitName:'UC futura',startDate:'01/01/2099'}]},
    {code:'2',courses:[{id:203,unitName:'Outra UC futura',status:'Não iniciada'}]}
  ];
  const options = {scope:{limited:true,label:'Meus cursos'},destination:'Downloads/Relatorios Moodle/'};
  const pendingSelection = ModulesReportSelection.selectUnits(reportGroups,options);
  const dialog = document.querySelector('#modules-reports-selection');
  const boxes = [...dialog.querySelectorAll('input[type=checkbox]')];
  const selectButton = label => [...dialog.querySelectorAll('button')].find(button => button.textContent === label);
  const generate = selectButton('Gerar relatório');
  expect(boxes.map(box=>box.checked),[true,false,false],'UCs futuras desmarcadas por padrão');
  expect(dialog.textContent.includes('paginada'),true,'aviso de escopo da página');
  selectButton('Desmarcar todas').click();
  expect(generate.disabled,true,'impede gerar sem UCs');
  selectButton('Restaurar seleção inicial').click();
  boxes[0].click();
  boxes[2].click();
  generate.click();
  expect((await pendingSelection).map(group=>[group.code,group.courses.map(course=>course.id)]),[['2',[203]]],
    'gera somente as UCs selecionadas, inclusive inclusão manual');
  const cancelledSelection = ModulesReportSelection.selectUnits(reportGroups,options);
  document.querySelector('#modules-reports-selection').dispatchEvent(new Event('cancel',{cancelable:true}));
  expect(await cancelledSelection,[],'fechar o diálogo cancela a exportação');


}
checks().then(()=>'PASS',error=>error.message).then(result=>{
  const out=document.createElement('pre');
  out.id='test-result';
  out.textContent=result;
  document.body.replaceChildren(out);
});
