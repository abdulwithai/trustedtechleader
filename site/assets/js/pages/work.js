/* Case studies: two filters and a "show all" button. Without JavaScript every build is listed. */
document.addEventListener('DOMContentLoaded', () => {
  const $ = (s) => document.querySelector(s);
  const cards = [...document.querySelectorAll('[data-list] > li')], picks = [...document.querySelectorAll('[data-pick]')], FIRST = 9;
  let all = false;
  const show = () => {
    const on = picks.filter((p) => p.value);
    const hits = cards.filter((li) => on.every((p) => li.dataset[p.dataset.pick] === p.value));
    const seen = on.length || all ? hits : hits.slice(0, FIRST);
    cards.forEach((li) => { li.hidden = !seen.includes(li); });
    $('[data-more]').hidden = seen.length === hits.length;
    $('[data-none]').hidden = hits.length > 0;
    $('[data-count]').textContent = seen.length === hits.length ? `${hits.length} ${hits.length === 1 ? 'case study' : 'case studies'}` : `Showing ${seen.length} of ${hits.length}`;
  };
  picks.forEach((p) => p.addEventListener('change', show));
  $('[data-more] button').addEventListener('click', () => { all = true; show(); cards[FIRST].querySelector('a').focus(); });
  $('[data-reset]').addEventListener('click', () => { picks.forEach((p) => { p.value = ''; }); show(); picks[0].focus(); });
  $('[data-picks]').hidden = false;
  show();
});
