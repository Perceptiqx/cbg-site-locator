import { $ } from './app.js';

export function modal(html) {
  $('#modal-body').onclick = null;
  $('#modal-body').innerHTML = html;
  $('#modal').classList.add('open');
}

export function closeModal() {
  $('#modal').classList.remove('open');
}
