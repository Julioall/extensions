/* Reports XLSX: formato de acompanhamento por TURMA.
 * Cada unidade curricular agrupa acesso, nota e, quando solicitado, conclusão.
 * Escritura Office Open XML sem bibliotecas/remotas, somente dados autorizados pelo Moodle.
 */
(() => {
  'use strict';
  const enc = new TextEncoder();
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relns = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const iso = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const esc = v => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,'')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&apos;').slice(0,32767);
  const safeSheet = value => String(value || 'Relatório de notas').replace(/[\\/*?:\[\]]/g,' ').slice(0,31) || 'Relatório de notas';
  const col = n => { let v=n+1, s=''; for (;v;v=Math.floor((v-1)/26))s=String.fromCharCode(65+(v-1)%26)+s; return s; };
  const cell = (ref, v, style=0) => v === null || v === undefined ? `<c r="${ref}" s="${style}"/>` :
    typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}" s="${style}"><v>${v}</v></c>` :
    `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  function styles() {
    const font = (bold,color,size=11) => `<font>${bold?'<b/>':''}<sz val="${size}"/><name val="Aptos"/><color rgb="FF${color}"/></font>`;
    const fonts = [font(false,'222222'),font(true,'FFFFFF',12),font(true,'FFFFFF',11),font(true,'9B1C1C'),font(true,'854D0E'),font(true,'176534'),font(false,'64748B')].join('');
    const fill = value => `<fill><patternFill patternType="solid"><fgColor rgb="FF${value}"/><bgColor indexed="64"/></patternFill></fill>`;
    const fills = '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+
      ['383838','FFFFFF','FDE4E4','FEF3C7','DCFCE7','F1F5F9'].map(fill).join('');
    const xf=(ft,fl,fmt=0,align='left',border=1)=>`<xf numFmtId="${fmt}" fontId="${ft}" fillId="${fl}" borderId="${border}" xfId="0" applyFill="1" applyFont="1" applyBorder="1" applyAlignment="1"${fmt?' applyNumberFormat="1"':''}><alignment vertical="center" horizontal="${align}"/></xf>`;
    const xfs=[
      xf(0,3),       // 0 white normal
      xf(1,2),       // 1 header title dark
      xf(2,2),       // 2 header second row dark
      xf(0,3),       // 3 LAST ACCESS always neutral
      xf(0,3,2,'right'), // 4 score ordinary
      xf(3,4,2,'right'), // 5 red grade
      xf(4,5,2,'right'), // 6 yellow grade
      xf(5,6,2,'right'), // 7 green grade
      xf(0,3,2,'right'), // 8 absent grade (blank)
      xf(6,3),       // 9 muted footnotes
      xf(2,2,0,'center'), // 10 summary headers
      xf(0,3,0,'center'), // 11 summary values
    ].join('');
    // Conditional formats keep the grade colors correct after edits in Excel.
    const dxfs=[
      '<dxf><font><color rgb="FF9B1C1C"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFFDE4E4"/></patternFill></fill></dxf>',
      '<dxf><font><color rgb="FF854D0E"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill></dxf>',
      '<dxf><font><color rgb="FF176534"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill></dxf>'
    ].join('');
    return `${iso}<styleSheet xmlns="${ns}"><fonts count="7">${fonts}</fonts><fills count="8">${fills}</fills>`+
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF333333"/></left><right style="thin"><color rgb="FF333333"/></right><top style="thin"><color rgb="FF333333"/></top><bottom style="thin"><color rgb="FF333333"/></bottom><diagonal/></border></borders>'+
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12">${xfs}</cellXfs>`+
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="3">${dxfs}</dxfs></styleSheet>`;
  }
  function gradeStyle(n) { return n == null ? 8 : n < 40 ? 5 : n < 60 ? 6 : 7; }
  function datesStatus(unit, now=new Date()) {
    const parse = value => {
      const m=String(value||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if(!m)return null;
      const d=new Date(Number(m[3]),Number(m[2])-1,Number(m[1]));
      return d.getFullYear()===Number(m[3]) && d.getMonth()===Number(m[2])-1 && d.getDate()===Number(m[1])?d:null;
    };
    const end=parse(unit.endDate), start=parse(unit.startDate);
    if(end){end.setHours(23,59,59,999);if(now>end)return 'Período encerrado';}
    if(start && now<start)return 'Ainda não iniciada';
    if(start && end && now>=start && now<=end)return 'Dentro do período';
    return unit.status || (start || end ? 'Período parcialmente informado':'Não informado');
  }
  function studentSheet(units, code, students) {
    const withCompletion = units.some(unit => unit.rows.some(row => Object.hasOwn(row,'completion')));
    const stride = withCompletion ? 3 : 2;
    const width=1+units.length*stride;
    const last=2+students.length;
    const head1=[cell('A1',`RELATORIO DE NOTAS - ${code}`,1)];
    const head2=[cell('A2','NOME COMPLETO',2)];
    const merges=[];
    const cols=['<col min="1" max="1" width="56" customWidth="1"/>'];
    const cf=[];
    for(let j=0;j<units.length;j++) {
      const first=1+stride*j, a=col(first), b=col(first+1), end=col(first+stride-1);
      head1.push(cell(`${a}1`,String(units[j].name||`UC ${j+1}`).toLocaleUpperCase('pt-BR'),1));
      head2.push(cell(`${a}2`,'ÚLTIMO ACESSO',2),cell(`${b}2`,'NOTA TOTAL',2));
      cols.push(`<col min="${first+1}" max="${first+1}" width="26" customWidth="1"/>`,
        `<col min="${first+2}" max="${first+2}" width="19" customWidth="1"/>`);
      if (withCompletion) {
        head2.push(cell(`${end}2`,'CONCLUSÃO DAS ATIVIDADES',2));
        cols.push(`<col min="${first+3}" max="${first+3}" width="65" customWidth="1"/>`);
      }
      merges.push(`<mergeCell ref="${a}1:${end}1"/>`);
      if(students.length) cf.push(`<conditionalFormatting sqref="${b}3:${b}${last}"><cfRule type="cellIs" dxfId="0" priority="${3*j+1}" operator="lessThan"><formula>40</formula></cfRule><cfRule type="cellIs" dxfId="1" priority="${3*j+2}" operator="between"><formula>40</formula><formula>59.999999</formula></cfRule><cfRule type="cellIs" dxfId="2" priority="${3*j+3}" operator="greaterThanOrEqual"><formula>60</formula></cfRule></conditionalFormatting>`);
    }
    const rows=[`<row r="1" ht="38" customHeight="1">${head1.join('')}</row>`,
      `<row r="2" ht="30" customHeight="1">${head2.join('')}</row>`];
    for(let i=0;i<students.length;i++) {
      const row=students[i], idx=i+3;
      const cells=[cell(`A${idx}`,row.name,0)];
      for(let j=0;j<units.length;j++) {
        const data=units[j].byId.get(row.id), first=1+stride*j;
        cells.push(cell(`${col(first)}${idx}`,data?(data.access||'Não informado'):null,3));
        cells.push(cell(`${col(first+1)}${idx}`,data?.grade ?? null,gradeStyle(data?.grade)));
        if (withCompletion) cells.push(cell(`${col(first+2)}${idx}`,data ? data.completion || 'Conclusão indisponível' : null,3));
      }
      rows.push(`<row r="${idx}" ht="24" customHeight="1">${cells.join('')}</row>`);
    }
    // OOXML CT_Worksheet exige autoFilter ANTES de mergeCells. A ordem inversa
    // gera avisos de reparacao de conteudo no Microsoft Excel.
    // Ordem: sheetData -> autoFilter -> mergeCells -> conditionalFormatting -> pageMargins.
    return `${iso}<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="2" xSplit="1" topLeftCell="B3" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="23"/><cols>${cols.join('')}</cols><sheetData>${rows.join('')}</sheetData>`+
      `<autoFilter ref="A2:${col(width-1)}${Math.max(3,last)}"/>`+
      (merges.length?`<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>`:'')+
      `${cf.join('')}<pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/></worksheet>`;
  }
  function dashboard(units, code, time) {
    const rows=[
      [cell('A1',`RESUMO DA TURMA - ${code}`,1)],
      [cell('A2','Gerado em',0),cell('B2',time,0)],
      [cell('A3','Acesso',0),cell('B3','Informativo, sem cores ou diagnóstico automático de evasão',9)],
      [],
      ['UNIDADE CURRICULAR','INÍCIO','TÉRMINO','SITUAÇÃO DO PERÍODO','ALUNOS','SEM NOTA'].map((v,i)=>cell(`${col(i)}5`,v,10))
    ];
    for(let j=0;j<units.length;j++) {
      const u=units[j], i=j+6;
      rows.push([
        cell(`A${i}`,u.name,0),cell(`B${i}`,u.startDate||'Não informado',11),
        cell(`C${i}`,u.endDate||'Não informado',11),cell(`D${i}`,datesStatus(u),11),
        cell(`E${i}`,u.rows.length,11),cell(`F${i}`,u.rows.filter(r=>r.grade==null).length,11)
      ]);
    }
    const note=units.length+7;
    rows.push([], [cell(`A${note}`,'As datas são as exibidas no Moodle quando disponíveis; não correspondem necessariamente ao prazo de entrega das atividades.',9)],
      [cell(`A${note+1}`,'Uma UC encerrada pode ter último acesso antigo sem que isso represente abandono.',9)],
      [cell(`A${note+2}`,'Notas não lançadas ou não visíveis no boletim permanecem vazias. Alunos matriculados em apenas uma UC não recebem nota nas demais.',9)]);
    const xmlRows=rows.map((cells,i)=>`<row r="${i+1}" ht="${i===0?32:25}" customHeight="1">${cells.join('')}</row>`).join('');
    const merges=[`<mergeCell ref="A1:F1"/>`,`<mergeCell ref="B3:F3"/>`,
      `<mergeCell ref="A${note}:F${note}"/>`,`<mergeCell ref="A${note+1}:F${note+1}"/>`,`<mergeCell ref="A${note+2}:F${note+2}"/>`];
    return `${iso}<worksheet xmlns="${ns}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="22"/><cols><col min="1" max="1" width="45" customWidth="1"/><col min="2" max="3" width="20" customWidth="1"/><col min="4" max="4" width="29" customWidth="1"/><col min="5" max="6" width="17" customWidth="1"/></cols><sheetData>${xmlRows}</sheetData><mergeCells count="${merges.length}">${merges.join('')}</mergeCells><pageMargins left="0.3" right="0.3" top="0.6" bottom="0.6" header="0.3" footer="0.3"/></worksheet>`;
  }
  const table = (() => { const out = new Uint32Array(256); for (let i=0;i<256;i++){let n=i;for(let j=0;j<8;j++) n=(n&1)?0xEDB88320^(n>>>1):n>>>1;out[i]=n>>>0;}return out; })();
  const crc32 = bytes => { let crc=0xFFFFFFFF; for (const b of bytes) crc=table[(crc^b)&255]^(crc>>>8);return (crc^0xFFFFFFFF)>>>0; };
  const pack = entries => {
    const files=[], centers=[];let offset=0;
    const stamp=new Date(), year=Math.max(1980,stamp.getFullYear()), date=((year-1980)<<9)|((stamp.getMonth()+1)<<5)|stamp.getDate(), time=(stamp.getHours()<<11)|(stamp.getMinutes()<<5)|(stamp.getSeconds()>>1);
    for(const [path, xml] of entries) {
      const name=enc.encode(path), bytes=enc.encode(xml), crc=crc32(bytes);
      const local=new DataView(new ArrayBuffer(30));local.setUint32(0,0x04034b50,true);local.setUint16(4,20,true);local.setUint16(6,0x0800,true);local.setUint16(10,time,true);local.setUint16(12,date,true);local.setUint32(14,crc,true);local.setUint32(18,bytes.byteLength,true);local.setUint32(22,bytes.byteLength,true);local.setUint16(26,name.byteLength,true);
      const cd=new DataView(new ArrayBuffer(46));cd.setUint32(0,0x02014b50,true);cd.setUint16(4,20,true);cd.setUint16(6,20,true);cd.setUint16(8,0x0800,true);cd.setUint16(12,time,true);cd.setUint16(14,date,true);cd.setUint32(16,crc,true);cd.setUint32(20,bytes.byteLength,true);cd.setUint32(24,bytes.byteLength,true);cd.setUint16(28,name.byteLength,true);cd.setUint32(42,offset,true);
      files.push(local.buffer,name,bytes);centers.push(cd.buffer,name);offset+=30+name.byteLength+bytes.byteLength;
    }
    const centralLen=centers.reduce((sum,b)=>sum+b.byteLength,0), end=new DataView(new ArrayBuffer(22));end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);end.setUint32(12,centralLen,true);end.setUint32(16,offset,true);
    return new Blob([...files,...centers,end.buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  };

  async function build({ units, code, generatedAt, rows, courseName, source }) {
    // Backward compatible for single-UC callers.
    if(!units) units=[{name:courseName||'Unidade Curricular',rows:rows||[],source}];
    if(!Array.isArray(units)||!units.length||units.length>80) throw Error('Quantidade de UCs inválida para XLSX.');
    const all=new Map();
    const prepared=units.map((u,ui)=>{
      if(!Array.isArray(u.rows)) throw Error('UC sem lista de estudantes.');
      const byId=new Map();
      for(const r of u.rows){
        const id=Number(r.id) || `sem-id-${ui}-${r.name}`;
        if(byId.has(id)) throw Error('Aluno duplicado na mesma UC.');
        const name=String(r.name||'').trim();
        if(!name) throw Error('Aluno sem nome.');
        byId.set(id,r);
        if(!all.has(id)) all.set(id,{id,name});
      }
      return {...u,byId};
    });
    if(!all.size||all.size>25000)throw Error('Quantidade de estudantes inválida para XLSX.');
    const students=[...all.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
    const time=generatedAt||new Date().toLocaleString('pt-BR');
    const group=String(code||courseName||'Turma').slice(0,110);
    const content=`${iso}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
    const entries=[
      ['[Content_Types].xml',content],
      ['_rels/.rels',`${iso}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relns}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml',`${iso}<workbook xmlns="${ns}" xmlns:r="${relns}"><sheets><sheet name="${esc(safeSheet('Relatório de notas'))}" sheetId="1" r:id="rId1"/><sheet name="Resumo" sheetId="2" r:id="rId2"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels',`${iso}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relns}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${relns}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${relns}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml',styles()],
      ['xl/worksheets/sheet1.xml',studentSheet(prepared,group,students)],
      ['xl/worksheets/sheet2.xml',dashboard(prepared,group,time)]
    ];
    return pack(entries);
  }
  window.modulesReportXlsx = {build,gradeStyle,datesStatus};
})();
