/* Seleção de UCs com os dados já disponíveis no painel. */
(() => {
  'use strict';

  function selectUnits(groups, { scope, destination }) {
    const dialog = document.createElement('dialog');
    dialog.id = 'modules-reports-selection';
    dialog.setAttribute('aria-labelledby','modules-reports-selection-title');

    function add(parent, tag, text) {
      const node = document.createElement(tag);
      if (text) node.textContent = text;
      parent.append(node);
      return node;
    }

    add(dialog,'h2','Selecionar unidades curriculares').id = 'modules-reports-selection-title';
    add(dialog,'p','Unidades futuras aparecem desmarcadas porque podem ainda estar sem alunos vinculados.');
    if (scope?.limited) add(dialog,'p',`A lista “${scope.label}” é paginada. Só os cursos carregados nesta página estão disponíveis.`);
    const toolbar = add(dialog,'div');
    toolbar.className = 'modules-reports-selection-actions';
    const restore = add(toolbar,'button','Restaurar seleção inicial');
    const clear = add(toolbar,'button','Desmarcar todas');

    const list = add(dialog,'div');
    list.className = 'modules-reports-selection-list';
    const now = new Date();
    const checks = groups.map(group => {
      const fieldset = add(list,'fieldset');
      add(fieldset,'legend',group.code.startsWith('Curso ') ? group.code : `Turma ${group.code}`);
      return group.courses.map(course => {
        const period = window.modulesReportXlsx.datesStatus(course,now);
        const status = String(course.status || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
        const future = period === 'Ainda não iniciada' || /\b(?:nao iniciad[ao]s?|futur[ao]s?|a iniciar|not started|upcoming)\b/i.test(status);
        const label = add(fieldset,'label');
        const checkbox = add(label,'input');
        checkbox.type = 'checkbox';
        checkbox.checked = !future;
        const caption = add(label,'span');
        add(caption,'strong',course.unitName);
        const periodLabel = period === 'Não informado' ? 'Período não informado' : period;
        const details = [future ? 'Ainda não iniciada' : periodLabel, course.startDate && `Início ${course.startDate}`].filter(Boolean);
        add(caption,'small',details.join(' · '));
        return { checkbox, course, future };
      });
    });

    const footer = add(dialog,'div');
    footer.className = 'modules-reports-selection-actions';
    const summary = add(footer,'span');
    summary.setAttribute('role','status');
    const cancel = add(footer,'button','Cancelar');
    const generate = add(footer,'button','Gerar relatório');
    generate.className = 'modules-reports-selection-primary';
    add(dialog,'small',`Destino: ${destination}`);

    function update() {
      const count = checks.flat().filter(({checkbox}) => checkbox.checked).length;
      summary.textContent = `${count} UC(s) selecionada(s)`;
      generate.disabled = count === 0;
    }
    restore.addEventListener('click',() => {
      for (const { checkbox, future } of checks.flat()) checkbox.checked = !future;
      update();
    });
    clear.addEventListener('click',() => {
      for (const { checkbox } of checks.flat()) checkbox.checked = false;
      update();
    });
    list.addEventListener('change',update);
    update();

    return new Promise(resolve => {
      function finish(generateReport = false) {
        dialog.close();
        dialog.remove();
        const selected = generateReport
          ? groups.map((group,i) => ({ ...group, courses:checks[i].filter(item => item.checkbox.checked).map(item => item.course) }))
            .filter(group => group.courses.length)
          : [];
        resolve(selected);
      }
      cancel.addEventListener('click',() => finish());
      generate.addEventListener('click',() => finish(true));
      dialog.addEventListener('cancel',event => {
        event.preventDefault();
        finish();
      });
      document.body.append(dialog);
      dialog.showModal();
    });
  }

  window.ModulesReportSelection = { selectUnits };
})();
