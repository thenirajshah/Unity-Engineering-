'use strict';

(() => {
  let backup;
  try {
    const saved = JSON.parse(localStorage.getItem('unity-engineering-editor-draft'));
    if (saved?.draft && saved?.baseline) backup = {draft:saved.draft,baseline:saved.baseline,staged:saved.staged || {}};
  } catch {
    return;
  }
  if (!backup) return;
  document.getElementById('draft-migration').hidden = false;
  document.getElementById('download-draft').addEventListener('click', () => {
    const file = new Blob([JSON.stringify(backup)],{type:'application/json'});
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'unity-engineering-studio-draft.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  });
})();
