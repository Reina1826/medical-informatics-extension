(() => {
  const pager = document.getElementById('series-pager');
  const previous = document.getElementById('previous-instance');
  const next = document.getElementById('next-instance');
  const position = document.getElementById('instance-position');
  let scheduled = false;

  function currentSeries() {
    const uid = GetViewport()?.alt;
    const location = uid && SearchUid2Index(uid);
    if (!location || openVR || openMPR) return;
    const [study, series] = location;
    const images = Patient.Study[study].Series[series].Sop.slice()
      .sort((a, b) => Number(a.InstanceNumber) - Number(b.InstanceNumber));
    return { images, index: images.findIndex(image => image.SopUID === uid) };
  }

  function refresh() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const state = currentSeries();
      pager.hidden = !state;
      if (!state) return;
      const { images, index } = state;
      previous.disabled = index === 0;
      next.disabled = index === images.length - 1;
      const label = (index + 1) + ' / ' + images.length;
      if (position.value !== label) position.value = label;
    });
  }

  function move(step) {
    const state = currentSeries();
    const target = state?.images[state.index + step];
    if (target) loadAndViewImage(target.imageId);
  }

  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  document.addEventListener('keydown', event => {
    const backward = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
    const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
    if (!backward && !forward) return;
    if (pager.hidden || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.target instanceof Element &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select, [role="slider"]'))) return;

    event.preventDefault();
    if (!event.repeat) move(backward ? -1 : 1);
  });
  // The viewer selects viewports on mouse and touch events.
  for (const event of ['mousedown', 'touchstart', 'click']) {
    document.addEventListener(event, refresh, true);
  }
  window.refreshSeriesPager = refresh;
  refresh();
})();
