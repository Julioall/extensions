/* Leitura compartilhada, sem depender do idioma ou da posição das colunas. */
(() => {
  'use strict';
  if (globalThis.ModulesParticipants) return;
  const clean = v => String(v ?? '').replace(/\s+/g,' ').trim();
  const norm = v => clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const idOf = v => /^[1-9]\d{0,9}$/.test(String(v ?? '')) ? Number(v) : null;
  const aliases = {fullname:['first name / last name','first name','full name','nome completo','nome / sobrenome','nome','nome e sobrenome'],email:['email address','e-mail','email','endereco de e-mail','endereco de email'],roles:['roles','role','papeis','papel','funcoes','funcao'],groups:['groups','grupos'],lastaccess:['last access to course','last access','ultimo acesso ao curso','ultimo acesso'],status:['status','situacao','situacao da matricula']};
  function text(el) {
    if (!el) return '';
    const copy=el.cloneNode(true);
    copy.querySelectorAll('.commands,.quickediticon,.userinitials,.userpicture,.accesshide,.sr-only,.visually-hidden,[role="img"],button,script,style').forEach(n=>n.remove());
    return clean(copy.textContent);
  }
  function columns(table,base) {
    const result=new Map();
    for(const h of table.querySelectorAll('thead th, thead td')) {
      const keys=new Set();
      for(const n of [h,...h.querySelectorAll('[data-column],a[href]')]) {
        const key=n.getAttribute('data-column'); if(Object.hasOwn(aliases,key)) keys.add(key);
        if(n.matches('a[href]')) try {
          const u=new URL(n.getAttribute('href'),base);
          if(u.origin!==base)continue;
          const k=u.searchParams.get('thide')||u.searchParams.get('tsort');
          if(Object.hasOwn(aliases,k))keys.add(k);
        }catch{}
      }
      if(!keys.size) for(const [k,labels] of Object.entries(aliases)) if(labels.includes(norm(text(h)))) keys.add(k);
      if(keys.size>1)throw Error('Cabeçalho de participantes ambíguo.');
      if(!keys.size)continue;
      const key=[...keys][0];
      if(result.has(key))throw Error(`Coluna de participantes duplicada: ${key}.`);
      result.set(key,{cls:[...h.classList].find(c=>/^c\d+$/.test(c)),index:h.cellIndex});
    }
    return result;
  }
  function cell(tr,col) {
    if(!col)return null;
    const cells=[...tr.cells];
    if(col.cls){const match=cells.filter(c=>c.classList.contains(col.cls));if(match.length>1)throw Error('Linha de participantes com coluna duplicada.');return match[0]||null;}
    return cells[col.index]||null;
  }
  function kind(role) {
    const r=norm(role);
    const student=/\b(alun[oa]s?|estudantes?|students?|aprendi[sz](?:es)?|discentes?|learners?)\b/.test(r);
    const monitor=/\b(monitor(?:a|es|as)?)\b/.test(r);
    const staff=monitor||/\b(tutor(?:a|es|as)?|professor(?:a|es|as)?|docentes?|teachers?|coordenacao|coordenador(?:a|es|as)?|manager|administrador|guest|visitante|mediacao)\b/.test(r);
    return student&&staff?'Ambíguo':student?'Aluno':monitor?'Monitor':staff?'Outro':'Desconhecido';
  }
  function read(doc,base,courseId) {
    const table=doc.querySelector('table#participants');
    if (!table) throw Object.assign(new Error('Tabela de participantes não encontrada no Moodle.'), {
      code: 'PARTICIPANTS_MISSING_TABLE'
    });
    const cols=columns(table,base);
    const rows=[],seen=new Set();
    for(const tr of table.querySelectorAll('tbody tr')) {
      if(tr.classList.contains('emptyrow'))continue;
      const nameCell=cell(tr,cols.get('fullname'));
      const search=nameCell||tr;
      const links=[...search.querySelectorAll('a[href]')].flatMap(a=>{
        try {const u=new URL(a.getAttribute('href'),base);const id=idOf(u.searchParams.get('id'));const course=u.searchParams.get('course');
          return u.origin===base&&/^\/user\/(view|profile)\.php$/.test(u.pathname)&&id&&(!course||Number(course)===Number(courseId))?[{a,u,id}]:[];
        }catch{return [];}
      });
      if (!links.length) {
        const hasProfileLink = tr.querySelector('a[href*="/user/view.php"], a[href*="/user/profile.php"]');
        if ((nameCell && text(nameCell)) || hasProfileLink || tr.querySelector('input[type="checkbox"][name]')) {
          throw Object.assign(new Error('Linha de participante sem ID de perfil reconhecível.'), {
            code: 'PARTICIPANTS_INVALID_ROW'
          });
        }
        continue;
      }
      if(new Set(links.map(l=>l.id)).size!==1)throw Error('Identidade de participante ambígua.');
      const {a,u,id}=links.find(l=>text(l.a))||links[0];
      if(seen.has(id))throw Error('Participante duplicado na mesma página.');seen.add(id);
      const roleCell=cell(tr,cols.get('roles'))||tr.querySelector('[data-itemtype="user_roles"]')?.closest('td,th');
      const role=text(roleCell?.querySelector('.quickeditlink')||roleCell);
      const access=text(cell(tr,cols.get('lastaccess')));
      const statusCell=cell(tr,cols.get('status'));
      const type=kind(role);
      rows.push({id,name:text(a),role,student:type==='Aluno',kind:type,access,email:text(cell(tr,cols.get('email'))),enrol:statusCell?.querySelector('[data-status]')?.getAttribute('data-status')||text(statusCell),profile:u.href});
    }
    const body=clean(doc.querySelector('[data-region="participant-count"]')?.textContent || [...doc.querySelectorAll('p,h2,h3')].map(n=>n.textContent).join(' '));
    const match=body.match(/\b([\d.,]+)\s+(?:participants?\s+found|participantes?\s+encontrad[oa]s?)\b/i);
    const total=match?Number(match[1].replace(/[.,]/g,'')):null;
    return {rows,total};
  }
  // Só aceita categoria explicitamente rotulada com código numérico de turma;
  // nunca agrupa pelo simples ID de categoria ou pelo nome genérico da UC.
  function turma(doc,base) {
    const matches=[];
    for(const a of doc.querySelectorAll('.breadcrumb a[href], #page-navbar a[href]'))try{
      const u=new URL(a.getAttribute('href'),base);
      const m=text(a).match(/^(\d{6,8})\s*[-–]\s*\S/);
      if(m&&u.origin===base&&u.pathname==='/course/index.php'&&idOf(u.searchParams.get('categoryid')))matches.push({code:m[1],category:u.searchParams.get('categoryid')});
    }catch{}
    return matches.at(-1)||null;
  }
  globalThis.ModulesParticipants=Object.freeze({read,kind,turma});
})();
