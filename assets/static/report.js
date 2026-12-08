(() => {
  const chapters = () => [...document.querySelectorAll('.chapter:not(.removed)')];
  let current = document.querySelector('.chapter:not([hidden])').id;
  function go(id) {
    const target = document.getElementById(id);
    if (!target || target.classList.contains('removed')) return;
    chapters().forEach(page => { page.hidden = page !== target; });
    current = id;
    document.querySelector('.page-count').textContent = `${chapters().indexOf(target) + 1} / ${chapters().length}`;
    const heading = target.querySelector('h2');
    if (heading) { heading.tabIndex = -1; heading.focus({preventScroll: true}); }
    window.scrollTo(0, 0);
  }
  document.addEventListener('click', event => {
    const page = event.target.closest('[data-page]');
    if (page) go(page.dataset.page);
    const veto = event.target.closest('[data-remove]');
    if (veto) {
      document.getElementById(veto.dataset.remove).remove();
      document.querySelectorAll(`[data-page="${veto.dataset.remove}"]`).forEach(link => link.closest('li')?.remove());
      veto.replaceWith(Object.assign(document.createElement('p'), {textContent: 'Feature omitted. It will not be in the saved copy.'}));
    }
    if (event.target.id === 'previous' || event.target.id === 'next') {
      const pages = chapters();
      const i = pages.findIndex(p => p.id === current);
      go(pages[(i + (event.target.id === 'next' ? 1 : -1) + pages.length) % pages.length].id);
    }
    if (event.target.id === 'save') {
      const clone = document.documentElement.cloneNode(true);
      const all = [...clone.querySelectorAll('.chapter')];
      all.forEach((p, i) => { p.hidden = i !== 0; });
      const blob = new Blob(['<!doctype html>' + clone.outerHTML], {type: 'text/html'});
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = 'margin-notes-private.html'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });
})();
