(() => {
  const $ = id => document.getElementById(id);
  let generation;
  const token = document.querySelector('meta[name="wrapped-token"]').content;
  async function request(path, data) {
    const response = await fetch(path, data ? {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Wrapped-Token': token}, body: JSON.stringify(data)} : {});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Operation failed');
    return result;
  }
  function ledger(data) {
    $('audit-panel').hidden = false;
    $('audit').textContent = JSON.stringify(data, null, 2);
  }
  function step(id) {
    ['scope', 'selection', 'result'].forEach(key => { $(key).hidden = key !== id; });
    $('error').textContent = '';
    const heading = $(id).querySelector('h2');
    heading.tabIndex = -1;
    heading.focus({preventScroll: true});
    $(id).scrollIntoView({block: 'start'});
  }
  function selected() { return [...document.querySelectorAll('[data-source]:checked')].map(input => input.value); }
  function enabled() {
    $('discover').disabled = !$('approve-discovery').checked || !document.querySelector('[data-root]:checked');
    $('analyze').disabled = !$('approve-analysis').checked || !selected().length;
  }
  document.addEventListener('change', enabled);
  $('discover').addEventListener('click', async () => {
    $('discover').disabled = true;
    try {
      const found = await request('/api/discover', {approved: $('approve-discovery').checked,
        roots: [...document.querySelectorAll('[data-root]:checked')].map(input => input.value)});
      generation = found.generation;
      $('sources').replaceChildren();
      $('coverage').replaceChildren();
      for (const location of found.coverage) {
        const li = document.createElement('li');
        li.textContent = `${location.label}: ${location.status} · ${location.candidates} candidates · ${location.omitted} entries omitted. Deeper contents are unknown.`;
        $('coverage').append(li);
      }
      for (const source of found.candidates) {
        const label = document.createElement('label'); label.className = 'check';
        const input = document.createElement('input'); input.type = 'checkbox'; input.dataset.source = ''; input.value = source.id; input.checked = true;
        const name = document.createElement('span'); name.className = 'source-name';
        const size = typeof source.bytes === 'number' ? ` · ${source.bytes.toLocaleString()} bytes` : '';
        name.textContent = `${source.name} · root ${source.root}${size}`;
        label.append(input, name); $('sources').append(label);
      }
      if (!found.candidates.length) $('sources').textContent = 'No candidate files. No source, no story. Check the root and supported format.';
      $('approve-analysis').checked = false;
      ledger(found.audit); step('selection'); enabled();
    } catch (error) { $('error').textContent = error.message; enabled(); }
  });
  $('analyze').addEventListener('click', async () => {
    $('analyze').disabled = true;
    try {
      const result = await request('/api/analyze', {approved: $('approve-analysis').checked, selected: selected(), generation,
        author: $('author').value.trim(), timezone: $('timezone').value.trim(), start: $('start').value, end: $('end').value, quotes: $('quotes').checked,
        localOperator: $('local-operator').checked});
      const r = result.report;
      $('summary').textContent = `${r.parsed_files} of ${r.selected_files} selected sources parsed; ${r.threads} unique conversations; ${r.human_messages} attributed or explicitly approved direct inputs; ${r.findings.length} supported language features. ${r.skips.length} sources skipped. Formats: ${r.formats.join(', ') || 'none recognized'}.`;
      $('fixture-label').textContent = r.synthetic ? 'INVENTED FIXTURES ONLY. This is not a finding about Joshua or any actual person.' : 'Experimental source mapping. Review attribution and omissions; this is not an account-wide recap.';
      ledger(result.audit); step('result');
    } catch (error) { $('error').textContent = error.message; enabled(); }
  });
  async function reset() {
    // Revoke without any further filesystem discovery or content access.
    try { await request('/api/revoke', {}); } catch (error) { $('error').textContent = error.message; return; }
    generation = null; $('sources').replaceChildren(); $('approve-discovery').checked = false; $('approve-analysis').checked = false; $('local-operator').checked = false;
    $('audit-panel').hidden = true; step('scope'); enabled();
  }
  $('revoke').addEventListener('click', reset); $('again').addEventListener('click', reset);
  request('/api/plan').then(plan => {
    for (const location of plan.locations) {
      const label = document.createElement('label'); label.className = 'check';
      const input = document.createElement('input'); input.type = 'checkbox'; input.dataset.root = ''; input.value = location.id;
      const name = document.createElement('span'); name.className = 'source-name';
      const title = document.createElement('strong'); title.textContent = location.label;
      const folder = document.createElement('small'); folder.textContent = `${location.path} · ${location.depth} levels max`;
      name.append(title, folder); label.append(input, name); $('roots').append(label);
    }
    $('context').textContent = `Execution context: ${plan.context}. Remote/WSL/container contexts are separate; this label never connects to another machine.`;
    for (const operation of plan.operations) { const li = document.createElement('li'); li.textContent = operation; $('operations').append(li); }
    for (const id of ['never', 'support', 'boundary']) $(id).textContent = plan[id];
  }).catch(error => { $('error').textContent = error.message; });
})();
