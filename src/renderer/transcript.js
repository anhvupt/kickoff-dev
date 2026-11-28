const TRANSCRIPT_EXTENSIONS = [
  'mp4',
  'mov',
  'm4v',
  'webm',
  'mkv',
  'avi',
  'mp3',
  'm4a',
  'wav'
];

let selectedTranscriptPath = null;
let transcriptResult = null;

const selectTranscriptBtn = document.getElementById('selectTranscriptBtn');
const transcriptDropZone = document.getElementById('transcriptDropZone');
const selectedTranscriptDiv = document.getElementById('selectedTranscript');
const transcriptActionsSection = document.getElementById(
  'transcriptActionsSection'
);
const transcriptRunBtn = document.getElementById('transcriptRunBtn');
const transcriptProgressSection = document.getElementById(
  'transcriptProgressSection'
);
const transcriptProgressFill = document.getElementById(
  'transcriptProgressFill'
);
const transcriptProgressText = document.getElementById(
  'transcriptProgressText'
);
const transcriptResultsSection = document.getElementById(
  'transcriptResultsSection'
);
const transcriptPlainText = document.getElementById('transcriptPlainText');
const transcriptSaveBtn = document.getElementById('transcriptSaveBtn');
const transcriptClearBtn = document.getElementById('transcriptClearBtn');

function transcriptFileName(filePath) {
  return filePath.split('/').pop() || filePath.split('\\').pop();
}

function showTranscriptActions() {
  transcriptActionsSection.style.display = 'block';
  transcriptResultsSection.style.display = 'none';
  transcriptProgressSection.style.display = 'none';
}

function displaySelectedTranscript() {
  selectedTranscriptDiv.innerHTML = '';
  if (!selectedTranscriptPath) return;

  const fileName = transcriptFileName(selectedTranscriptPath);
  const item = document.createElement('div');
  item.className = 'image-item';
  item.setAttribute('role', 'listitem');
  item.innerHTML = `
    <div style="height: 120px; display: flex; align-items: center; justify-content: center; color: var(--text-muted); background: var(--bg-tertiary); border-radius: 4px;">
      <span aria-hidden="true">📝</span>
    </div>
    <div class="image-item-info">${escapeHtml(fileName)}</div>
    <button class="image-item-remove" aria-label="Remove ${escapeHtml(fileName)}" tabindex="0">×</button>
  `;
  selectedTranscriptDiv.appendChild(item);

  const removeBtn = item.querySelector('.image-item-remove');
  const remove = (event) => {
    event.preventDefault();
    event.stopPropagation();
    resetTranscript();
    showNotification('File Removed', 'Media removed from selection', 'info', 2000);
  };
  removeBtn.addEventListener('click', remove);
  removeBtn.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') remove(event);
  });
}

async function setSelectedTranscript(filePath) {
  selectedTranscriptPath = filePath;
  transcriptResult = null;
  displaySelectedTranscript();
  showTranscriptActions();
}

selectTranscriptBtn.addEventListener('click', async () => {
  const mediaPath = await window.electronAPI.selectTranscriptMedia();
  if (mediaPath) {
    await setSelectedTranscript(mediaPath);
    showNotification('File Selected', transcriptFileName(mediaPath), 'success', 3000);
  }
});

transcriptDropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (e.dataTransfer.types.includes('Files')) {
    transcriptDropZone.classList.add('drag-over');
    e.dataTransfer.dropEffect = 'copy';
  }
});

transcriptDropZone.addEventListener('dragleave', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!transcriptDropZone.contains(e.relatedTarget)) {
    transcriptDropZone.classList.remove('drag-over');
  }
});

transcriptDropZone.addEventListener('dragend', () => {
  transcriptDropZone.classList.remove('drag-over');
});

transcriptDropZone.addEventListener('drop', async (e) => {
  e.preventDefault();
  e.stopPropagation();
  transcriptDropZone.classList.remove('drag-over');

  const files = Array.from(e.dataTransfer.files).filter((file) => {
    const ext = file.name.toLowerCase().split('.').pop();
    return TRANSCRIPT_EXTENSIONS.includes(ext);
  });

  if (files.length === 0) {
    showNotification(
      'Invalid File',
      'Drop one video or audio file (MP4, MOV, M4V, WebM, MKV, AVI, MP3, M4A, WAV)',
      'error'
    );
    return;
  }

  if (files.length > 1) {
    showNotification(
      'One File Only',
      'Transcript accepts one file at a time. Using the first file.',
      'info',
      4000
    );
  }

  const file = files[0];
  if (!file.path) {
    showNotification('Drop Failed', 'Could not read the dropped file path', 'error');
    return;
  }

  await setSelectedTranscript(file.path);
  showNotification('File Added', file.name, 'success', 3000);
});

transcriptDropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    selectTranscriptBtn.click();
  }
});

transcriptRunBtn.addEventListener('click', async () => {
  if (!selectedTranscriptPath) {
    showNotification('No File', 'Please select a meeting recording first', 'warning');
    return;
  }

  transcriptActionsSection.style.display = 'none';
  transcriptResultsSection.style.display = 'none';
  transcriptProgressSection.style.display = 'block';
  transcriptProgressFill.style.width = '15%';
  transcriptProgressText.textContent = 'Starting…';

  const stopProgress = window.electronAPI.onTranscriptProgress((data) => {
    if (data.step === 'extracting') {
      transcriptProgressFill.style.width = '35%';
      transcriptProgressText.textContent = 'Extracting audio';
    } else if (data.step === 'transcribing') {
      transcriptProgressFill.style.width = '70%';
      transcriptProgressText.textContent = 'Transcribing';
    }
  });

  try {
    transcriptRunBtn.disabled = true;
    transcriptResult = await window.electronAPI.transcribeMedia({
      mediaPath: selectedTranscriptPath
    });

    if (transcriptResult.error) {
      transcriptProgressText.textContent = transcriptResult.error;
      showNotification('Transcript Failed', transcriptResult.error, 'error', 8000);
      transcriptActionsSection.style.display = 'block';
      transcriptProgressSection.style.display = 'none';
      return;
    }

    transcriptProgressFill.style.width = '100%';
    transcriptProgressText.textContent = 'Complete!';
    transcriptPlainText.textContent = transcriptResult.text || '(No speech detected)';
    setTimeout(() => {
      transcriptProgressSection.style.display = 'none';
      transcriptResultsSection.style.display = 'block';
    }, 300);
    showNotification('Transcript Ready', 'Vietnamese transcript is ready', 'success', 3000);
  } catch (error) {
    transcriptProgressText.textContent = `Error: ${error.message}`;
    showNotification('Transcript Failed', error.message, 'error');
    transcriptActionsSection.style.display = 'block';
    transcriptProgressSection.style.display = 'none';
    console.error('Transcript error:', error);
  } finally {
    stopProgress();
    transcriptRunBtn.disabled = false;
  }
});

transcriptSaveBtn.addEventListener('click', async () => {
  if (!transcriptResult?.srt || !selectedTranscriptPath) {
    showNotification('Nothing to Save', 'Run a transcript first', 'warning');
    return;
  }

  const saveFolder = await window.electronAPI.selectSaveFolder();
  if (!saveFolder) return;

  try {
    transcriptSaveBtn.disabled = true;
    transcriptSaveBtn.innerHTML = '<span class="btn-icon">⏳</span> Saving...';
    const savedPath = await window.electronAPI.saveTranscriptSrt({
      srt: transcriptResult.srt,
      originalPath: selectedTranscriptPath,
      saveFolder
    });
    showNotification(
      'Subtitle Saved',
      `Saved .srt to:\n${savedPath}`,
      'success',
      6000
    );
  } catch (error) {
    showNotification('Save Failed', error.message, 'error');
    console.error('Transcript save error:', error);
  } finally {
    transcriptSaveBtn.disabled = false;
    transcriptSaveBtn.innerHTML = '<span class="btn-icon">💾</span> Save .srt';
  }
});

transcriptClearBtn.addEventListener('click', () => {
  resetTranscript();
  showNotification('Cleared', 'Ready for another file', 'info', 2000);
});

function resetTranscript() {
  selectedTranscriptPath = null;
  transcriptResult = null;
  selectedTranscriptDiv.innerHTML = '';
  transcriptPlainText.textContent = '';
  transcriptActionsSection.style.display = 'none';
  transcriptProgressSection.style.display = 'none';
  transcriptResultsSection.style.display = 'none';
  transcriptProgressFill.style.width = '0%';
}
