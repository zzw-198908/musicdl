'use strict';

const form = document.querySelector('#connectForm');
const input = document.querySelector('#serverUrl');
const button = document.querySelector('#connectBtn');
const error = document.querySelector('#error');

window.musicdlDesktop.getConfig().then((config) => {
  if (config.serverUrl) input.value = config.serverUrl;
  input.focus();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.textContent = '';
  button.disabled = true;
  button.textContent = '连接中…';
  try {
    await window.musicdlDesktop.connect(input.value);
  } catch (err) {
    error.textContent = err.message || '连接失败';
    button.disabled = false;
    button.textContent = '连接';
  }
});

document.querySelector('#downloadsBtn').addEventListener('click', () => {
  window.musicdlDesktop.openDownloads();
});

document.querySelector('#chooseDirBtn').addEventListener('click', async () => {
  const selected = await window.musicdlDesktop.chooseDownloadDir();
  if (selected) {
    error.textContent = '';
    const tip = document.querySelector('.tip');
    tip.textContent = `下载目录：${selected}`;
  }
});
