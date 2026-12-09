/*
 * Field editor for the Forms screen (wp-admin). Adds, removes and reorders the field rows of a form.
 * The rows are server-rendered; the new row comes from the <template id="ttlb-field-template">, with __INDEX__ replaced.
 * The order of the rows on the page is the order the server reads them in, so moving a row only moves its node.
 * Uses createElement, cloneNode and textContent only. No innerHTML, no inline handlers, no remote code.
 */
(function () {
  'use strict';

  var container = document.getElementById('ttlb-fields');
  var template = document.getElementById('ttlb-field-template');
  var addButton = document.getElementById('ttlb-add-field');
  if (!container || !template || !addButton) {
    return;
  }

  var max = parseInt(container.getAttribute('data-max'), 10) || 20;
  var nextIndex = 1000 + container.children.length;

  function rowCount() {
    return container.querySelectorAll('.ttlb-field-row').length;
  }

  function updateAddButton() {
    addButton.disabled = rowCount() >= max;
    addButton.textContent = addButton.disabled
      ? 'Up to ' + max + ' fields'
      : 'Add field';
  }

  function newRow() {
    var fragment = template.content.cloneNode(true);
    var index = String(nextIndex);
    nextIndex += 1;
    var named = fragment.querySelectorAll('[name]');
    for (var i = 0; i < named.length; i += 1) {
      named[i].name = named[i].name.replace('__INDEX__', index);
    }
    return fragment;
  }

  addButton.addEventListener('click', function () {
    if (rowCount() >= max) {
      return;
    }
    container.appendChild(newRow());
    updateAddButton();
    var labels = container.querySelectorAll('.ttlb-field-row');
    var last = labels[labels.length - 1];
    var input = last ? last.querySelector('input[type="text"]') : null;
    if (input) {
      input.focus();
    }
  });

  container.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || target.nodeType !== 1) {
      return;
    }
    var row = target.closest ? target.closest('.ttlb-field-row') : null;
    if (!row) {
      return;
    }
    if (target.classList.contains('ttlb-field-remove')) {
      row.parentNode.removeChild(row);
      updateAddButton();
    } else if (target.classList.contains('ttlb-field-up') && row.previousElementSibling) {
      row.parentNode.insertBefore(row, row.previousElementSibling);
    } else if (target.classList.contains('ttlb-field-down') && row.nextElementSibling) {
      row.parentNode.insertBefore(row.nextElementSibling, row);
    }
  });

  updateAddButton();
})();
